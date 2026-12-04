import { local } from '../core/localstore.js';

/** 全屏和详情共用收藏与清单的状态和反馈。 */
export function bindPoseActions({ favorite, list, getId, toast }) {
  function sync() {
    const id = getId();
    const saved = Boolean(id && local.isFav(id));
    const listed = Boolean(id && local.listIds().includes(id));
    favorite.disabled = list.disabled = !id;
    favorite.title = saved ? '取消收藏' : '收藏';
    favorite.setAttribute('aria-pressed', String(saved));
    list.setAttribute('aria-pressed', String(listed));
    list.title = listed ? '移出拍摄清单' : '加入拍摄清单';
  }

  favorite.addEventListener('click', () => {
    const id = getId();
    if (!id) return;
    const on = local.toggleFav(id);
    sync();
    toast?.(on ? '已收藏' : '已取消收藏');
    window.dispatchEvent(new CustomEvent('pg:fav', { detail: { id, on } }));
  });

  list.addEventListener('click', () => {
    const id = getId();
    if (!id) return;
    const listed = local.listIds().includes(id);
    if (listed) local.removeFromList(id);
    else local.addToList(id);
    sync();
    toast?.(listed ? '已移出拍摄清单' : '已加入拍摄清单');
  });

  return sync;
}
