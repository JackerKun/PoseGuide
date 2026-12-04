import { createLayerHistory } from './layer-history.js';

const storageKey = view => `pg.gallery.${view}`;

export function gallerySnapshot(view) {
  try { return JSON.parse(sessionStorage.getItem(storageKey(view))); } catch { return null; }
}

export function saveGallerySnapshot(view, snapshot) {
  try {
    sessionStorage.setItem(storageKey(view), JSON.stringify(snapshot));
    sessionStorage.setItem('pg.gallery.last', view);
  } catch { /* 浏览器禁用会话存储时，历史记录仍可恢复同页状态。 */ }
}

export function galleryHref(view) {
  return `index.html${gallerySnapshot(view)?.search ?? (view === 'fav' ? '?view=fav' : '')}`;
}

export function syncGalleryLinks(root = document) {
  for (const link of root.querySelectorAll('.tabbar :is([data-tab="all"], [data-tab="fav"])')) {
    link.href = galleryHref(link.dataset.tab);
  }
  for (const link of root.querySelectorAll('[data-gallery-link]')) {
    link.href = galleryHref(link.dataset.galleryLink);
  }
}

export function plainClick(event) {
  return !event.defaultPrevented && event.button === 0 &&
    !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}

export function bindPageNavigation(current) {
  const back = document.querySelector('[data-page-back]');
  function update() {
    syncGalleryLinks();
    if (!back) return;
    let last;
    try { last = sessionStorage.getItem('pg.gallery.last'); } catch { /* 默认返回浏览。 */ }
    back.href = galleryHref(last === 'fav' ? 'fav' : 'all');
  }
  update();
  window.addEventListener('pageshow', update);

  const referrer = document.referrer && new URL(document.referrer);
  const localEntry = referrer && referrer.origin === location.origin &&
    /\/(?:index\.html|reader\.html|coach\.html)?$/.test(referrer.pathname);
  back?.addEventListener('click', event => {
    if (!localEntry || !plainClick(event) || history.length <= 1) return;
    event.preventDefault();
    history.back();
  });
  if (current) {
    document.querySelector(`.tabbar [data-tab="${current}"]`)?.addEventListener('click', event => {
      if (plainClick(event)) event.preventDefault();
    });
  }
}

export function bindPickerHistory(dialog, show) {
  const stack = createLayerHistory((layers) => {
    if (layers.length) show();
    else if (dialog.open) dialog.close();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    stack.close();
  });
  return {
    open() {
      if (!stack.top) stack.open({ type: 'picker' });
    },
    close(after) { stack.close({ after }); },
    restore() { if (stack.top && !dialog.open) show(); }
  };
}
