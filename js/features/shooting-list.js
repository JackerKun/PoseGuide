import { loadIndex } from '../core/datasource.js';
import { local } from '../core/localstore.js';

export function createShootingList(listId, onChange) {
  const list = document.querySelector('#reader-queue');
  const scroller = document.querySelector('#reader-queue-scroll');
  const empty = document.querySelector('#empty');
  const progress = document.querySelector('#reader-progress');
  const start = document.querySelector('#reader-start');
  const status = document.querySelector('#reader-change');
  let entries = new Map();
  let drag = null;
  let needsRefresh = false;

  function makeRow(id, done) {
    const entry = entries.get(id);
    const title = entry?.title || '姿势 ' + id.replace(/^pose_/, '');
    const row = document.createElement('li');
    row.className = 'reader-queue-row';
    row.dataset.id = id;

    const thumb = document.createElement('div');
    thumb.className = 'reader-queue-thumb';
    if (entry?.thumb) {
      const img = document.createElement('img');
      img.src = entry.thumb;
      img.alt = '';
      img.loading = 'lazy';
      img.draggable = false;
      thumb.append(img);
    }
    const details = document.createElement('div');
    details.className = 'reader-queue-info';
    const name = document.createElement('strong');
    name.textContent = title;
    details.append(name);
    if (done) {
      const badge = document.createElement('span');
      badge.className = 'reader-queue-done';
      badge.textContent = '✓ 已拍';
      details.append(badge);
    }

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'icon-btn reader-queue-handle';
    handle.setAttribute('aria-label', `拖动排序「${title}」，也可用上下方向键`);
    const dots = document.createElement('span');
    dots.setAttribute('aria-hidden', 'true');
    handle.append(dots);
    handle.addEventListener('keydown', event => moveWithKey(event, id));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn reader-queue-remove';
    remove.setAttribute('aria-label', `移除「${title}」`);
    remove.title = '移除';
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      if (drag) return;
      const adjacent = row.nextElementSibling || row.previousElementSibling;
      if (!local.removeFromList(id, listId)) return;
      refresh(adjacent?.dataset.id, '.reader-queue-remove');
      if (!list.children.length) empty.querySelector('a').focus({ preventScroll: true });
      status.textContent = `已移除「${title}」`;
    });

    row.append(thumb, details, handle, remove);
    return row;
  }

  function refresh(focusId, selector = '.reader-queue-handle') {
    if (drag) {
      needsRefresh = true;
      return;
    }
    needsRefresh = false;
    const ids = local.listIds(listId);
    const done = new Set(local.doneIds(listId));
    list.replaceChildren(...ids.map(id => makeRow(id, done.has(id))));
    progress.textContent = `${ids.length} 张 · 已拍 ${ids.filter(id => done.has(id)).length} 张`;
    start.disabled = !ids.length;
    empty.hidden = ids.length > 0;
    onChange(ids, done);
    if (focusId) [...list.children].find(row => row.dataset.id === focusId)
      ?.querySelector(selector)?.focus({ preventScroll: true });
  }

  function saveOrder(id, beforeId) {
    const changed = local.moveBeforeInList(id, beforeId, listId);
    refresh(id);
    if (changed) status.textContent = `已移到第 ${local.listIds(listId).indexOf(id) + 1} 张`;
  }

  function moveWithKey(event, id) {
    if (drag || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const ids = local.listIds(listId);
    const from = ids.indexOf(id);
    const to = from + (event.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= ids.length) return;
    saveOrder(id, ids[to + Number(to > from)]);
    document.activeElement?.closest('.reader-queue-row')?.scrollIntoView({ block: 'nearest' });
  }

  function positionRow() {
    const { row, y, offset } = drag;
    const before = [...list.children].find(other => {
      if (other === row) return false;
      const box = other.getBoundingClientRect();
      return y < box.top + box.height / 2;
    }) || null;
    if (row.nextElementSibling !== before) list.insertBefore(row, before);
    const edge = scroller.getBoundingClientRect();
    const top = Math.max(edge.top, Math.min(y - offset, edge.bottom - row.offsetHeight));
    const delta = top - (row.getBoundingClientRect().top - drag.translation);
    drag.translation = delta;
    row.style.transform = `translateY(${delta}px)`;
  }

  function autoScroll() {
    if (!drag?.active) return;
    const box = scroller.getBoundingClientRect();
    const above = Math.max(0, box.top + 48 - drag.y);
    const below = Math.max(0, drag.y - (box.bottom - 48));
    if (above || below) {
      const previous = scroller.scrollTop;
      scroller.scrollTop += Math.max(-18, Math.min(18, (below - above) / 3));
      if (scroller.scrollTop !== previous) positionRow();
    }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function finish(commit) {
    if (!drag) return;
    const { row, active, frame } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    if (!active) {
      if (needsRefresh) refresh();
      return;
    }
    row.classList.remove('dragging');
    row.style.transform = '';
    if (commit) saveOrder(row.dataset.id, row.nextElementSibling?.dataset.id);
    else refresh(row.dataset.id);
  }

  list.addEventListener('pointerdown', event => {
    const handle = event.target.closest('.reader-queue-handle');
    if (!handle || drag || event.button !== 0 || list.children.length < 2) return;
    const row = handle.closest('.reader-queue-row');
    drag = { pointer: event.pointerId, row, y: event.clientY, startY: event.clientY,
      offset: event.clientY - row.getBoundingClientRect().top, translation: 0, active: false };
    // 捕获指针的列表容器保持原位，条目换位置时仍能收到指尖事件。
    if (event.isTrusted) list.setPointerCapture?.(event.pointerId);
  });
  list.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    drag.y = event.clientY;
    if (!drag.active && Math.abs(drag.y - drag.startY) < 5) return;
    if (!drag.active) {
      drag.active = true;
      drag.row.classList.add('dragging');
      drag.frame = requestAnimationFrame(autoScroll);
    }
    positionRow();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    list.addEventListener(type, event => {
      if (drag?.pointer === event.pointerId) finish(type === 'pointerup');
    });
  }
  list.addEventListener('keydown', event => {
    if (event.key === 'Escape') finish(false);
  });
  window.addEventListener('pagehide', () => finish(false));

  refresh();
  loadIndex().then(index => {
    entries = new Map(index.poses.map(entry => [entry.id, entry]));
    refresh();
  }).catch(() => {});
  return { refresh };
}
