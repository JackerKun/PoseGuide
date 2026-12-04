/** 合影排布特征取自画面坐标中的全组参考。 */
import { LM, midpoint, VIS_THRESHOLD } from './features.js';

const visible = point => point && point[3] >= VIS_THRESHOLD;
const pairCenter = (a, b) => visible(a) && visible(b) ? [...midpoint(a, b), 0, 1] : null;
const number = value => +value.toFixed(4);

export function describeFormation(people, aspect = 1) {
  if (!people || people.length < 2) return null;
  const heads = [];
  const scales = [];
  for (const points of people) {
    const nose = points[LM.NOSE];
    const shoulder = pairCenter(points[LM.L_SHOULDER], points[LM.R_SHOULDER]);
    const hip = pairCenter(points[LM.L_HIP], points[LM.R_HIP]);
    const center = visible(nose) ? nose : shoulder || points.find(visible);
    if (!center) return null;
    heads.push([center[0] * aspect, center[1]]);
    const pairs = [
      [shoulder, hip, 1], [nose, shoulder, 2.25], [points[LM.L_SHOULDER], points[LM.R_SHOULDER], 1.2],
      [points[2], points[5], 6.5]
    ];
    for (const [a, b, multiplier] of pairs) {
      if (!visible(a) || !visible(b)) continue;
      const length = Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1]) * multiplier;
      if (length < 0.025) continue;
      scales.push(length);
      break;
    }
  }
  heads.sort((a, b) => a[0] - b[0]);
  const n = heads.length;
  const centerX = heads.reduce((sum, [x]) => sum + x, 0) / n;
  const centerY = heads.reduce((sum, [, y]) => sum + y, 0) / n;
  const spanX = heads[n - 1][0] - heads[0][0];
  const ys = heads.map(([, y]) => y);
  const span = Math.max(spanX, Math.max(...ys) - Math.min(...ys), 0.01);
  scales.sort((a, b) => a - b);
  const typical = scales[Math.floor(scales.length / 2)];
  return {
    positions: heads.map(([x, y]) => [number((x - centerX) / span), number((y - centerY) / span)]),
    spread: typical && scales.length >= Math.ceil(n / 2) ? number(Math.log1p(spanX / typical / (n - 1))) : null
  };
}

function sample(points, t) {
  const index = t * (points.length - 1);
  const left = points[Math.floor(index)], right = points[Math.ceil(index)];
  const rest = index % 1;
  return [left[0] + (right[0] - left[0]) * rest, left[1] + (right[1] - left[1]) * rest];
}

function layoutSimilarity(a, b) {
  const size = Math.max(a.length, b.length);
  let horizontal = 0, levels = 0, gaps = 0;
  let previousA, previousB;
  for (let i = 0; i < size; i++) {
    const pointA = sample(a, i / (size - 1)), pointB = sample(b, i / (size - 1));
    horizontal += Math.abs(pointA[0] - pointB[0]);
    levels += Math.abs(pointA[1] - pointB[1]);
    if (previousA) gaps += Math.abs((pointA[0] - previousA[0]) - (pointB[0] - previousB[0]));
    previousA = pointA;
    previousB = pointB;
  }
  return 0.35 * Math.exp(-horizontal / size * 7)
    + 0.40 * Math.exp(-levels / size * 7)
    + 0.25 * Math.exp(-gaps * 2.8);
}

export function formationSimilarity(a, b) {
  if (!a?.positions || !b?.positions || a.positions.length < 2 || b.positions.length < 2) return null;
  const reflected = [...b.positions].reverse().map(([x, y]) => [-x, y]);
  const layout = Math.max(layoutSimilarity(a.positions, b.positions), layoutSimilarity(a.positions, reflected));
  if (a.spread == null || b.spread == null) return layout;
  const spacing = Math.exp(-Math.abs(a.spread - b.spread) * 2.7);
  return layout * 0.76 + spacing * 0.24;
}
