import { local } from '../core/localstore.js';
import { SKELETON_VIEWBOX } from '../pose/sketch.js';

const SVG = 'http://www.w3.org/2000/svg';
const MODES = ['off', 'overlay', 'only'];

export function drawSkeleton(svg, path, viewBox = SKELETON_VIEWBOX, layers, handD) {
  svg.setAttribute('viewBox', viewBox);
  svg.replaceChildren();
  if (!path) return;
  for (const d of layers || [path]) {
    const lines = document.createElementNS(SVG, 'path');
    lines.setAttribute('d', d);
    svg.append(lines);
  }
  if (layers && handD) {
    const hands = document.createElementNS(SVG, 'path');
    hands.setAttribute('d', handD);
    hands.setAttribute('data-hands', '');
    svg.append(hands);
  }
}

export function skeletonLayer(className, path, viewBox, layers, handD) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  drawSkeleton(svg, path, viewBox, layers, handD);
  return svg;
}

export function bindSkeletonControl(control, toast) {
  const select = control.tagName === 'SELECT';
  function sync() {
    const pref = local.prefs().skeleton;
    const mode = MODES.includes(pref) ? pref : 'off';
    document.body.classList.toggle('sk-on', mode !== 'off');
    document.body.classList.toggle('sk-only', mode === 'only');
    if (select) control.value = mode;
    else control.setAttribute('aria-pressed', String(mode !== 'off'));
  }

  control.addEventListener(select ? 'change' : 'click', () => {
    const visible = document.body.classList.contains('sk-on');
    const mode = select ? control.value : visible ? 'off' : 'overlay';
    local.setPref('skeleton', mode);
    window.dispatchEvent(new Event('pg:skeleton'));
    toast?.(mode === 'off' ? '已隐藏骨架' : '已显示骨架');
  });
  window.addEventListener('pg:skeleton', sync);
  sync();
}
