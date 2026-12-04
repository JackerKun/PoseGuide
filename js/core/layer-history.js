/** 让每个打开的界面层对应一个浏览器历史记录。 */
export function createLayerHistory(onChange) {
  let layers = history.state?.pgLayers || [];
  let closing = false;
  let afterClose;

  function replace(next) {
    layers = next;
    history.replaceState({ ...history.state, pgLayers: layers }, '');
  }

  window.addEventListener('popstate', event => {
    const previous = layers;
    layers = event.state?.pgLayers || [];
    closing = false;
    const done = afterClose;
    afterClose = undefined;
    onChange(layers, previous, true);
    done?.();
  });

  return {
    get layers() { return layers; },
    get top() { return layers.at(-1); },
    open(layer, url) {
      if (closing) return;
      const previous = layers;
      layers = [...layers, layer];
      history.pushState({ ...history.state, pgLayers: layers }, '', url);
      onChange(layers, previous, false);
    },
    update(patch) {
      if (!layers.length || closing) return;
      replace([...layers.slice(0, -1), { ...layers.at(-1), ...patch }]);
    },
    close({ all = false, after } = {}) {
      if (closing) return;
      if (!layers.length) {
        after?.();
        return;
      }
      closing = true;
      afterClose = after;
      history.go(all ? -layers.length : -1);
    }
  };
}
