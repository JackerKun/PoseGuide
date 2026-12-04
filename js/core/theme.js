/* 在首屏样式加载前应用主题；图库里的选择会同步到同源页面。 */
(() => {
  const key = 'pg.v1.theme';
  const allowed = ['light', 'dark', 'system'];
  const system = matchMedia('(prefers-color-scheme: dark)');
  const controls = () => document.querySelectorAll('[data-theme-select]');
  const valid = value => allowed.includes(value) ? value : 'light';

  function savedTheme() {
    try { return valid(localStorage.getItem(key)); } catch { return 'light'; }
  }

  let choice = savedTheme();

  function apply() {
    const theme = choice === 'system' ? (system.matches ? 'dark' : 'light') : choice;
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#0e0f11' : '#ffffff';
    for (const control of controls()) control.value = choice;
  }

  apply();
  const updateSystem = () => { if (choice === 'system') apply(); };
  if (system.addEventListener) system.addEventListener('change', updateSystem);
  else system.addListener(updateSystem);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    choice = savedTheme();
    apply();
  });
  document.addEventListener('DOMContentLoaded', () => {
    for (const control of controls()) {
      control.value = choice;
      control.addEventListener('change', () => {
        choice = valid(control.value);
        try { localStorage.setItem(key, choice); } catch { /* 当前页面仍可切换 */ }
        apply();
      });
    }
  }, { once: true });
})();
