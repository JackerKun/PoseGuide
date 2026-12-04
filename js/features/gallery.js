/**
 * 图墙：分页渲染 + IntersectionObserver 无限滚动 + 滚动位置恢复。
 */
import { renderCard } from '../ui/pose-card.js';
import { renderArchiveCard, renderStudyCard } from '../ui/study-card.js';

const PAGE_DESKTOP = 24;
const PAGE_MOBILE = 12;

export function createGallery({ gridEl, sentinelEl, metaEl, emptyEl, taxonomy, studyTitle, photosForTopic, onAlbum, onOpen }) {
  const pageSize = () => (window.innerWidth < 900 ? PAGE_MOBILE : PAGE_DESKTOP);

  let ids = [];
  let hitsFn = () => [];
  let cursor = 0;
  let byId = new Map();
  let activeAlbum = null;
  let observer = null;

  function clear() {
    gridEl.textContent = '';
    emptyEl.hidden = true;
    emptyEl.textContent = '';
  }

  function appendPage() {
    if (cursor >= ids.length) return;
    const end = Math.min(cursor + pageSize(), ids.length);
    const frag = document.createDocumentFragment();
    for (let i = cursor; i < end; i++) {
      const entry = byId.get(ids[i]);
      if (!entry) continue;
      if (entry.archive) {
        const topicId = entry.id.slice('archive/'.length);
        frag.appendChild(renderArchiveCard(entry, { photos: photosForTopic(topicId),
          onBrowse: activeAlbum === topicId ? null : () => onAlbum(topicId) }));
      }
      else if (entry.studyDraft) frag.appendChild(renderStudyCard(entry, taxonomy));
      else frag.appendChild(renderCard(entry, { taxonomy, hits: hitsFn(ids[i]), onOpen,
        context: entry.masterPhoto ? [entry.masterPhoto.artistName, entry.masterPhoto.period].filter(Boolean).join(' · ') :
          studyTitle(entry.studyCase) }));
    }
    gridEl.appendChild(frag);
    cursor = end;
  }

  function setResults(entries, result, { emptyHtml = '', label = '姿势', archiveView = false, albumId = null } = {}) {
    byId = new Map(entries.map(e => [e.id, e]));
    ids = result.ids;
    hitsFn = result.hitOf;
    cursor = 0;
    activeAlbum = albumId;
    gridEl.textContent = '';
    gridEl.classList.toggle('grid-archive', archiveView);
    emptyEl.hidden = true;

    if (!ids.length) {
      emptyEl.hidden = false;
      emptyEl.innerHTML = emptyHtml || '<h3>没有符合条件的姿势</h3><p class="dim">试试减少一两个筛选条件，或清空关键词</p>';
      metaEl.textContent = '0 个结果';
      return;
    }

    appendPage();
    metaEl.textContent = `找到 ${result.total} 个${label}`;
  }

  function loadMore() {
    appendPage();
  }

  function observe() {
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) appendPage();
    }, { rootMargin: '600px 0px' });
    observer.observe(sentinelEl);
  }

  function position() {
    const anchor = [...gridEl.children].find(card => card.getBoundingClientRect().bottom > 120);
    return { top: window.scrollY, rendered: cursor, anchor: anchor?.dataset.id,
      offset: anchor?.getBoundingClientRect().top };
  }

  function restorePosition(saved) {
    const required = Math.min(ids.length, Math.max(saved?.rendered || 0, ids.indexOf(saved?.anchor) + 1));
    while (cursor < required) appendPage();
    const anchor = saved?.top && [...gridEl.children].find(card => card.dataset.id === saved.anchor);
    const top = anchor ? window.scrollY + anchor.getBoundingClientRect().top - saved.offset : saved?.top || 0;
    window.scrollTo({ top, behavior: 'instant' });
  }

  observe();
  return { setResults, loadMore, clear, position, restorePosition, get ids() { return ids; } };
}
