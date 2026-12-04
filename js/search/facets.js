/**
 * Facet（分面）索引：每个"字段:值"一张位图，多条件筛选 O(选项数 × N/32)。
 * 纯函数，无 DOM 依赖。设计见 docs/开发文档.md §6.2。
 */

/** 可筛选维度定义：UI 直接按这个顺序渲染 */
export const FACETS = [
  { key: 'peopleCount', label: '人数', multi: false },
  { key: 'clothing', label: '服装', multi: true },
  { key: 'posture', label: '姿态', multi: false },
  { key: 'shotType', label: '景别', multi: false },
  { key: 'composition', label: '构图', multi: true },
  { key: 'cameraAngle', label: '机位', multi: false },
  { key: 'orientation', label: '朝向', multi: false },
  { key: 'difficulty', label: '难度', multi: false },
  { key: 'peopleType', label: '人物关系', multi: true },
  { key: 'scene', label: '场景', multi: true },
  { key: 'style', label: '风格', multi: true },
  { key: 'mood', label: '情绪', multi: true },
  { key: 'props', label: '道具', multi: true },
  { key: 'lighting', label: '光线', multi: true },
  { key: 'season', label: '季节', multi: true },
  { key: 'timeOfDay', label: '时段', multi: true },
  { key: 'bodyFocus', label: '身材重点', multi: true }
];

export const MULTI_FACETS = FACETS.filter(f => f.multi).map(f => f.key);

export const GROUP_SIZE_FILTER = 'group';

const words = n => (n + 31) >> 5;

export const orBitmap = (a, b) => !b ? a : !a ? b : a.map((w, i) => w | b[i]);
export const andBitmap = (a, b) => a.map((w, i) => w & b[i]);

export function bitmapToIndices(bm, n) {
  const out = [];
  for (let i = 0; i < n; i++) if (bm[i >> 5] & (1 << (i & 31))) out.push(i);
  return out;
}

export function popcount(bm) {
  let c = 0;
  for (let i = 0; i < bm.length; i++) {
    let x = bm[i];
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    x = (x + (x >>> 4)) & 0x0f0f0f0f;
    c += (x * 0x01010101) >>> 24;
  }
  return c;
}

/** 把一条记录展开成 [facet, value] 对 */
export function facetPairs(pose) {
  const out = [];
  for (const f of FACETS) {
    const v = pose[f.key];
    if (v == null) continue;
    const list = Array.isArray(v) ? v : [v];
    for (const x of list) if (x !== '' && x != null) out.push([f.key, String(x)]);
  }
  if (pose.peopleCount >= 4) out.push(['peopleCount', GROUP_SIZE_FILTER]);
  return out;
}

export class FacetIndex {
  constructor(poses) {
    this.n = poses.length;
    this.byValue = new Map();   // "scene:street" -> Uint32Array
    this.byFacet = new Map();   // "scene" -> Set(values)
    poses.forEach((p, i) => {
      for (const [facet, value] of facetPairs(p)) {
        const key = `${facet}:${value}`;
        let bm = this.byValue.get(key);
        if (!bm) {
          bm = new Uint32Array(words(this.n));
          this.byValue.set(key, bm);
        }
        bm[i >> 5] |= 1 << (i & 31);
        if (!this.byFacet.has(facet)) this.byFacet.set(facet, new Set());
        this.byFacet.get(facet).add(value);
      }
    });
  }

  /** 某维度出现过的所有值（按传入顺序或字典序） */
  values(facet) {
    return [...(this.byFacet.get(facet) || [])];
  }

  bitmapOf(facet, value) {
    return this.byValue.get(`${facet}:${value}`) || null;
  }

  /**
   * 组内 OR（多选任一命中）/ 组间 AND（同时满足）。
   * @param {Object} criteria { scene: ['street'], peopleCount: [1] }
   * @returns {number[]|null} null 表示未筛选（全集）
   */
  filter(criteria = {}) {
    let acc = null;
    for (const [facet, raw] of Object.entries(criteria)) {
      const values = (Array.isArray(raw) ? raw : [raw]).filter(v => v !== '' && v != null);
      if (!values.length) continue;
      let group = null;
      for (const v of values) group = orBitmap(group, this.bitmapOf(facet, v));
      if (!group) return [];            // 选了不存在的值 → 空结果
      acc = acc ? andBitmap(acc, group) : group;
    }
    return acc ? bitmapToIndices(acc, this.n) : null;
  }

  /** 各维度的实时计数（不含自身维度的条件） */
  counts(criteria = {}, scope = null) {
    const out = {};
    const scopeBm = scope === null ? fullBitmap(this.n, true) : indicesToBitmap(scope, this.n);
    for (const facet of FACETS) {
      const others = { ...criteria };
      delete others[facet.key];
      const base = this.filter(others);
      const baseBm = base === null
        ? scopeBm
        : andBitmap(indicesToBitmap(base, this.n), scopeBm);
      const map = {};
      for (const value of this.values(facet.key)) {
        const bm = this.bitmapOf(facet.key, value);
        map[value] = bm ? popcount(andBitmap(baseBm, bm)) : 0;
      }
      out[facet.key] = map;
    }
    return out;
  }
}

export function fullBitmap(n, ones = false) {
  const bm = new Uint32Array(words(n));
  if (ones) bm.fill(0xffffffff);
  // 清掉超出 n 的尾部 bit
  const rem = n % 32;
  if (rem && ones) bm[bm.length - 1] = (1 << rem) - 1;
  return bm;
}

export function indicesToBitmap(indices, n) {
  const bm = new Uint32Array(words(n));
  for (const i of indices) bm[i >> 5] |= 1 << (i & 31);
  return bm;
}
