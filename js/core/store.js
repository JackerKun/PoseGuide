/** 极简响应式 store：UI 临时状态（不参与分享的状态放这里） */
export function createStore(initial = {}) {
  let state = { ...initial };
  const listeners = new Set();

  const notify = (patch) => {
    for (const fn of listeners) {
      try { fn(state, patch); } catch (e) { console.error('[store]', e); }
    }
  };

  return {
    get(key) { return key === undefined ? state : state[key]; },
    set(patch) {
      state = { ...state, ...patch };
      notify(patch);
      return state;
    },
    toggle(key) {
      return this.set({ [key]: !state[key] });
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}