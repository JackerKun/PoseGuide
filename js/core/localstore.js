/**
 * 本地存储：收藏 / 拍摄清单 / 偏好 / 最近浏览。
 * 统一键空间 pg.v1.*，结构变更时升版本并写迁移。
 */
const KEY = 'pg.v1.data';

const DEFAULTS = {
  version: 1,
  prefsVersion: 3,
  fav: [],
  lists: { default: { name: '拍摄清单', ids: [], done: [] } },
  currentList: 'default',
  prefs: { mirror: true, ghost: true, voice: false, skeleton: 'off', gallerySize: 'normal', sort: 'random' },
  recent: []
};

let cache = null;

globalThis.addEventListener?.('pageshow', event => {
  if (event.persisted) cache = null;
});

function load() {
  if (cache) return cache;
  let parsed;
  try {
    const raw = localStorage.getItem(KEY);
    parsed = raw ? JSON.parse(raw) : null;
    cache = parsed && parsed.version === 1 ? { ...DEFAULTS, ...parsed } : structuredCloneSafe(DEFAULTS);
  } catch {
    cache = structuredCloneSafe(DEFAULTS);
  }
  migrateSkeletonPref(cache, parsed);
  return cache;
}

function migrateSkeletonPref(data, persisted) {
  const previous = persisted?.prefs?.skeleton;
  data.prefs = { ...DEFAULTS.prefs, ...data.prefs };
  // 旧版首次打开也会写入「纯骨架」，迁移到照片优先。
  if (persisted?.prefsVersion !== 3 && previous === 'only') data.prefs.skeleton = 'off';
  data.prefsVersion = 3;
}

function structuredCloneSafe(o) {
  return JSON.parse(JSON.stringify(o));
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch (e) {
    console.warn('[localstore] 保存失败（可能是隐私模式或空间已满）', e);
  }
}

function mutate(fn) {
  const data = load();
  const result = fn(data);
  save();
  return result;
}

export function nextUnshot(ids, done, afterId) {
  const start = ids.indexOf(afterId) + 1;
  return ids.slice(start).find(id => !done.has(id)) || ids.slice(0, start).find(id => !done.has(id));
}

export const local = {
  // ── 收藏 ──
  favIds() { return [...load().fav]; },
  isFav(id) { return load().fav.includes(id); },
  toggleFav(id) {
    return mutate(d => {
      const i = d.fav.indexOf(id);
      if (i >= 0) d.fav.splice(i, 1);
      else d.fav.unshift(id);
      return i < 0;
    });
  },

  // ── 清单 ──
  lists() { return load().lists; },
  currentListId() { return load().currentList || 'default'; },
  setCurrentList(id) {
    mutate(d => { if (d.lists[id]) d.currentList = id; });
  },
  createList(name, id = 'l' + Date.now().toString(36)) {
    mutate(d => { d.lists[id] = { name, ids: [], done: [] }; d.currentList = id; });
    return id;
  },
  listIds(id = load().currentList) {
    return [...(load().lists[id]?.ids || [])];
  },
  addToList(poseId, id = load().currentList) {
    return mutate(d => {
      const list = d.lists[id] || (d.lists[id] = { name: '拍摄清单', ids: [], done: [] });
      if (list.ids.includes(poseId)) return false;
      list.ids.push(poseId);
      return true;
    });
  },
  removeFromList(poseId, id = load().currentList) {
    return mutate(d => {
      const list = d.lists[id];
      if (!list) return false;
      const i = list.ids.indexOf(poseId);
      if (i < 0) return false;
      list.ids.splice(i, 1);
      list.done = list.done.filter(x => x !== poseId);
      return true;
    });
  },
  moveInList(poseId, delta, id = load().currentList) {
    return mutate(d => {
      const list = d.lists[id];
      if (!list) return false;
      const i = list.ids.indexOf(poseId);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.ids.length) return false;
      [list.ids[i], list.ids[j]] = [list.ids[j], list.ids[i]];
      return true;
    });
  },
  moveBeforeInList(poseId, beforeId, id = load().currentList) {
    return mutate(d => {
      const list = d.lists[id];
      if (!list || poseId === beforeId) return false;
      const from = list.ids.indexOf(poseId);
      const before = beforeId == null ? list.ids.length : list.ids.indexOf(beforeId);
      if (from < 0 || before < 0 || from === before - 1) return false;
      list.ids.splice(from, 1);
      list.ids.splice(before - Number(from < before), 0, poseId);
      return true;
    });
  },
  markDone(poseId, done = true, id = load().currentList) {
    return mutate(d => {
      const list = d.lists[id];
      if (!list) return false;
      const has = list.done.includes(poseId);
      if (done && !has) list.done.push(poseId);
      if (!done && has) list.done = list.done.filter(x => x !== poseId);
      return true;
    });
  },
  isDone(poseId, id = load().currentList) {
    return (load().lists[id]?.done || []).includes(poseId);
  },
  doneIds(id = load().currentList) {
    return [...(load().lists[id]?.done || [])];
  },

  // ── 偏好 ──
  prefs() { return { ...load().prefs }; },
  setPref(key, value) {
    mutate(d => { d.prefs[key] = value; });
  },

  // ── 最近浏览 ──
  recent() { return [...load().recent]; },
  touchRecent(id) {
    mutate(d => {
      d.recent = [id, ...d.recent.filter(x => x !== id)].slice(0, 40);
    });
  },

  // ── 备份 ──
  export() { return structuredCloneSafe(load()); },
  import(data) {
    if (!data || data.version !== 1) throw new Error('备份文件版本不匹配');
    cache = { ...DEFAULTS, ...data };
    migrateSkeletonPref(cache, data);
    save();
  },
  reset() {
    cache = structuredCloneSafe(DEFAULTS);
    save();
  }
};
