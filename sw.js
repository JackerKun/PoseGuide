/**
 * Service Worker：App Shell 预缓存 + 数据 SWR + 图片/模型 cache-first。
 * 换版本时只改 VERSION（会清掉旧缓存）。
 */
const VERSION = 'pg-1.14.3';

const SHELL = [
  './',
  'index.html',
  'reader.html',
  'coach.html',
  'collections.html',
  'manifest.webmanifest',
  'css/tokens.css',
  'css/base.css',
  'css/layout.css',
  'css/components.css',
  'css/viewer.css',
  'css/coach.css',
  'css/studies.css',
  'js/app.js',
  'js/reader.js',
  'js/coach.js',
  'js/core/router.js',
  'js/core/layer-history.js',
  'js/core/navigation.js',
  'js/core/store.js',
  'js/core/datasource.js',
  'js/core/localstore.js',
  'js/core/theme.js',
  'js/search/facets.js',
  'js/search/indexer.js',
  'js/search/scorer.js',
  'js/search/query.js',
  'js/pose/features.js',
  'js/pose/matcher.js',
  'js/pose/rules.js',
  'js/pose/engine.js',
  'js/pose/overlay.js',
  'js/pose/group.js',
  'js/pose/role-tracker.js',
  'js/pose/formation.js',
  'js/pose/sketch.js',
  'js/features/gallery.js',
  'js/features/filter.js',
  'js/features/shooting-list.js',
  'js/features/viewer.js',
  'js/features/photo-preview.js',
  'js/ui/pose-card.js',
  'js/ui/study-card.js',
  'js/ui/pose-actions.js',
  'js/ui/skeleton-view.js',
  'js/ui/toast.js',
  'js/studies/catalog.js',
  'js/studies/masters.js',
  'js/studies/master-countries.js',
  'js/studies/japanese-archive.js',
  'js/studies/styles.js',
  'js/studies/cases.js',
  'data/taxonomy.json',
  'data/master-photos.json',
  'data/synonyms.json',
  'data/presets.json',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(SHELL.map(file => new Request(new URL(file, self.location.href), { cache: 'reload' }))))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res && res.ok) {
    const cache = await caches.open(VERSION);
    cache.put(request, res.clone());
  }
  return res;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);
  return cached || network || new Response('{}', { headers: { 'Content-Type': 'application/json' } });
}

async function networkFirstNav(request) {
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      const cache = await caches.open(VERSION);
      cache.put(request, res.clone());
    }
    return res;
  } catch {
    return (await caches.match(request)) || (await caches.match('index.html')) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 跨域：MediaPipe 运行时与模型 → 永久缓存
  if (url.origin !== self.location.origin) {
    if (/jsdelivr|storage\.googleapis\.com/.test(url.host)) {
      event.respondWith(cacheFirst(request));
    }
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNav(request));
    return;
  }

  if (url.pathname.endsWith('.json')) {
    event.respondWith(networkFirstNav(request));
    return;
  }

  if (/\/assets\/(img|archive|models|wasm|vendor)\//.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
