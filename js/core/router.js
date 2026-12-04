/**
 * URL ⇄ 检索状态：URL 是唯一事实来源（可分享、可回退、刷新不丢）。
 * 参数：q / sort / view / pose / list + 各 facet（多选用英文逗号）
 */
import { FACETS } from '../search/facets.js';
import { studyLabels } from '../studies/catalog.js';

const FACET_KEYS = [...FACETS.map(f => f.key), ...Object.keys(studyLabels)];
const SORTS = ['rel', 'new', 'easy', 'random'];
const DEFAULT_SORT = 'random';

export function parse(search = location.search) {
  const sp = new URLSearchParams(search);
  const criteria = {};
  for (const key of FACET_KEYS) {
    const raw = sp.get(key);
    if (!raw) continue;
    const values = raw.split(',').map(s => s.trim()).filter(Boolean);
    if (values.length) criteria[key] = values;
  }
  const sort = SORTS.includes(sp.get('sort')) ? sp.get('sort') : DEFAULT_SORT;
  return {
    criteria,
    text: sp.get('q') || '',
    sort,
    view: sp.get('view') === 'fav' ? 'fav' : 'all',
    pose: sp.get('pose') || null,
    list: sp.get('list') || 'default',
    extra: Object.fromEntries([...sp].filter(([k]) => !FACET_KEYS.includes(k) && !['q', 'sort', 'view', 'pose', 'list'].includes(k)))
  };
}

export function toSearchParams(state) {
  const sp = new URLSearchParams();
  if (state.text) sp.set('q', state.text);
  if (SORTS.includes(state.sort) && state.sort !== DEFAULT_SORT) sp.set('sort', state.sort);
  if (state.view && state.view !== 'all') sp.set('view', state.view);
  if (state.list && state.list !== 'default') sp.set('list', state.list);
  if (state.pose) sp.set('pose', state.pose);
  for (const [facet, values] of Object.entries(state.criteria || {})) {
    if (values && values.length) sp.set(facet, values.join(','));
  }
  for (const [k, v] of Object.entries(state.extra || {})) if (v) sp.set(k, v);
  return sp;
}

/** 写入 URL（replace 用于输入框连续输入，避免历史记录爆炸） */
export function write(state, { replace = false, silent = false } = {}) {
  const qs = toSearchParams(state).toString();
  const url = `${location.pathname}${qs ? '?' + qs : ''}`;
  if (url === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](replace ? history.state : {}, '', url);
  if (!silent) window.dispatchEvent(new Event('pg:urlchange'));
}

export function onChange(cb) {
  const handler = () => cb(parse());
  window.addEventListener('popstate', handler);
  window.addEventListener('pg:urlchange', handler);
  return () => {
    window.removeEventListener('popstate', handler);
    window.removeEventListener('pg:urlchange', handler);
  };
}

/** 生成可分享的绝对链接 */
export function shareUrl(state) {
  const qs = toSearchParams(state).toString();
  return `${location.origin}${location.pathname}${qs ? '?' + qs : ''}`;
}
