/** 每个页面的轻提示随当前界面层移动。 */
export function createToast(host = document.body) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  host.append(el);
  let timer;

  function toast(message, duration = 2000) {
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), duration);
  }

  toast.mount = (target = host) => {
    if (el.parentElement !== target) target.append(el);
  };
  return toast;
}
