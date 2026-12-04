/** 在底部导航上方看图，适应屏幕时可按图墙顺序切换。 */
import { loadPose } from '../core/datasource.js';
import { local } from '../core/localstore.js';
import { bindPoseActions } from '../ui/pose-actions.js';
import { drawSkeleton, skeletonLayer } from '../ui/skeleton-view.js';

const MAX_SCALE = 6;
const SWIPE_EASE = 'cubic-bezier(0.22, 0.72, 0.26, 1)';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const origin = { x: 0, y: 0 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function loadImage(src, title, priority) {
  const image = new Image();
  image.className = 'photo-preview-image';
  image.alt = title;
  image.draggable = false;
  image.fetchPriority = priority;
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  }).then(async image => {
    await image.decode?.().catch(() => {});
    return image;
  });
}

export function createPhotoPreview(root, { getEntry, onVisibility, onDetails, onRequestClose, onPoseChange, toast }) {
  const viewport = root.querySelector('.photo-viewport');
  const track = document.createElement('div');
  track.className = 'photo-track';
  root.querySelector('.photo-preview-figure').replaceWith(track);
  const title = root.querySelector('h2');
  const status = root.querySelector('.photo-preview-status');
  const back = root.querySelector('[data-photo-back-bottom]');
  const smaller = root.querySelector('[data-photo-smaller]');
  const larger = root.querySelector('[data-photo-larger]');
  const reset = root.querySelector('[data-photo-reset]');
  const previous = root.querySelector('[data-photo-previous]');
  const next = root.querySelector('[data-photo-next]');
  const position = root.querySelector('[data-photo-position]');
  const details = root.querySelector('[data-photo-details]');
  const skeleton = root.querySelector('[data-photo-skeleton]');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let active = null;
  const slides = new Map();
  let displacement = 0;
  let animation = null;
  let pending = null;
  let scale = 1;
  let offset = { ...origin };
  const pointers = new Map();
  let start = null;
  let usedPinch = false;
  let lastTap = null;

  function actionId() {
    if (!active || pointers.size || (animation && displacement !== 0)) return null;
    return active.ids[active.index];
  }

  const syncActions = skeleton && bindPoseActions({
    favorite: root.querySelector('[data-photo-fav]'),
    list: root.querySelector('[data-photo-list]'),
    getId: actionId,
    toast
  });

  function syncSkeletonButton(slide) {
    if (!skeleton) return;
    skeleton.disabled = !slide.entry.skD;
    skeleton.setAttribute('aria-pressed', String(slide.element.dataset.skeleton !== 'off' && !skeleton.disabled));
  }

  skeleton?.addEventListener('click', () => {
    const id = actionId();
    if (!id) return;
    const slide = slides.get(active.index);
    const mode = slide.element.dataset.skeleton === 'off' ? 'overlay' : 'off';
    active.skeletonById.set(id, mode);
    slide.element.dataset.skeleton = mode;
    syncSkeletonButton(slide);
    toast?.(mode === 'off' ? '已隐藏骨架' : '已显示骨架');
  });

  function paint() {
    const slide = slides.get(active.index);
    const limits = {
      x: Math.max(0, (slide.width * scale - viewport.clientWidth) / 2),
      y: Math.max(0, (slide.height * scale - viewport.clientHeight) / 2)
    };
    offset = { x: clamp(offset.x, -limits.x, limits.x), y: clamp(offset.y, -limits.y, limits.y) };
    slide.figure.style.transform = `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`;
    smaller.disabled = scale <= 1;
    larger.disabled = scale >= MAX_SCALE;
    if (previous) previous.disabled = scale > 1 || active.index === 0;
    if (next) next.disabled = scale > 1 || active.index === active.ids.length - 1;
    const percentage = Math.round(scale * 100);
    const fitLabel = `适应屏幕，当前 ${percentage}%`;
    reset.title = fitLabel;
    reset.setAttribute('aria-label', fitLabel);
    viewport.classList.toggle('photo-zoomed', scale > 1);
  }

  function fit() {
    if (!active) return;
    for (const slide of slides.values()) {
      slide.width = Math.min(viewport.clientWidth, viewport.clientHeight * slide.aspect);
      slide.height = slide.width / slide.aspect;
      slide.figure.style.width = `${slide.width}px`;
      slide.figure.style.height = `${slide.height}px`;
    }
    paint();
  }

  const translation = x => `translate3d(${x}px, 0, 0)`;

  function moveTrack(x) {
    displacement = x;
    track.style.transform = translation(x);
  }

  function settle(x, onFinish = () => {}) {
    const from = displacement;
    animation?.cancel();
    animation = null;
    moveTrack(x);
    if (from === x || reducedMotion.matches || typeof track.animate !== 'function') {
      onFinish();
      return;
    }
    const movement = track.animate([{ transform: translation(from) }, { transform: translation(x) }], {
      duration: 190, easing: SWIPE_EASE
    });
    animation = movement;
    movement.onfinish = () => {
      if (animation !== movement) return;
      animation = null;
      onFinish();
    };
  }

  function stopRebound() {
    if (animation && displacement === 0) {
      animation.cancel();
      animation = null;
    }
  }

  function relative(clientX, clientY) {
    const box = viewport.getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  }

  function zoom(value, center = origin, baseline = { scale, offset, point: center }) {
    // 等待邻图时仍可缩放当前图，并取消那次翻页。
    if (pending) {
      pending = null;
      syncStatus();
    }
    if (animation && displacement !== 0) return;
    scale = value < 1.02 ? 1 : clamp(value, 1, MAX_SCALE);
    const ratio = scale / baseline.scale;
    offset = {
      x: center.x - (baseline.point.x - baseline.offset.x) * ratio,
      y: center.y - (baseline.point.y - baseline.offset.y) * ratio
    };
    paint();
  }

  function resetZoom() {
    zoom(1);
  }

  function rebase() {
    const [a, b] = pointers.values();
    start = a && {
      scale, offset, point: b ? midpoint(a, b) : a, distance: b ? distance(a, b) : 0,
      at: performance.now()
    };
  }

  function startContact(id, x, y) {
    stopRebound();
    if (!active || animation || pointers.size >= 2) return false;
    if (!pointers.size) {
      usedPinch = false;
      if (pending) {
        pending = null;
        syncStatus();
      }
    }
    pointers.set(id, relative(x, y));
    if (pointers.size === 2) {
      usedPinch = true;
      lastTap = null;
      moveTrack(0);
    }
    rebase();
    return true;
  }

  function moveContacts() {
    if (!start) return;
    const [a, b] = pointers.values();
    if (b && start.distance > 0) {
      zoom(start.scale * distance(a, b) / start.distance, midpoint(a, b), start);
    } else if (scale > 1) {
      offset = { x: start.offset.x + a.x - start.point.x, y: start.offset.y + a.y - start.point.y };
      paint();
    } else if (!usedPinch && start.scale === 1) {
      const dx = a.x - start.point.x;
      const dy = a.y - start.point.y;
      if (!displacement && (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy) * 1.25)) return;
      const neighbor = slides.get(active.index + (dx < 0 ? 1 : -1));
      const width = viewport.clientWidth;
      moveTrack(neighbor?.image ? clamp(dx, -width, width) : clamp(dx * 0.24, -width * 0.16, width * 0.16));
    }
  }

  function endContact(id, x, y, canceled = false) {
    if (!pointers.delete(id)) return;
    const point = relative(x, y);
    if (!pointers.size && !usedPinch && !canceled && start) {
      const dx = point.x - start.point.x;
      const dy = point.y - start.point.y;
      const now = performance.now();
      if (start.scale === 1 && scale === 1 && Math.abs(dx) >= 46 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        lastTap = null;
        step(dx < 0 ? 1 : -1);
      } else if (Math.hypot(dx, dy) >= 14 || now - start.at >= 300) {
        lastTap = null;
      } else if (lastTap && now - lastTap.at < 320 && distance(point, lastTap.point) < 34) {
        zoom(scale > 1 ? 1 : 2.25, point);
        lastTap = null;
      } else {
        lastTap = { at: now, point };
      }
    } else if (canceled) {
      lastTap = null;
    }
    if (!pointers.size && displacement && !animation) settle(0);
    rebase();
  }

  // 手机走 Touch Events，避免移动浏览器的页面手势抢走照片上的触点。
  viewport.addEventListener('touchstart', event => {
    if (event.cancelable) event.preventDefault();
    for (const t of Array.from(event.changedTouches)) startContact(`touch-${t.identifier}`, t.clientX, t.clientY);
  }, { passive: false });
  viewport.addEventListener('touchmove', event => {
    if (event.cancelable) event.preventDefault();
    for (const t of Array.from(event.changedTouches)) {
      const id = `touch-${t.identifier}`;
      if (pointers.has(id)) pointers.set(id, relative(t.clientX, t.clientY));
    }
    moveContacts();
  }, { passive: false });
  for (const type of ['touchend', 'touchcancel']) {
    viewport.addEventListener(type, event => {
      for (const t of Array.from(event.changedTouches)) {
        endContact(`touch-${t.identifier}`, t.clientX, t.clientY, type === 'touchcancel');
      }
    });
  }

  function usesTouchEvents(event) {
    return event.pointerType === 'touch' && typeof TouchEvent === 'function' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  }
  viewport.addEventListener('pointerdown', event => {
    if (usesTouchEvents(event) || event.button !== 0) return;
    if (startContact(event.pointerId, event.clientX, event.clientY)) viewport.setPointerCapture?.(event.pointerId);
  });
  viewport.addEventListener('pointermove', event => {
    if (usesTouchEvents(event) || !pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, relative(event.clientX, event.clientY));
    moveContacts();
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(event, e => {
      if (!usesTouchEvents(e)) {
        endContact(e.pointerId, e.clientX, e.clientY, event !== 'pointerup');
      }
    });
  }

  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    zoom(scale * Math.exp(-event.deltaY * factor * 0.002), relative(event.clientX, event.clientY));
  }, { passive: false });

  viewport.addEventListener('keydown', event => {
    if (event.key === '+' || event.key === '=') zoom(scale * 1.3);
    else if (event.key === '-') zoom(scale / 1.3);
    else if (event.key === '0') resetZoom();
    else if (scale === 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      step(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (scale > 1 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const x = event.key === 'ArrowLeft' ? 48 : event.key === 'ArrowRight' ? -48 : 0;
      const y = event.key === 'ArrowUp' ? 48 : event.key === 'ArrowDown' ? -48 : 0;
      offset = { x: offset.x + x, y: offset.y + y };
      paint();
    } else return;
    event.preventDefault();
  });

  back.addEventListener('click', () => {
    toast?.(back.getAttribute('aria-label') === '返回详情' ? '已返回详情' : '已返回图墙');
    onRequestClose();
  });
  function zoomWithFeedback(value) {
    zoom(value);
    toast?.(scale === 1 ? '已适应屏幕' : `缩放至 ${Math.round(scale * 100)}%`);
  }
  smaller.addEventListener('click', () => zoomWithFeedback(scale / 1.3));
  larger.addEventListener('click', () => zoomWithFeedback(scale * 1.3));
  reset.addEventListener('click', () => zoomWithFeedback(1));
  previous?.addEventListener('click', () => step(-1, true));
  next?.addEventListener('click', () => step(1, true));
  details.addEventListener('click', () => {
    if (!active) return;
    const { ids, index } = active;
    toast?.('已打开姿势详情');
    onDetails(ids[index], ids);
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(viewport);
  else window.addEventListener('resize', fit);

  function showStatus(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  function syncStatus() {
    const slide = slides.get(active.index);
    if (pending) showStatus('正在加载相邻照片…');
    else if (slide.failed) showStatus('照片加载失败');
    else if (!slide.image) showStatus('正在加载照片…');
    else if (slide.fullError) showStatus('原图加载失败，正在显示缩略图');
    else showStatus('');
  }

  function makeSlide(index) {
    const entry = getEntry(active.ids[index]);
    const element = document.createElement('div');
    element.className = 'photo-slide';
    element.dataset.skeleton = entry.skD ? active.skeletonById.get(entry.id) || active.skeletonMode : 'off';
    const figure = document.createElement('div');
    figure.className = 'photo-preview-figure';
    const overlay = skeletonLayer('viewer-skel', entry.skD, entry.skV, entry.skLayers, entry.skHands);
    figure.append(overlay);
    element.append(figure);
    track.append(element);

    const slide = { entry, element, figure, aspect: entry.ar > 0 ? entry.ar : 0.75, image: null };
    slides.set(index, slide);
    const priority = index === active.index ? 'high' : 'auto';

    function display(image, original) {
      if (slides.get(index) !== slide || (!original && slide.original)) return;
      if (slide.image) slide.image.replaceWith(image);
      else figure.prepend(image);
      slide.image = image;
      slide.original = original;
      slide.aspect = image.naturalWidth / image.naturalHeight;
      fit();
      if (index === active.index) syncStatus();
    }

    // 相邻照片保留已解码的元素，切图时沿用同一个元素。
    const thumbnail = loadImage(entry.thumb, entry.title, priority)
      .then(image => display(image, false));
    const full = loadPose(entry.id)
      .then(pose => loadImage(pose.images.full.src, entry.title, priority))
      .then(image => display(image, true))
      .catch(error => {
        slide.fullError = true;
        if (slides.get(index) === slide && index === active.index) syncStatus();
        throw error;
      });
    slide.ready = Promise.any([thumbnail, full]).then(() => true, () => {
      slide.failed = true;
      if (slides.get(index) === slide && index === active.index) syncStatus();
      return false;
    });
    return slide;
  }

  function updateSlides() {
    const { ids, index } = active;
    for (const [at, slide] of slides) {
      if (Math.abs(at - index) <= 1) continue;
      slide.element.remove();
      slides.delete(at);
    }
    for (const at of [index, index - 1, index + 1]) {
      if (at < 0 || at >= ids.length) continue;
      const slide = slides.get(at) || makeSlide(at);
      slide.element.style.left = `${(at - index) * 100}%`;
      slide.element.setAttribute('aria-hidden', String(at !== index));
    }
    moveTrack(0);
    const current = slides.get(index);
    title.textContent = current.entry.title;
    position.textContent = `${index + 1}/${ids.length}`;
    syncSkeletonButton(current);
    syncActions?.();
    fit();
    syncStatus();
  }

  function step(delta, notify = false) {
    stopRebound();
    if (!active || scale > 1 || animation || pointers.size) return;
    const index = active.index + delta;
    let target = slides.get(index);
    if (!target) return;
    pending = null;
    lastTap = null;

    function advance() {
      settle(-delta * viewport.clientWidth, () => {
        active.index = index;
        updateSlides();
        onPoseChange(active.ids[index]);
        if (notify) toast?.(`第 ${index + 1} / ${active.ids.length} 张`);
      });
    }

    if (target.image) {
      syncStatus();
      advance();
      return;
    }
    if (target.failed) {
      target.element.remove();
      target = makeSlide(index);
      target.element.style.left = `${delta * 100}%`;
      target.element.setAttribute('aria-hidden', 'true');
    }
    pending = target;
    syncStatus();
    settle(0, async () => {
      const ready = await target.ready;
      if (pending !== target) return;
      pending = null;
      if (ready && target.image) {
        syncStatus();
        advance();
      } else {
        showStatus('相邻照片加载失败，点箭头可重试');
        if (notify) toast?.('照片加载失败，可再点一次重试');
      }
    });
  }

  function open(id, orderedIds, { fromDetails = false } = {}) {
    if (!getEntry(id)) return;
    const index = orderedIds.indexOf(id);
    const skeleton = local.prefs().skeleton;
    active = { ids: index < 0 ? [id] : [...orderedIds], index: Math.max(0, index),
      skeletonMode: skeleton === 'overlay' || skeleton === 'only' ? skeleton : 'off',
      skeletonById: new Map() };
    scale = 1;
    offset = { ...origin };
    back.title = fromDetails ? '返回详情' : '返回';
    back.setAttribute('aria-label', back.title);
    root.hidden = false;
    onVisibility(true);
    updateSlides();
    back.focus({ preventScroll: true });
  }

  function close() {
    if (!active) return;
    active = null;
    pending = null;
    animation?.cancel();
    animation = null;
    slides.clear();
    track.replaceChildren();
    pointers.clear();
    start = null;
    lastTap = null;
    root.hidden = true;
    onVisibility(false);
  }

  return { open, close, get isOpen() { return !!active; }, get currentId() { return active?.ids[active.index]; } };
}
