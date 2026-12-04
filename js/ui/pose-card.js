/**
 * 姿势卡片：返回 DOM 元素（无框架，事件直接挂）。
 * 图片按需懒加载，骨架/纯色占位避免布局抖动。
 */
import { local } from '../core/localstore.js';
import { skeletonLayer } from './skeleton-view.js';

const DIFF_LABEL = { 1: '素人可做', 2: '需引导', 3: '表现力' };

export function labelOf(taxonomy, facet, value) {
  return taxonomy?.[facet]?.values?.[String(value)]?.label || String(value ?? '');
}

function highlight(text, hits) {
  const el = document.createElement('span');
  if (!hits || !hits.length) { el.textContent = text; return el; }
  let rest = text;
  const parts = [];
  // 简单高亮：命中的 token 依次切开（只处理最长 2 个，避免碎片化）
  const tokens = [...new Set(hits)].sort((a, b) => b.length - a.length).slice(0, 2);
  while (rest.length) {
    const hit = tokens.map(t => ({ t, i: rest.toLowerCase().indexOf(t.toLowerCase()) }))
      .filter(x => x.i >= 0)
      .sort((a, b) => a.i - b.i)[0];
    if (!hit) { parts.push(document.createTextNode(rest)); break; }
    if (hit.i > 0) parts.push(document.createTextNode(rest.slice(0, hit.i)));
    const mark = document.createElement('mark');
    mark.textContent = rest.slice(hit.i, hit.i + hit.t.length);
    parts.push(mark);
    rest = rest.slice(hit.i + hit.t.length);
  }
  parts.forEach(p => el.appendChild(p));
  return el;
}

export function renderCard(entry, { taxonomy, hits = [], onOpen, context }) {
  const card = document.createElement('article');
  card.className = entry.ar > 1 ? 'card card-landscape' : 'card';
  if (entry.masterPhoto) card.classList.add('card-master-photo');
  card.dataset.id = entry.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', entry.masterPhoto ? `${entry.title} · ${entry.masterPhoto.artistName}` :
    `${entry.title}（${labelOf(taxonomy, 'peopleCount', entry.peopleCount)}，${labelOf(taxonomy, 'shotType', entry.shotType)}）`);

  const media = document.createElement('div');
  media.className = entry.skD ? 'card-media' : 'card-media no-skeleton';

  const ph = document.createElement('div');
  ph.className = 'ph';
  if (entry.ph) ph.style.background = `linear-gradient(135deg, ${entry.ph}, color-mix(in srgb, ${entry.ph} 60%, #000))`;
  media.appendChild(ph);

  const img = document.createElement('img');
  img.src = entry.thumb;
  img.alt = entry.title;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.width = 480;
  img.height = 640;
  media.appendChild(img);

  if (entry.skD) media.appendChild(skeletonLayer('card-skel', entry.skD, entry.skV, entry.skLayers, entry.skHands));

  const badges = document.createElement('div');
  badges.className = 'card-badges';
  const b1 = document.createElement('span');
  b1.className = 'badge';
  b1.textContent = entry.masterPhoto ? entry.masterPhoto.kind === 'spread' ? '摄影集内页' : '真实作品' :
    labelOf(taxonomy, 'peopleCount', entry.peopleCount);
  badges.appendChild(b1);
  const b2 = document.createElement('span');
  b2.className = 'badge accent';
  b2.textContent = entry.masterPhoto ? '可作姿势参考' : labelOf(taxonomy, 'shotType', entry.shotType);
  if (!entry.masterPhoto || entry.feat) badges.appendChild(b2);
  if ((entry.difficulty ?? 1) >= 3) {
    const b3 = document.createElement('span');
    b3.className = 'badge';
    b3.textContent = DIFF_LABEL[3];
    badges.appendChild(b3);
  }
  media.appendChild(badges);

  const fav = document.createElement('button');
  fav.className = 'card-fav';
  fav.type = 'button';
  fav.textContent = local.isFav(entry.id) ? '♥' : '♡';
  fav.setAttribute('aria-pressed', String(local.isFav(entry.id)));
  fav.setAttribute('aria-label', '收藏');
  fav.addEventListener('click', (e) => {
    e.stopPropagation();
    const on = local.toggleFav(entry.id);
    fav.textContent = on ? '♥' : '♡';
    fav.setAttribute('aria-pressed', String(on));
    window.dispatchEvent(new CustomEvent('pg:fav', { detail: { id: entry.id, on } }));
  });
  media.appendChild(fav);

  const body = document.createElement('div');
  body.className = 'card-body';
  const title = document.createElement('p');
  title.className = 'card-title';
  title.appendChild(highlight(entry.title, hits));
  body.appendChild(title);

  const meta = document.createElement('p');
  meta.className = 'card-meta';
  meta.textContent = context || [
    labelOf(taxonomy, 'scene', entry.scene?.[0]),
    labelOf(taxonomy, 'style', entry.style?.[0]),
    labelOf(taxonomy, 'cameraAngle', entry.cameraAngle)
  ].filter(Boolean).join(' · ');
  if (context) meta.title = context;
  body.appendChild(meta);

  card.append(media, body);

  const open = e => onOpen?.(entry.id, {
    fromImage: e.type === 'keydown' || media.contains(e.target),
    trigger: card
  });
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => {
    if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(e); }
  });

  return card;
}
