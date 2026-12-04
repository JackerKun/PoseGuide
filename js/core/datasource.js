/**
 * 数据源：静态 JSON + 内存缓存。
 * 将来接 Supabase/自建 API 时，只需要换掉这一层的实现。
 */
const cache = new Map();
const photoId = /^photo_[a-f0-9]{16}$/;

// 以「仓库根」为基准解析（页面位于 /admin/ 等子目录时也不会错）
const BASE = new URL('../../', import.meta.url);
const url = (p) => new URL(p, BASE).href;

async function fetchJson(url) {
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} 加载失败（HTTP ${res.status}）`);
  const data = await res.json();
  cache.set(url, data);
  return data;
}

let indexPromise = null;
let photosPromise = null;

function loadMasterPhotos() {
  if (!photosPromise) photosPromise = fetchJson(url('data/master-photos.json'))
    .then(data => new Map(data.photos.map(photo => [photo.id, photo])));
  return photosPromise;
}

/** 首屏索引（卡片字段 + facet + 检索文本 + 特征向量） */
export function loadIndex() {
  if (!indexPromise) indexPromise = Promise.all([fetchJson(url('data/index.json')), loadMasterPhotos()])
    .then(([index, photos]) => {
      const entries = [...photos.values()].map(({ id, title, summary, keywords, images, masterPhoto, peopleCount,
        shotType, composition, feat, imageSkeleton }) => ({
        id, title, summary, keywords, masterPhoto, peopleCount, shotType, composition, feat,
        thumb: images.thumb.src, ar: images.full.w / images.full.h,
        skD: imageSkeleton?.d, skV: imageSkeleton?.viewBox, skLayers: imageSkeleton?.layers
      }));
      return { ...index, count: index.count + entries.length, poses: [...index.poses, ...entries] };
    });
  return indexPromise;
}

export const loadTaxonomy = () => fetchJson(url('data/taxonomy.json'));
export const loadSynonyms = () => fetchJson(url('data/synonyms.json'));
export const loadPresets = () => fetchJson(url('data/presets.json'));

/** 单条详情（含完整骨架与口诀） */
export async function loadPose(id) {
  if (photoId.test(String(id))) {
    const photo = (await loadMasterPhotos()).get(id);
    if (!photo) throw new Error(`作品照片不存在：${id}`);
    return photo;
  }
  if (!/^pose_[0-9]{4,6}$/.test(String(id))) throw new Error('非法的姿势 id');
  return fetchJson(url(`data/poses/${id}.json`));
}

/** 批量取详情（用于清单/相似姿势） */
export async function loadPoses(ids) {
  const unique = [...new Set(ids)];
  const out = await Promise.all(unique.map(id => loadPose(id).catch(() => null)));
  return out.filter(Boolean);
}

/** 建 id → index 条目的映射，O(1) 查卡片信息 */
export async function indexMap() {
  const idx = await loadIndex();
  const map = new Map(idx.poses.map(p => [p.id, p]));
  return map;
}

export function clearCache() {
  cache.clear();
  indexPromise = null;
  photosPromise = null;
}
