/**
 * 拍摄清单和现场模式共用同一份顺序与拍摄进度。
 */
import { loadIndex, loadPose } from './core/datasource.js';
import { local, nextUnshot } from './core/localstore.js';
import { bindPageNavigation } from './core/navigation.js';
import { createLayerHistory } from './core/layer-history.js';
import { createShootingList } from './features/shooting-list.js';
import { skeletonPath } from './pose/sketch.js';
import { bindSkeletonControl, drawSkeleton, skeletonLayer } from './ui/skeleton-view.js';

const $ = (s) => document.querySelector(s);
const overlay = skeletonLayer('reader-skel');
const picker = $('#reader-picker');
const listId = new URLSearchParams(location.search).get('list') || local.currentListId();
const layers = createLayerHistory(renderLayers);
bindPageNavigation('reader');
$('.reader-figure').append(overlay);
const state = {
  ids: [],
  i: 0,
  request: 0,
  cache: new Map()
};
let shooting = false;
let boardScroll = 0;
const firstToShoot = (ids, done) => nextUnshot(ids, done) || ids[0];
const board = createShootingList(listId, (ids, done) => {
  if (!shooting) setCoachReference(firstToShoot(ids, done));
});

function setCoachReference(id) {
  $('#coach').href = id ? `coach.html?${new URLSearchParams({ pose: id, list: listId })}` : 'coach.html';
}

function resumePosition(id) {
  const done = new Set(local.doneIds(listId));
  const target = !state.ids.includes(id) || done.has(id) ? nextUnshot(state.ids, done, id) || id : id;
  return state.ids.indexOf(target);
}

function renderLayers() {
  const session = layers.layers[0];
  const wasShooting = shooting;
  shooting = session?.type === 'shoot' && state.ids.length > 0;
  const finished = shooting && session.finished === true;
  $('#reader-board').hidden = shooting;
  $('#reader-shoot').hidden = !shooting;
  $('#reader-finished').hidden = !finished;
  $('#stage').hidden = $('#reader-camera-bar').hidden = $('#bottom').hidden = finished;
  if (finished) $('#reader-finished-count').textContent = `${state.ids.length} 个姿势已拍完`;
  if (!shooting) {
    if (wasShooting) {
      state.request++;
      board.refresh();
      $('#reader-queue-scroll').scrollTop = boardScroll;
      $('#reader-start').focus({ preventScroll: true });
    }
    if (session) layers.close({ all: true });
  } else if (!wasShooting && !finished) {
    show(resumePosition(history.state?.pgReaderPose || session.poseId));
  }
  if (shooting && layers.top?.type === 'picker') {
    if (!picker.open) openPicker();
  } else if (picker.open) picker.close();
}

function init() {
  state.ids = local.listIds(listId);
  bindSkeletonControl($('#btn-skel'));
  bind();
  renderLayers();
}

function startShooting() {
  state.ids = local.listIds(listId);
  if (!state.ids.length || layers.top) return;
  boardScroll = $('#reader-queue-scroll').scrollTop;
  const done = new Set(local.doneIds(listId));
  const poseId = firstToShoot(state.ids, done);
  if (history.state?.pgReaderPose) {
    const { pgReaderPose, ...entry } = history.state;
    history.replaceState(entry, '');
  }
  layers.open({ type: 'shoot', poseId });
}

async function getPose(id) {
  if (state.cache.has(id)) return state.cache.get(id);
  const p = await loadPose(id);
  state.cache.set(id, p);
  return p;
}

async function show(index) {
  if (!shooting || !state.ids.length || layers.layers[0]?.finished) return;
  state.i = Math.max(0, Math.min(state.ids.length - 1, index));
  const id = state.ids[state.i];
  history.replaceState({ ...history.state, pgReaderPose: id }, '');
  setCoachReference(id);
  const current = ++state.request;
  const stage = $('#stage');
  stage.setAttribute('aria-busy', 'true');
  $('#btn-done').disabled = true;
  $('#fav').disabled = true;
  $('#prev').disabled = state.i === 0;
  $('#next').disabled = state.i === state.ids.length - 1;
  $('#count').textContent = `${state.i + 1} / ${state.ids.length}`;
  $('#title').textContent = '加载姿势…';
  $('#tips').hidden = true;

  let pose;
  try {
    pose = await getPose(id);
  } catch {
    if (current === state.request) $('#title').textContent = '姿势加载失败';
    return;
  }

  if (current !== state.request) return;
  const image = $('#img');
  image.src = pose.images.full.src;
  image.alt = pose.title;
  image.decode().then(() => {
    if (current !== state.request) return;
    const skeleton = pose.imageSkeleton || (pose.skeleton && skeletonPath(pose.skeleton));
    drawSkeleton(overlay, skeleton?.d, skeleton?.viewBox, skeleton?.layers, skeleton?.handD);
    stage.setAttribute('aria-busy', 'false');
    $('#btn-done').disabled = false;
  }).catch(() => {
    if (current === state.request) $('#count').textContent = '照片加载失败';
  });
  $('#title').textContent = pose.title;
  if (!pose.skeleton) setCoachReference(null);
  $('#count').textContent = `${state.i + 1} / ${state.ids.length}`;

  const tips = $('#tips');
  tips.textContent = '';
  for (const t of pose.tips.slice(0, 3)) {
    const span = document.createElement('span');
    span.textContent = t.text;
    tips.appendChild(span);
  }
  tips.hidden = !tips.children.length;

  const fav = local.isFav(id);
  $('#fav').disabled = false;
  $('#fav').textContent = fav ? '♥' : '♡';
  $('#fav').setAttribute('aria-pressed', String(fav));

  updateDone(id);
}

function updateDone(id) {
  const done = local.isDone(id, listId);
  const button = $('#btn-done');
  button.setAttribute('aria-pressed', String(done));
  button.setAttribute('aria-label', done ? '取消已拍' : '标记已拍');
  button.textContent = done ? '✓ 已拍' : '已拍';
}

async function openPicker() {
  const list = $('#reader-list');
  list.textContent = '加载中…';
  picker.showModal();
  let titles = new Map();
  try {
    const index = await loadIndex();
    titles = new Map(index.poses.map(pose => [pose.id, pose.title]));
  } catch {
    // 已加载的条目仍可通过编号跳转。
  }
  if (!picker.open) return;
  list.textContent = '';
  state.ids.forEach((id, i) => {
    const button = document.createElement('button');
    button.className = 'reader-list-item';
    button.type = 'button';
    const title = document.createElement('span');
    title.textContent = `${i + 1}. ${titles.get(id) || state.cache.get(id)?.title || '姿势'}`;
    const progress = document.createElement('span');
    progress.textContent = local.isDone(id, listId) ? '已拍' : '';
    button.append(title, progress);
    if (i === state.i) button.setAttribute('aria-current', 'step');
    button.addEventListener('click', () => {
      layers.close({ after: () => show(i) });
    });
    list.append(button);
  });
  list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
}

function bind() {
  $('#reader-start').addEventListener('click', startShooting);
  for (const id of ['#reader-back', '#reader-finish-back']) {
    $(id).addEventListener('click', () => layers.close({ all: true }));
  }
  $('.tabbar [data-tab="reader"]').addEventListener('click', event => {
    if (shooting && event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
      layers.close({ all: true });
    }
  });
  $('#prev').addEventListener('click', () => show(state.i - 1));
  $('#next').addEventListener('click', () => show(state.i + 1));

  $('#btn-done').addEventListener('click', () => {
    const id = state.ids[state.i];
    const next = !local.isDone(id, listId);
    local.markDone(id, next, listId);
    updateDone(id);
    if (!next) return;
    const done = new Set(local.doneIds(listId));
    const following = nextUnshot(state.ids, done, id);
    if (following) show(state.ids.indexOf(following));
    else {
      layers.update({ finished: true });
      renderLayers();
      $('#reader-finish-back').focus({ preventScroll: true });
    }
  });

  function showPicker() {
    if (layers.top?.type === 'shoot') layers.open({ type: 'picker' });
  }
  $('#count').addEventListener('click', showPicker);
  $('#btn-picker').addEventListener('click', showPicker);
  $('#close-picker').addEventListener('click', () => layers.close());
  picker.addEventListener('cancel', event => {
    event.preventDefault();
    layers.close();
  });

  $('#fav').addEventListener('click', () => {
    const id = state.ids[state.i];
    const on = local.toggleFav(id);
    $('#fav').textContent = on ? '♥' : '♡';
    $('#fav').setAttribute('aria-pressed', String(on));
  });

  document.addEventListener('keydown', (e) => {
    if (!shooting || picker.open || layers.layers[0]?.finished) return;
    if (e.key === 'ArrowLeft') show(state.i - 1);
    if (e.key === 'ArrowRight') show(state.i + 1);
    if (e.key === 'f') $('#fav').click();
    if (e.key === 'Enter' && !e.repeat && e.target === document.body) $('#btn-done').click();
  });

  // 只把单指横向滑动当作翻页。
  let start = null;
  const stage = $('#stage');
  stage.addEventListener('touchstart', e => {
    const finger = e.touches.length === 1 ? e.touches[0] : null;
    start = finger ? { x: finger.clientX, y: finger.clientY } : null;
  }, { passive: true });
  stage.addEventListener('touchend', e => {
    const finger = e.changedTouches[0];
    if (!start || !finger) return;
    const dx = finger.clientX - start.x;
    const dy = finger.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(state.i + (dx > 0 ? -1 : 1));
    start = null;
  }, { passive: true });
  stage.addEventListener('touchcancel', () => { start = null; }, { passive: true });

  // 双击放大
  stage.addEventListener('dblclick', () => {
    $('.reader-figure').classList.toggle('zoomed');
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    const poseId = state.ids[state.i];
    state.ids = local.listIds(listId);
    board.refresh();
    renderLayers();
    if (shooting && !layers.layers[0]?.finished) show(resumePosition(poseId));
  });
}

init();
