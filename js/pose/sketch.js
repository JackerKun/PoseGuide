/**
 * 把骨架转成一条 SVG path（供卡片/详情/现场模式叠加显示）。
 * 纯函数：构建期写进 index.json，运行时也能直接算。
 * 示意图可传入绘制时的同一坐标转换，照片标注则使用图像坐标。
 */
import { POSE_CONNECTIONS, VIS_THRESHOLD } from './features.js';

export const SKELETON_VIEWBOX = '0 0 480 640';

export function figurePath(points, project) {
  const seg = [];
  for (const [a, b] of POSE_CONNECTIONS) {
    if ((points[a]?.[3] ?? 0) < VIS_THRESHOLD || (points[b]?.[3] ?? 0) < VIS_THRESHOLD) continue;
    const A = project(points[a]), B = project(points[b]);
    seg.push(`M${Math.round(A[0])} ${Math.round(A[1])}L${Math.round(B[0])} ${Math.round(B[1])}`);
  }
  return seg.join('');
}

/**
 * @param {{points:number[][], bboxAspect:number}} skeleton
 * @param {{W?:number,H?:number,pad?:number}} opts
 * @returns {{d:string, viewBox:string}}
 */
export function skeletonPath(skeleton, { W = 480, H = 640, pad = 26 } = {}) {
  const pts = skeleton?.points || [];
  if (pts.length < 33) return { d: '', viewBox: `0 0 ${W} ${H}` };

  const aspect = skeleton.bboxAspect || 0.5;
  let h = H - pad * 2;
  let w = h * aspect;
  if (w > W - pad * 2) {
    w = W - pad * 2;
    h = w / aspect;
  }
  const ox = (W - w) / 2;
  const oy = (H - h) / 2;
  const project = ([x, y]) => [ox + x * w, oy + y * h];
  return { d: figurePath(pts, project), viewBox: `0 0 ${W} ${H}` };
}
