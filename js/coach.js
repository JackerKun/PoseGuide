/**
 * 姿势教练页：摄像头实时骨架 + 与参考姿势比对打分 + 规则化建议。
 * 全部本地推理；页面不加载任何第三方脚本（除自托管/CDN 的 MediaPipe 运行时）。
 */
import { loadIndex, loadTaxonomy, loadPose } from './core/datasource.js';
import { local, nextUnshot } from './core/localstore.js';
import { bindPageNavigation, bindPickerHistory } from './core/navigation.js';
import { createToast } from './ui/toast.js';
import { PoseEngine } from './pose/engine.js';
import { normalize, smooth, pickMainPerson } from './pose/features.js';
import { compare, frameMetrics, scaleSkeletonTo, smoothScore } from './pose/matcher.js';
import { RuleEngine, generalEngine } from './pose/rules.js';
import { coverRect, createOverlay } from './pose/overlay.js';
import { makeGroupReference, matchGroup } from './pose/group.js';
import { pickTrackedPerson, shirtColor, trackPeople } from './pose/role-tracker.js';

const $ = (s) => document.querySelector(s);

const PARTS = [
  { key: 'head', label: '头颈' },
  { key: 'shoulder', label: '肩线' },
  { key: 'torso', label: '躯干' },
  { key: 'arms', label: '手臂' },
  { key: 'hips', label: '髋部' },
  { key: 'legs', label: '腿部' }
];

let taxonomy = null;
let indexPoses = [];
let refPose = null;
let refRequest = 0;
let groupReference = null;
let groupTracks = [];
let groupRows = [];
let lastGroupUpdate = -Infinity;
let personTracks;
let groupResult = null;
let targetRole = null;
let expandedRole = null;
const roleLocks = new Map();

let engine = null;
let overlay = null;
let stream = null;
let cameraFacing = 'environment';
let running = false;
let preparing = false;
let cameraRequest = 0;
let pendingInference = Promise.resolve();
let inferenceChanges = 0;
let rafOrVfc = null;
let lastTs = 0;
let lastRun = 0;
let lastScore = null;
let rules = generalEngine();
let brightness = null;
let lastBrightnessAt = 0;
let lastAdviceAt = 0;
let lastAdviceKey = '';
let mirror = true;
let showGhost = true;
let photoImage = null;

const video = $('#video');
const canvas = $('#overlay');
const toast = createToast($('#stage'));
const listId = new URLSearchParams(location.search).get('list');
const picker = bindPickerHistory($('#picker'), openPicker);
let advancing = false;
if (listId) $('.tabbar [data-tab="reader"]').href = `reader.html?${new URLSearchParams({ list: listId })}`;
bindPageNavigation('coach');

// ── 初始化 ──
async function init() {
  overlay = createOverlay(canvas);
  renderPartBars();

  try {
    const [idx, tax] = await Promise.all([loadIndex(), loadTaxonomy()]);
    indexPoses = idx.poses.filter(pose => !pose.masterPhoto || pose.feat);
    taxonomy = tax;
  } catch {
    $('#start-error').textContent = '参考库加载失败，可以继续自由练习';
    $('#btn-pick').disabled = true;
  }

  const prefs = local.prefs();
  mirror = prefs.mirror !== false;
  showGhost = prefs.ghost !== false;
  $('#opt-mirror').setAttribute('aria-pressed', String(mirror));
  $('#opt-ghost').setAttribute('aria-pressed', String(showGhost));
  video.classList.toggle('mirrored', mirror);

  const poseId = new URLSearchParams(location.search).get('pose');
  if (poseId) {
    const loaded = await setRef(poseId, { silent: true });
    toast(loaded ? '已载入参考姿势' : '参考姿势加载失败，可重新选择');
  }
  updateListProgress();

  bindEvents();
  picker.restore();
  window.addEventListener('resize', () => {
    overlay.resize();
    if (photoImage && !preparing) analyzeCurrentPhoto();
  });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (photoImage && groupResult) overlay.drawGroup({ image: photoImage, matches: groupResult.matches, showGhost });
    }).observe($('#stage'));
  }
}

function label(facet, value) {
  return taxonomy?.[facet]?.values?.[String(value)]?.label || String(value ?? '');
}

async function setRef(id, { silent = false } = {}) {
  const request = ++refRequest;
  let pose;
  let reference;
  try {
    pose = await loadPose(id);
    if (refRequest !== request) return false;
    if (!pose.skeleton) return false;
    reference = makeGroupReference(pose);
  } catch {
    if (refRequest === request) $('#hint').textContent = '参考姿势加载失败';
    return false;
  }
  try {
    await syncInference(running ? cameraInferenceMode(reference) : engine?.mode, detectionCount(reference));
  } catch {
    if (refRequest === request) {
      await syncInference().catch(() => {});
      if (refRequest === request) setHint('参考姿势的识别设置失败');
    }
    return false;
  }
  if (refRequest !== request) return false;
  refPose = pose;
  setGroupReference(reference);
  $('#ref-img').src = pose.images.thumb.src;
  $('#ref-img').hidden = false;
  $('#ref-title').textContent = pose.title;
  $('#ref-meta').textContent = [label('peopleCount', pose.peopleCount), label('posture', pose.posture),
    label('shotType', pose.shotType), pose.masterPhoto?.artistName].filter(Boolean).join(' · ');
  rules = new RuleEngine();
  lastScore = null;
  updateScore(null);
  updateParts(null);
  $('#advice').replaceChildren();
  overlay.clear();
  if (!silent) writeReferenceUrl(id);
  setHint(reference ? '让大家按编号进入取景框' : '把整个人放进取景框，我会告诉你差在哪');
  updateListProgress();
  if (photoImage) analyzeCurrentPhoto();
  return true;
}

function writeReferenceUrl(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('pose', id);
  else url.searchParams.delete('pose');
  history.replaceState(history.state, '', url);
}

function clearRef() {
  refRequest++;
  refPose = null;
  setGroupReference(null);
  $('#ref-img').hidden = true;
  $('#ref-title').textContent = '自由练习';
  $('#ref-meta').textContent = '未选参考姿势 · 只给通用建议';
  rules = generalEngine();
  lastScore = null;
  updateScore(null);
  updateParts(null);
  $('#advice').replaceChildren();
  writeReferenceUrl();
  updateListProgress();
  updateInference().then(ok => { if (ok && photoImage) analyzeCurrentPhoto(); });
}

function updateListProgress(message) {
  if (!listId) return;
  const ids = local.listIds(listId);
  const done = new Set(local.doneIds(listId));
  const total = ids.filter(id => done.has(id)).length;
  const progress = $('#coach-list-progress');
  const shot = $('#btn-shot');
  progress.hidden = ids.length === 0;
  const status = message || (total === ids.length ? `已拍完 ${total}/${ids.length}` : `已拍 ${total}/${ids.length}`);
  if (progress.textContent !== status) progress.textContent = status;
  shot.hidden = !ids.includes(refPose?.id);
  shot.disabled = preparing || advancing || total === ids.length;
  shot.textContent = total === ids.length ? '拍完' : advancing ? '切换中' : done.has(refPose?.id) ? '下张' : '已拍';
  shot.setAttribute('aria-label', {
    拍完: '清单已拍完', 切换中: '正在切换参考姿势', 下张: '切到下一张未拍姿势', 已拍: '标记已拍'
  }[shot.textContent]);
}

async function markShot() {
  if (!listId || advancing || preparing) return;
  const ids = local.listIds(listId);
  const id = refPose?.id;
  if (!ids.includes(id)) return;
  const done = new Set(local.doneIds(listId));
  if (!done.has(id)) {
    if (!local.markDone(id, true, listId)) return;
    done.add(id);
  }
  const following = nextUnshot(ids, done, id);
  if (!following) {
    updateListProgress();
    toast('清单已全部拍完');
    return;
  }
  advancing = true;
  updateListProgress();
  toast('已记录，正在切换参考');
  const loaded = await setRef(following);
  advancing = false;
  updateListProgress(loaded ? undefined : '已记录，点下张重试');
  toast(loaded ? '已切到下一张未拍姿势' : '进度已保存，可点「下张」重试');
}

// ── 面板 ──
function setGroupReference(reference) {
  groupReference = reference;
  groupTracks = [];
  lastGroupUpdate = -Infinity;
  $('#stage').toggleAttribute('data-group', !!reference);
  $('#parts').hidden = true;
  $('#advice').hidden = !!reference;
  $('#group-guidance').hidden = !reference;
  const host = $('#group-roles');
  host.textContent = '';
  groupRows = (reference?.people || []).map(role => {
    const row = document.createElement('li');
    const marker = document.createElement('button');
    marker.className = 'group-marker';
    marker.type = 'button';
    marker.textContent = role.index + 1;
    marker.setAttribute('aria-label', `查看 ${role.index + 1} 号 ${role.name} 的动作`);
    marker.setAttribute('aria-controls', 'group-person');
    marker.addEventListener('click', () => {
      const show = expandedRole !== role.index;
      selectRole(show ? role.index : null);
      toast(show ? `已展开 ${role.index + 1} 号动作` : '已收起动作提示');
    });
    row.style.setProperty('--role-color', role.color);
    row.append(marker);
    host.append(row);
    return { row, marker, name: role.name, direction: role.direction, score: '', advice: '' };
  });
  resetGroupFeedback();
}

function selectRole(role) {
  expandedRole = role;
  if (targetRole !== role) targetRole = null;
  updateRoleControls();
  const feedback = $('.coach-feedback');
  if (role == null) feedback.scrollTop = 0;
  else {
    const clipped = $('#group-person').getBoundingClientRect().bottom - feedback.getBoundingClientRect().bottom;
    if (clipped > 0) feedback.scrollTop += clipped;
  }
}

function resetGroupFeedback() {
  groupTracks = [];
  lastGroupUpdate = -Infinity;
  personTracks = undefined;
  shirtCanvas = null;
  groupResult = null;
  targetRole = null;
  expandedRole = null;
  roleLocks.clear();
  $('#formation-text').textContent = '按参考照的编号站好';
  $('#spacing-text').textContent = '全员入镜后判断';
  for (const row of groupRows) {
    row.score = '等待入镜';
    row.advice = '';
  }
  updateRoleControls();
  $('.coach-feedback').scrollTop = 0;
}

function updateRoleControls(message = '') {
  const help = $('#binding-help');
  const text = message || (targetRole == null ? '' : `点画面里的组员，将他锁定为 ${targetRole + 1} 号`);
  help.hidden = !text;
  help.textContent = text;
  if (targetRole != null) setHint(text);
  for (const [i, role] of groupRows.entries()) {
    role.marker.setAttribute('aria-expanded', String(i === expandedRole));
    role.row.toggleAttribute('data-locked', roleLocks.has(i));
  }
  const bind = $('#group-bind');
  bind.hidden = !running;
  bind.setAttribute('aria-pressed', String(targetRole != null));
  bind.textContent = targetRole == null ? '点人锁定' : '取消指定';
  $('#group-unlock').hidden = !roleLocks.has(expandedRole);
  renderRoleAdvice();
}

function renderRoleAdvice() {
  const current = groupRows[expandedRole];
  $('#group-person').hidden = !current;
  if (!current) return;
  for (const [selector, value] of [['#person-name', current.name], ['#person-score', current.score],
    ['#person-direction', current.direction], ['#person-advice', current.advice]]) {
    const field = $(selector);
    const text = value || '';
    if (field.textContent !== text) field.textContent = text;
    field.hidden = !text;
  }
}

function selectAtPointer(event) {
  if (!groupResult || (!running && !photoImage)) return;
  if (event.target.closest('button, #privacy, #loading')) return;
  const stage = $('#stage');
  const box = stage.getBoundingClientRect();
  const source = running ? video : { videoWidth: photoImage.naturalWidth, videoHeight: photoImage.naturalHeight };
  const frame = coverRect(source, stage, true);
  const x = (event.clientX - box.left - frame.x) / frame.w;
  const y = (event.clientY - box.top - frame.y) / frame.h;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  const person = pickTrackedPerson(groupResult.found, x, y, frame.w / frame.h);
  if (!person) {
    updateRoleControls('没点到组员，可以再点一次头肩或上身');
    return;
  }
  if (targetRole == null) {
    const assigned = groupResult.matches.find(role => role.trackId === person.trackId);
    if (assigned) selectRole(assigned.index);
    else updateRoleControls('先点下方的编号，再指定这个组员');
    return;
  }
  const role = targetRole;
  for (const [otherRole, id] of roleLocks) {
    if (id === person.trackId && otherRole !== role) roleLocks.delete(otherRole);
  }
  roleLocks.set(role, person.trackId);
  targetRole = null;
  lastGroupUpdate = -Infinity;
  updateRoleControls(`已锁定 ${role + 1} 号组员`);
}

function renderPartBars() {
  const host = $('#parts');
  host.textContent = '';
  for (const p of PARTS) {
    const el = document.createElement('div');
    el.className = 'part-bar';
    el.dataset.key = p.key;
    el.innerHTML = `<span>${p.label}</span><div class="track"><div class="fill"></div></div><span class="num" data-score>--</span>`;
    host.appendChild(el);
  }
}

function updateParts(parts) {
  if (parts && !groupReference) $('#parts').hidden = false;
  document.querySelectorAll('.part-bar').forEach(el => {
    const key = el.dataset.key;
    const scoreEl = el.querySelector('[data-score]');
    const fill = el.querySelector('.fill');
    const item = parts?.[key];
    if (!item) {
      fill.style.width = '0%';
      scoreEl.textContent = '--';
      el.removeAttribute('data-level');
      return;
    }
    fill.style.width = `${Math.max(4, Math.round(item.score))}%`;
    scoreEl.textContent = item.lowConf ? '--' : String(item.score);
    el.dataset.level = item.lowConf ? 'lowconf' : item.score >= 75 ? 'ok' : item.score >= 50 ? 'warn' : 'bad';
  });
}

function updateScore(score) {
  const box = $('#score');
  const val = $('#score-val');
  if (score == null) {
    box.dataset.level = 'none';
    val.textContent = refPose ? '--' : '自由';
    return;
  }
  const s = Math.round(Math.max(0, Math.min(100, score)));
  val.textContent = String(s);
  box.dataset.level = s >= 85 ? 'good' : s >= 65 ? 'ok' : 'low';
}

function showAdvice(list, now) {
  if (!list.length) return;
  const key = list.map(a => a.id).join('|');
  if (key === lastAdviceKey && now - lastAdviceAt < 2500) return;
  lastAdviceKey = key;
  lastAdviceAt = now;

  const host = $('#advice');
  host.textContent = '';
  for (const a of list) {
    const div = document.createElement('div');
    div.className = 'advice';
    const ico = document.createElement('span');
    ico.className = 'ico';
    ico.textContent = '💡';
    const text = document.createElement('span');
    text.textContent = a.text;
    div.append(ico, text);
    host.appendChild(div);
  }
  if (navigator.vibrate) navigator.vibrate(20);
  if (local.prefs().voice) speak(list[0].text);
}

function speak(text) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

// ── 摄像头 ──
function bindEvents() {
  $('#btn-cam').addEventListener('click', () => {
    if (!running) {
      startCamera();
      return;
    }
    stopCamera();
    toast('已停止摄像头');
  });
  $('#btn-switch-camera').addEventListener('click', () => {
    startCamera(switchTarget());
  });
  $('#btn-shot').addEventListener('click', markShot);
  $('#btn-photo').addEventListener('click', () => {
    toast('选择要分析的照片');
    $('#file').click();
  });
  $('#file').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) startPhoto(f);
    e.target.value = '';
  });
  $('#btn-pick').addEventListener('click', () => {
    if (preparing || advancing) return;
    picker.open();
    toast('选择参考姿势');
  });
  $('#picker').addEventListener('close', () => { if (!$('#picker').open) toast.mount(); });
  $('#stage').addEventListener('click', selectAtPointer);
  $('#group-bind').addEventListener('click', () => {
    if (!running || expandedRole == null) return;
    targetRole = targetRole == null ? expandedRole : null;
    updateRoleControls();
  });
  $('#group-unlock').addEventListener('click', () => {
    if (expandedRole == null) return;
    roleLocks.delete(expandedRole);
    targetRole = null;
    lastGroupUpdate = -Infinity;
    updateRoleControls(`已解锁 ${expandedRole + 1} 号组员`);
  });

  $('#opt-ghost').addEventListener('click', (event) => {
    showGhost = !showGhost;
    event.currentTarget.setAttribute('aria-pressed', String(showGhost));
    local.setPref('ghost', showGhost);
    toast(showGhost ? '已显示参考骨架' : '已隐藏参考骨架');
    if (photoImage && !preparing) analyzeCurrentPhoto();
  });
  $('#opt-mirror').addEventListener('click', (event) => {
    mirror = !mirror;
    event.currentTarget.setAttribute('aria-pressed', String(mirror));
    local.setPref('mirror', mirror);
    toast(mirror ? '已开启镜像' : '已关闭镜像');
    video.classList.toggle('mirrored', mirror);
    groupTracks = [];
    groupResult = null;
    lastGroupUpdate = -Infinity;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && running) stopCamera();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) updateListProgress();
  });
  window.addEventListener('pagehide', () => {
    cameraRequest++;
    if (stream) stopCamera();
  });
}

function loading(on, text = '', pct = 0) {
  const box = $('#loading');
  box.hidden = !on;
  if (on) $('#loading-text').textContent = pct ? `${text}（${Math.round(pct * 100)}%）` : text;
}

function switchTarget() {
  return running && cameraFacing === 'user' ? 'environment' : 'user';
}

function cameraSide(facing) {
  return facing === 'user' ? '前置' : '后置';
}

function errorText(e, facing) {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return '摄像头权限被拒绝：在地址栏的锁形图标里重新允许后刷新';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '没有检测到摄像头设备';
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return `无法使用${cameraSide(facing)}摄像头`;
  if (name === 'NotReadableError' || name === 'TrackStartError') return '摄像头被其他应用占用，关掉再重试';
  if (name === 'SecurityError' || !navigator.mediaDevices) return '浏览器要求 HTTPS 或 localhost 才能用摄像头';
  return `启动失败：${e?.message || name || '未知错误'}`;
}

async function ensureEngine() {
  if (engine) return engine;
  const next = new PoseEngine({
    numPoses: detectionCount(),
    onStatus: (text, pct) => loading(true, text, pct)
  });
  await next.init();
  engine = next;
  return engine;
}

function detectionCount(reference = groupReference) {
  return reference ? reference.people.length + 1 : 2;
}

// 合影逐帧检测全体人物，角色延续由 matchGroup 处理。
function cameraInferenceMode(reference = groupReference) {
  return reference ? 'IMAGE' : 'VIDEO';
}

function syncInference(mode = running ? cameraInferenceMode() : engine?.mode, count = detectionCount()) {
  if (!engine) return Promise.resolve();
  const current = engine;
  inferenceChanges++;
  pendingInference = pendingInference.catch(() => {}).then(async () => {
    await current.setNumPoses(count);
    await current.setMode(mode);
  }).finally(() => { inferenceChanges--; });
  return pendingInference;
}

async function updateInference() {
  try {
    await syncInference();
    return true;
  } catch {
    stopCamera();
    $('#start-error').textContent = '识别人数设置失败，请重新开始';
    return false;
  }
}

async function connectCamera(facing, request, allowDefault) {
  const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  const devices = navigator.mediaDevices;
  let media;
  try {
    media = await devices.getUserMedia({ video: { ...size, facingMode: { exact: facing } }, audio: false });
  } catch (error) {
    // 桌面摄像头可能没有朝向信息，允许使用浏览器的默认设备。
    const handheld = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    const unavailable = ['OverconstrainedError', 'ConstraintNotSatisfiedError', 'NotFoundError'].includes(error.name);
    if (!allowDefault || facing !== 'environment' || handheld || !unavailable || request !== cameraRequest) throw error;
    media = await devices.getUserMedia({ video: size, audio: false });
  }
  if (request !== cameraRequest) {
    media.getTracks().forEach(track => track.stop());
    return;
  }
  stream = media;
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  if (request === cameraRequest) {
    cameraFacing = media.getVideoTracks()[0]?.getSettings().facingMode || facing;
  }
}

async function startCamera(facing = 'environment') {
  if (preparing || advancing) return;
  const previousFacing = running ? cameraFacing : null;
  const request = ++cameraRequest;
  preparing = true;
  if (previousFacing) stopCamera();
  updateListProgress();
  $('#btn-cam').disabled = true;
  $('#start-error').textContent = '';
  setMediaControls();
  toast(previousFacing ? '正在切换摄像头' : '正在启动摄像头');
  setHint('正在准备…');
  loading(true, engine ? '正在连接摄像头…' : '加载识别引擎…', engine ? 0 : 0.05);
  try {
    await ensureEngine();
    await syncInference(cameraInferenceMode());
    if (request !== cameraRequest) return;
    loading(true, '正在连接摄像头…');
    let message = previousFacing ? `已切换到${cameraSide(facing)}摄像头` : '摄像头已开启';
    try {
      await connectCamera(facing, request, !previousFacing);
    } catch (error) {
      if (!previousFacing || request !== cameraRequest) throw error;
      stopCamera();
      await connectCamera(previousFacing, request, true);
      message = '切换失败，已恢复原摄像头';
    }
    if (request !== cameraRequest) return;

    running = true;
    photoImage = null;
    lastTs = 0;
    lastRun = 0;
    lastScore = null;
    brightness = null;
    lastBrightnessAt = 0;
    rules.reset();
    resetGroupFeedback();
    setMediaControls();
    toast(message);
    $('#hint').textContent = groupReference ? '让大家按编号进入取景框'
      : refPose ? '尽量复制参考骨架的姿态' : '把整个人放进取景框';
    scheduleFrame();
  } catch (e) {
    if (request === cameraRequest) {
      stopCamera();
      const message = errorText(e, facing);
      $('#start-error').textContent = message;
      toast(message);
    }
  } finally {
    loading(false);
    $('#btn-cam').disabled = false;
    preparing = false;
    setMediaControls();
    updateListProgress();
  }
}

function stopCamera() {
  running = false;
  photoImage = null;
  if (rafOrVfc != null) {
    try {
      if (typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(rafOrVfc);
      else cancelAnimationFrame(rafOrVfc);
    } catch { /* ignore */ }
    rafOrVfc = null;
  }
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  video.srcObject = null;
  overlay.clear();
  updateScore(null);
  updateParts(null);
  $('#parts').hidden = true;
  $('#advice').replaceChildren();
  lastAdviceAt = 0;
  lastAdviceKey = '';
  resetGroupFeedback();
  setMediaControls();
}

function setMediaControls() {
  const source = running ? 'camera' : photoImage ? 'photo' : preparing ? 'loading' : 'idle';
  $('.coach-app').dataset.source = source;
  $('#privacy').hidden = source !== 'idle';
  $('#btn-cam').textContent = running ? '停止' : '开始';
  $('#btn-cam').classList.toggle('icon-stop', running);
  $('#btn-cam').setAttribute('aria-label', running ? '停止识别' : '开始识别');
  const switchCamera = $('#btn-switch-camera');
  const side = cameraSide(switchTarget());
  switchCamera.disabled = preparing;
  switchCamera.textContent = `切${side}`;
  switchCamera.setAttribute('aria-label', `切换到${side}摄像头`);
  $('#btn-photo').textContent = photoImage ? '换照片' : '照片';
  $('#btn-photo').setAttribute('aria-label', photoImage ? '换一张照片分析' : '上传照片分析');
}

function scheduleFrame() {
  if (!running) return;
  if (typeof video.requestVideoFrameCallback === 'function') {
    rafOrVfc = video.requestVideoFrameCallback(tick);
  } else {
    rafOrVfc = requestAnimationFrame(tick);
  }
}

const INTERVAL = 1000 / 18;

function tick(now) {
  if (!running) return;
  const interval = groupReference ? 100 : INTERVAL;
  if (!inferenceChanges && now - lastRun >= interval) {
    lastRun = now;
    detectOnce(now);
  }
  scheduleFrame();
}

function detectOnce(now) {
  const ts = Math.max(Math.floor(now), lastTs + 1);
  lastTs = ts;

  if (now - lastBrightnessAt > 1200) {
    lastBrightnessAt = now;
    measureBrightness();
  }

  let poses = [];
  try {
    poses = engine.detect(video, ts);
  } catch {
    return;
  }
  handlePoses(poses, { video });
}

let brightnessCanvas = null;
function measureBrightness() {
  if (!video.videoWidth) return;
  brightnessCanvas = brightnessCanvas || document.createElement('canvas');
  brightnessCanvas.width = 32;
  brightnessCanvas.height = 18;
  const ctx = brightnessCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, 32, 18);
  const d = ctx.getImageData(0, 0, 32, 18).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  brightness = sum / (d.length / 4);
}

let shirtCanvas = null;
function readShirtColors(video, poses) {
  if (!video.videoWidth || !video.videoHeight || !poses.length) return [];
  shirtCanvas = shirtCanvas || document.createElement('canvas');
  const scale = 192 / Math.max(video.videoWidth, video.videoHeight);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  if (shirtCanvas.width !== width) shirtCanvas.width = width;
  if (shirtCanvas.height !== height) shirtCanvas.height = height;
  const ctx = shirtCanvas.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(video, 0, 0, width, height);
    const frame = ctx.getImageData(0, 0, width, height);
    return poses.map(pose => shirtColor(frame, pose.landmarks));
  } catch {
    return [];
  }
}

// ── 每帧处理 ──
function handlePoses(poses, { video: v = null, img = null } = {}) {
  if (groupReference) {
    handleGroup(poses, v, img);
    return;
  }
  const main = pickMainPerson(poses);

  if (!main) {
    if (img) overlay.drawImage(img, null, {});
    else overlay.draw({ video: v, mirrored: mirror, showGhost: false });
    updateScore(null);
    updateParts(null);
    if (running) setHint('没识别到人：请全身入镜、距镜头 2~4 米、光线别太暗');
    return;
  }

  const sk = normalize(main.landmarks, { mirrored: mirror });
  const fm = frameMetrics(sk, main.bbox, brightness);

  let parts = null;
  let score = null;

  if (refPose) {
    const cmp = compare(refPose.skeleton, sk);
    lastScore = smoothScore(lastScore, cmp.total - fm.framing.penalty);
    score = lastScore;
    parts = cmp.parts;
    fm.ref = cmp.refF;
  }

  const ghost = refPose
    ? scaleSkeletonTo(refPose.skeleton, { x: main.bbox.x, y: main.bbox.y, w: main.bbox.w, h: main.bbox.h })
    : null;

  if (img) {
    // 照片模式：绘制原始画面坐标的关键点（sk.points 是包围盒归一化坐标，只用于比对）
    overlay.drawImage(img, main.landmarks, { ghostPoints: ghost, partScores: parts, showGhost });
  } else {
    overlay.draw({
      video: v, points: main.landmarks, ghostPoints: ghost,
      partScores: parts, mirrored: mirror, showGhost
    });
  }

  updateScore(score);
  updateParts(parts);

  const now = performance.now();
  const advice = rules.evaluate(fm, now);
  if (advice.length) showAdvice(advice, now);

  if (score != null) {
    if (score >= 86 && now - lastAdviceAt > 5000) setHint('很像了，保持住这个姿态');
    else if (score < 45 && now - lastAdviceAt > 5000) setHint('先对整体：脚的位置和重心最重要');
  }
}

function handleGroup(poses, video, image) {
  const width = image?.naturalWidth || video?.videoWidth || 16;
  const height = image?.naturalHeight || video?.videoHeight || 9;
  const now = performance.now();
  if (video) {
    personTracks = trackPeople(poses, personTracks, {
      now, pinned: new Set(roleLocks.values()), colors: readShirtColors(video, poses)
    });
  }
  const detected = video ? personTracks.poses : poses.map((pose, i) => ({ ...pose, trackId: i }));
  const result = matchGroup(groupReference, detected, {
    aspect: width / height, mirrored: !!video && mirror, previous: groupTracks, now, locks: roleLocks
  });
  groupResult = result;
  groupTracks = result.tracks;
  overlay.drawGroup({ video, image, matches: result.matches, showGhost });

  if (!image && now - lastGroupUpdate < 280) return;
  lastGroupUpdate = now;
  updateScore(result.score);
  if (targetRole == null) setHint(`已识别 ${result.detected}/${groupReference.people.length} 人`);
  const tightShot = refPose.shotType === 'closeup' || refPose.shotType === 'detail';
  const needsHeads = tightShot && result.detected < groupReference.people.length;
  $('#formation-text').textContent = needsHeads
    ? `${result.formation.advice}。头肩一起入镜`
    : result.formation.positioning || result.formation.advice;
  $('#spacing-text').textContent = result.formation.spacing || '全员入镜后判断';
  result.matches.forEach((role, i) => {
    const row = groupRows[i];
    row.score = role.score != null ? `${role.locked ? '已锁定 · ' : ''}${role.score}%` : role.points ? '关节不足'
      : role.locked ? '已锁定 · 等待' : '等待入镜';
    row.advice = role.points || role.locked ? role.feedback : '';
  });
  renderRoleAdvice();
}

function setHint(text) {
  const el = $('#hint');
  if (el.textContent !== text) el.textContent = text;
}

// ── 照片分析 ──
async function startPhoto(file) {
  if (preparing || advancing) return;
  preparing = true;
  updateListProgress();
  stopCamera();
  $('#btn-cam').disabled = true;
  $('#start-error').textContent = '';
  setMediaControls();
  toast('正在分析照片');
  loading(true, '加载识别引擎…', 0.05);
  try {
    await ensureEngine();
    await syncInference('IMAGE');
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      img.src = url;
      await (img.decode ? img.decode() : new Promise((res, reject) => { img.onload = res; img.onerror = reject; }));
    } finally {
      URL.revokeObjectURL(url);
    }
    photoImage = img;
    analyzeCurrentPhoto();
    setMediaControls();
    toast('照片分析完成');
  } catch {
    stopCamera();
    $('#start-error').textContent = '照片分析失败，请换一张清晰的照片';
    toast($('#start-error').textContent);
  } finally {
    loading(false);
    $('#btn-cam').disabled = false;
    preparing = false;
    setMediaControls();
    updateListProgress();
  }
}

function analyzeCurrentPhoto() {
  if (!photoImage || engine?.mode !== 'IMAGE') return;
  const poses = engine.detect(photoImage);
  handlePoses(poses, { img: photoImage });
  if (!groupReference) setHint(poses.length ? '分析完成 · 可换一张对比' : '这张没识别到人，换一张全身照试试');
}

// ── 选参考姿势 ──
function openPicker() {
  const dlg = $('#picker');
  dlg.setAttribute('aria-labelledby', 'pick-title');
  dlg.innerHTML = `
    <div class="coach-picker-frame">
      <div class="viewer-side">
        <h2 class="section-title" id="pick-title">选参考姿势</h2>
        <div class="coach-picker-tools">
          <input class="chip" id="pick-query" type="search" placeholder="搜索参考姿势" aria-label="搜索参考姿势" />
          <select class="chip" id="pick-count" aria-label="参考人数">
            <option value="">全部人数</option>
          </select>
        </div>
        <p class="coach-picker-count" id="pick-results" aria-live="polite"></p>
        <div class="similar-grid coach-picker-grid" id="pick-grid"></div>
        <button class="btn coach-picker-more" id="pick-more" type="button" hidden>显示更多</button>
      </div>
      <footer class="viewer-actions">
        <button class="btn ghost" id="pick-free" type="button">自由练习</button>
        <button class="btn" id="pick-close" type="button" autofocus>返回</button>
      </footer>
    </div>`;

  const grid = $('#pick-grid');
  const count = $('#pick-count');
  const query = $('#pick-query');
  const more = $('#pick-more');
  const pageSize = 18;
  let picks = [];
  let shown = 0;

  for (const [value, option] of Object.entries(taxonomy.peopleCount.values)) {
    count.add(new Option(option.label, value));
  }
  count.value = refPose ? String(refPose.peopleCount) : '';

  function appendPicks() {
    for (const pose of picks.slice(shown, shown + pageSize)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'similar-item';
      btn.dataset.poseId = pose.id;
      if (pose.id === refPose?.id) btn.setAttribute('aria-current', 'true');
      const img = document.createElement('img');
      img.src = pose.thumb;
      img.alt = '';
      img.loading = 'lazy';
      const cap = document.createElement('span');
      cap.textContent = `${pose.title} · ${label('peopleCount', pose.peopleCount)}`;
      btn.append(img, cap);
      btn.addEventListener('click', async () => {
        picker.close(async () => {
          if (await setRef(pose.id)) {
            if (!running && !photoImage) startCamera();
            else toast('已更换参考姿势');
          } else toast('参考姿势加载失败，请重试');
        });
      });
      grid.append(btn);
    }
    shown = Math.min(shown + pageSize, picks.length);
    more.hidden = shown >= picks.length;
    $('#pick-results').textContent = picks.length ? `${picks.length} 个参考姿势` : '没有符合条件的参考姿势';
  }

  function filterPicks() {
    const word = query.value.trim().toLowerCase();
    picks = indexPoses.filter(pose => (!count.value || String(pose.peopleCount) === count.value)
      && (!word || [pose.title, pose.summary, ...(pose.keywords || [])].some(text => text?.toLowerCase().includes(word))))
      .reverse();
    grid.textContent = '';
    shown = 0;
    appendPicks();
  }

  query.addEventListener('input', filterPicks);
  count.addEventListener('change', filterPicks);
  more.addEventListener('click', appendPicks);
  $('#pick-free').addEventListener('click', () => {
    picker.close(() => {
      clearRef();
      toast('已进入自由练习');
    });
  });
  $('#pick-close').addEventListener('click', () => picker.close());
  filterPicks();
  if (!dlg.open) dlg.showModal();
  toast.mount(dlg);
}

init();
