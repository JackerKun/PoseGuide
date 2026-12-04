/**
 * 详情弹窗：大图 + 口诀 + 机位参数 + 常见错误 + 相似姿势。
 * 支持键盘方向键切换、移动端左右滑动、复制分享链接。
 */
import { loadPose, indexMap } from '../core/datasource.js';
import { local } from '../core/localstore.js';
import { labelOf } from '../ui/pose-card.js';
import { bindPoseActions } from '../ui/pose-actions.js';
import { shareUrl } from '../core/router.js';
import { skeletonPath } from '../pose/sketch.js';
import { bindSkeletonControl, drawSkeleton, skeletonLayer } from '../ui/skeleton-view.js';
import { renderStudyGuide } from '../ui/study-card.js';

const PART_LABEL = {
  foot: '脚', leg: '腿', hip: '髋', waist: '腰', hand: '手',
  arm: '手臂', shoulder: '肩', head: '头', eye: '眼神'
};

export function createViewer({ dialog, taxonomy, search, practiceFor, toast, onCoach, onRequestClose, onFullscreen, onPoseChange }) {
  let ids = [];
  let index = 0;
  let detail = null;
  let requestId = 0;
  let built = false;
  let els = {};
  let suspended = null;
  let syncActions;

  function readingArea() {
    return getComputedStyle(els.scroll).display === 'contents' ? els.side : els.scroll;
  }

  function build() {
    dialog.innerHTML = `
      <div class="viewer-inner">
        <div class="viewer-scroll">
          <div class="viewer-media">
            <div class="viewer-figure"><img alt="" /></div>
            <p class="viewer-status" role="status" hidden></p>
          </div>
          <div class="viewer-side">
            <div class="viewer-head">
              <div class="viewer-title-line">
                <h2 class="viewer-title"></h2>
                <span class="viewer-position" aria-live="polite"></span>
              </div>
              <p class="viewer-summary"></p>
              <div class="tag-list"></div>
              <p class="credit" hidden></p>
            </div>
            <div class="viewer-secondary">
              <button class="tool-icon icon-coach" data-act="coach" type="button" aria-label="打开教练" title="打开教练"></button>
              <button class="tool-icon icon-share" data-act="share" type="button" aria-label="复制链接" title="复制链接"></button>
            </div>
            <section>
              <p class="section-title">姿势口诀</p>
              <ul class="tips"></ul>
            </section>
            <section class="viewer-cast" hidden>
              <p class="section-title">人物动作与穿搭</p>
              <ul class="cast-list"></ul>
            </section>
            <section class="viewer-study" hidden></section>
            <section>
              <p class="section-title">机位与参数</p>
              <dl class="kv"></dl>
            </section>
            <section class="mistakes-wrap" hidden>
              <p class="section-title">常见错误</p>
              <ul class="mistakes"></ul>
            </section>
            <section>
              <p class="section-title">相似姿势</p>
              <div class="similar-grid"></div>
            </section>
          </div>
        </div>
        <footer class="viewer-actions">
          <div class="viewer-commands">
            <button class="tool-icon icon-back viewer-close" type="button" aria-label="返回" title="返回"></button>
            <button class="tool-icon icon-bone viewer-skeleton-toggle" type="button" aria-label="显示参考骨架" title="骨架" aria-pressed="false"></button>
            <button class="tool-icon icon-heart" data-act="fav" type="button" aria-label="收藏" aria-pressed="false"></button>
            <button class="tool-icon icon-list" data-act="list" type="button" aria-label="拍摄清单" aria-pressed="false"></button>
            <button class="tool-icon icon-full viewer-fullscreen" type="button" aria-label="全屏查看" title="全屏查看"></button>
          </div>
          <div class="viewer-pager">
            <button class="tool-icon icon-prev viewer-nav prev" type="button" aria-label="上一个姿势" title="上一个姿势"></button>
            <button class="tool-icon icon-next viewer-nav next" type="button" aria-label="下一个姿势" title="下一个姿势"></button>
          </div>
        </footer>
      </div>`;

    els = {
      img: dialog.querySelector('.viewer-media img'),
      title: dialog.querySelector('.viewer-title'),
      summary: dialog.querySelector('.viewer-summary'),
      tags: dialog.querySelector('.tag-list'),
      tips: dialog.querySelector('.tips'),
      castSection: dialog.querySelector('.viewer-cast'),
      cast: dialog.querySelector('.cast-list'),
      kv: dialog.querySelector('.kv'),
      mistakesWrap: dialog.querySelector('.mistakes-wrap'),
      mistakes: dialog.querySelector('.mistakes'),
      similar: dialog.querySelector('.similar-grid'),
      credit: dialog.querySelector('.credit'),
      fav: dialog.querySelector('[data-act="fav"]'),
      list: dialog.querySelector('[data-act="list"]'),
      media: dialog.querySelector('.viewer-media'),
      figure: dialog.querySelector('.viewer-figure'),
      side: dialog.querySelector('.viewer-side'),
      scroll: dialog.querySelector('.viewer-scroll'),
      previous: dialog.querySelector('.viewer-nav.prev'),
      next: dialog.querySelector('.viewer-nav.next'),
      status: dialog.querySelector('.viewer-status'),
      position: dialog.querySelector('.viewer-position'),
      study: dialog.querySelector('.viewer-study'),
      fullscreen: dialog.querySelector('.viewer-fullscreen')
    };

    els.overlay = skeletonLayer('viewer-skel');
    els.img.after(els.overlay);
    bindSkeletonControl(dialog.querySelector('.viewer-skeleton-toggle'), toast);

    dialog.querySelector('.viewer-close').addEventListener('click', () => onRequestClose(true));
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      onRequestClose();
    });
    function isBackdrop(event) {
      if (event.target !== dialog) return false;
      const { left, top, right, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    }
    let pressedBackdrop = false;
    dialog.addEventListener('pointerdown', event => {
      pressedBackdrop = event.pointerType === 'mouse' && event.button === 0 && isBackdrop(event);
    });
    dialog.addEventListener('pointercancel', () => { pressedBackdrop = false; });
    dialog.addEventListener('click', event => {
      const dismiss = pressedBackdrop && isBackdrop(event);
      pressedBackdrop = false;
      if (dismiss) onRequestClose(true);
    });
    els.previous.addEventListener('click', () => step(-1, true));
    els.next.addEventListener('click', () => step(1, true));
    function enterFullscreen() {
      if (els.fullscreen.disabled) return;
      toast?.('已打开大图');
      onFullscreen(ids[index]);
    }
    els.fullscreen.addEventListener('click', enterFullscreen);
    els.img.addEventListener('click', enterFullscreen);

    syncActions = bindPoseActions({
      favorite: els.fav, list: els.list, getId: () => detail?.id, toast
    });

    dialog.querySelector('[data-act="coach"]').addEventListener('click', () => {
      if (detail?.skeleton) onCoach?.(detail.id);
    });

    dialog.querySelector('[data-act="share"]').addEventListener('click', async () => {
      if (!detail) return;
      const url = shareUrl({ criteria: {}, text: '', sort: 'rel', view: 'all', pose: detail.id });
      try {
        await navigator.clipboard.writeText(url);
        toast?.('链接已复制');
      } catch {
        toast?.('复制失败，请手动复制地址栏');
      }
    });

    let start = null;
    els.media.addEventListener('touchstart', e => {
      if (e.touches.length !== 1 || e.target.closest('button')) { start = null; return; }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    els.media.addEventListener('touchend', e => {
      const touch = e.changedTouches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx > 0 ? -1 : 1);
      start = null;
    }, { passive: true });
    els.media.addEventListener('touchcancel', () => { start = null; }, { passive: true });

    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });

    built = true;
  }

  function setStatus(text) {
    els.status.textContent = text;
    els.status.hidden = !text;
  }

  async function render() {
    const id = ids[index];
    if (!id) return;
    onPoseChange(id, ids);
    const current = ++requestId;
    detail = null;
    syncActions();
    els.fullscreen.disabled = true;
    els.previous.disabled = ids.length < 2;
    els.next.disabled = ids.length < 2;
    els.position.textContent = `${index + 1}/${ids.length}`;
    els.figure.classList.add('image-pending');
    setStatus('正在加载人像…');

    let pose;
    try {
      pose = await loadPose(id);
    } catch {
      if (current === requestId) setStatus('姿势加载失败，可切换到下一张');
      return;
    }
    if (!dialog.open || current !== requestId) return;
    detail = pose;
    local.touchRecent(id);
    readingArea().scrollTop = 0;
    els.fullscreen.disabled = false;

    els.img.src = detail.images.full.src;
    els.img.alt = detail.title;
    const overlay = detail.imageSkeleton || (detail.skeleton && skeletonPath(detail.skeleton));
    els.figure.classList.toggle('no-skeleton', !overlay);
    dialog.querySelector('.viewer-skeleton-toggle').disabled = !overlay;
    dialog.querySelector('[data-act="coach"]').hidden = !detail.skeleton;
    els.img.decode().then(() => {
      if (current !== requestId || (!dialog.open && !suspended)) return;
      drawSkeleton(els.overlay, overlay?.d, overlay?.viewBox, overlay?.layers, overlay?.handD);
      els.figure.classList.remove('image-pending');
      setStatus('');
    }).catch(() => {
      if (current === requestId && (dialog.open || suspended)) setStatus('人像加载失败，可切换到下一张');
    });
    syncActions();
    els.title.textContent = detail.title;
    els.summary.textContent = detail.summary;

    els.tags.textContent = '';
    const tags = [
      labelOf(taxonomy, 'peopleCount', detail.peopleCount),
      labelOf(taxonomy, 'posture', detail.posture),
      labelOf(taxonomy, 'shotType', detail.shotType),
      ...(detail.composition || []).map(v => labelOf(taxonomy, 'composition', v)),
      labelOf(taxonomy, 'cameraAngle', detail.cameraAngle),
      labelOf(taxonomy, 'orientation', detail.orientation),
      labelOf(taxonomy, 'difficulty', detail.difficulty),
      ...(detail.scene || []).map(v => labelOf(taxonomy, 'scene', v)),
      ...(detail.style || []).map(v => labelOf(taxonomy, 'style', v)),
      ...(detail.mood || []).map(v => labelOf(taxonomy, 'mood', v)),
      ...(detail.props || []).filter(v => v !== 'none').map(v => labelOf(taxonomy, 'props', v))
    ].filter(Boolean);
    for (const t of [...new Set(tags)]) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = t;
      els.tags.appendChild(tag);
    }

    els.tips.textContent = '';
    els.tips.closest('section').hidden = !detail.tips.length;
    for (const t of detail.tips) {
      const li = document.createElement('li');
      const part = document.createElement('span');
      part.className = 'part';
      part.textContent = PART_LABEL[t.part] || t.part;
      const text = document.createElement('span');
      text.textContent = t.text;
      li.append(part, text);
      els.tips.appendChild(li);
    }

    const cast = detail.cast || [];
    els.castSection.hidden = !cast.length;
    els.cast.replaceChildren(...cast.map(person => {
      const item = document.createElement('li');
      const role = document.createElement('strong');
      const direction = document.createElement('p');
      const outfit = document.createElement('p');
      role.textContent = person.role;
      direction.textContent = person.direction;
      outfit.textContent = person.outfit;
      outfit.className = 'cast-outfit';
      item.append(role, direction, outfit);
      return item;
    }));

    const practice = practiceFor?.(detail.studyCase);
    els.study.hidden = !practice;
    els.study.replaceChildren();
    if (practice) {
      const title = document.createElement('p');
      title.className = 'section-title';
      title.textContent = practice.collection.topic?.title || practice.collection.style.name;
      els.study.append(title, renderStudyGuide(practice));
    }

    els.kv.textContent = '';
    const cam = detail.camera || {};
    const rows = [['焦段', cam.focalLength], ['光圈', cam.aperture], ['机位高度', cam.height], ['拍摄距离', cam.distance]]
      .filter(([, v]) => v);
    if (cam.note) rows.push(['备注', cam.note]);
    els.kv.closest('section').hidden = !rows.length;
    for (const [k, v] of rows) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      els.kv.append(dt, dd);
    }

    const mistakes = detail.commonMistakes || [];
    els.mistakesWrap.hidden = !mistakes.length;
    els.mistakes.textContent = '';
    for (const m of mistakes) {
      const li = document.createElement('li');
      li.textContent = m;
      els.mistakes.appendChild(li);
    }

    const map = await indexMap();
    if (detail !== pose) return;
    els.similar.textContent = '';
    els.similar.closest('section').hidden = !detail.skeleton;
    for (const s of search.similar(detail.id, 6)) {
      const entry = map.get(s.id);
      if (!entry) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'similar-item';
      const img = document.createElement('img');
      img.src = entry.thumb;
      img.alt = entry.title;
      img.loading = 'lazy';
      const cap = document.createElement('span');
      cap.textContent = `${entry.title} · ${Math.round(s.sim * 100)}%`;
      btn.append(img, cap);
      btn.addEventListener('click', () => open(s.id, [s.id, ...ids.filter(x => x !== s.id)]));
      els.similar.appendChild(btn);
    }

    els.credit.textContent = '';
    const showCredit = detail.credit && (detail.creditUrl || detail.license !== 'self');
    if (showCredit) {
      const label = document.createElement('span');
      label.textContent = '图片：';
      const link = document.createElement(detail.creditUrl ? 'a' : 'span');
      link.textContent = detail.credit;
      if (detail.creditUrl) {
        link.href = detail.creditUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      els.credit.append(label, link);
      if (detail.licenseUrl) {
        const lic = document.createElement('a');
        lic.href = detail.licenseUrl;
        lic.target = '_blank';
        lic.rel = 'noopener noreferrer';
        lic.textContent = ' 许可协议';
        els.credit.appendChild(lic);
      }
      els.credit.hidden = false;
    } else {
      els.credit.hidden = true;
    }

  }

  async function open(id, list = [id], { resume = false } = {}) {
    if (!built) build();
    ids = list && list.length ? list : [id];
    index = ids.indexOf(id);
    if (index < 0) { index = 0; ids = [id]; }
    const keepDetail = resume && suspended?.id === id && detail?.id === id;
    const scrollTop = suspended?.scrollTop;
    suspended = null;
    if (!dialog.open) dialog.showModal();
    document.body.style.overflow = 'hidden';
    if (keepDetail) {
      // 详情中的同一张全屏返回时，保留已读到的段落。
      syncActions();
      readingArea().scrollTop = scrollTop;
      els.position.textContent = `${index + 1}/${ids.length}`;
      els.previous.disabled = ids.length < 2;
      els.next.disabled = ids.length < 2;
      els.fullscreen.focus({ preventScroll: true });
      return;
    }
    await render();
  }

  function step(delta, notify = false) {
    if (ids.length < 2) return;
    index = (index + delta + ids.length) % ids.length;
    render();
    if (notify) toast?.(`第 ${index + 1} / ${ids.length} 张`);
  }

  function close() {
    suspended = null;
    if (dialog.open) dialog.close();
    document.body.style.overflow = '';
    detail = null;
    requestId++;
  }

  function suspend() {
    if (!dialog.open) return;
    suspended = { id: ids[index], scrollTop: readingArea().scrollTop };
    dialog.close();
    document.body.style.overflow = '';
  }

  return { open, close, suspend, get currentId() { return ids[index] || null; }, get isOpen() { return dialog.open; } };
}
