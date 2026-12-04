/**
 * 排序与随机挑选（纯函数）。
 * sort 语义见 docs/开发文档.md §6.4。
 */

/** 给定种子的可复现伪随机。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 排序。entries: [{ id, rel?, updatedAt?, difficulty?, fav? }]
 * @param {'rel'|'new'|'easy'|'random'} sort
 * @param {{seed?:number, exclude?:string}} opts
 * @returns {string[]} 排好序的 id
 */
export function rank(entries, sort = 'rel', { seed = 1, exclude = null } = {}) {
  const list = entries.slice();

  if (sort === 'new') {
    list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')
      || (b.rel || 0) - (a.rel || 0));
    return list.map(e => e.id);
  }

  if (sort === 'easy') {
    list.sort((a, b) => (a.difficulty ?? 2) - (b.difficulty ?? 2)
      || (b.fav ? 1 : 0) - (a.fav ? 1 : 0)
      || (b.rel || 0) - (a.rel || 0));
    return list.map(e => e.id);
  }

  if (sort === 'random') {
    const pool = exclude ? list.filter(e => e.id !== exclude) : list;
    // 加权洗牌：收藏 ×2、难度 1 ×1.5（现场救场更偏向"素人能做"的姿势）
    const weighted = pool.map(e => ({
      id: e.id,
      key: Math.pow(mulberry32(seed ^ hashString(String(e.id)))(),
        1 / ((e.fav ? 2 : 1) * ((e.difficulty ?? 2) === 1 ? 1.5 : 1)))
    }));
    weighted.sort((a, b) => b.key - a.key);
    return weighted.map(e => e.id);
  }

  list.sort((a, b) => (b.rel || 0) - (a.rel || 0)
    || (b.fav ? 1 : 0) - (a.fav ? 1 : 0)
    || (a.difficulty ?? 2) - (b.difficulty ?? 2)
    || String(a.id).localeCompare(String(b.id)));
  return list.map(e => e.id);
}

/** 从候选里随机挑一个（排除 exclude），用于"帮我挑一个" */
export function pickOne(entries, { seed = Date.now(), exclude = null, weighted = true } = {}) {
  const pool = entries.filter(e => e.id !== exclude);
  if (!pool.length) return null;
  const rnd = mulberry32(seed);
  if (!weighted) return pool[Math.floor(rnd() * pool.length)].id;
  let total = 0;
  const w = pool.map(e => {
    const x = (e.fav ? 2 : 1) * ((e.difficulty ?? 2) === 1 ? 1.5 : 1) * (0.6 + 0.4 * (e.rel ?? 0.5));
    total += x;
    return x;
  });
  let r = rnd() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= w[i];
    if (r <= 0) return pool[i].id;
  }
  return pool[pool.length - 1].id;
}
