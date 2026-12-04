/**
 * 姿势匹配评分：与参考骨架逐部位比对，输出总分 + 分部位得分。
 * 纯函数，无 DOM 依赖。规范见 docs/开发文档.md §7.4。
 */
import {
  extract, toVector, cosine, mirrorSkeleton, smooth,
  midpoint, dist, LM, isotropic
} from './features.js';

const dirAngle = v => Math.atan2(v[1], v[0]) * 180 / Math.PI;

/** 角度差：circular=true 时按 180 环绕处理（方向向量适用） */
function angDiff(a, b, circular = false) {
  let d = a - b;
  if (circular) {
    while (d > 90) d -= 180;
    while (d < -90) d += 180;
  }
  return Math.abs(d);
}

/** 部位定义：权重与容差是和实拍比对校准过的初值，可调 */
export const PART_DEFS = [
  {
    key: 'head', label: '头颈', weight: 0.15,
    metrics: [
      { id: 'neck', get: f => f.angles.neck, tol: 14 },
      { id: 'headTilt', get: f => f.ratios.headTilt, tol: 9 },
      { id: 'noseOffset', get: f => f._noseOffset ?? 0, tol: 0.05 }
    ]
  },
  {
    key: 'shoulder', label: '肩线', weight: 0.15,
    metrics: [
      { id: 'shoulderLine', get: f => f.angles.shoulderLine, tol: 8 },
      { id: 'shoulderToHip', get: f => f.ratios.shoulderToHip, tol: 0.05 }
    ]
  },
  {
    key: 'torso', label: '躯干', weight: 0.20,
    metrics: [
      { id: 'torsoLean', get: f => f.angles.torsoLean, tol: 10 },
      { id: 'twist', get: f => f._twist ?? 0, tol: 0.06 }
    ]
  },
  {
    key: 'arms', label: '手臂', weight: 0.25,
    metrics: [
      { id: 'lElbow', get: f => f.angles.lElbow, tol: 20 },
      { id: 'rElbow', get: f => f.angles.rElbow, tol: 20 },
      { id: 'lUpperArm', get: f => dirAngle(f.dirs.lUpperArm), tol: 16, circular: true },
      { id: 'rUpperArm', get: f => dirAngle(f.dirs.rUpperArm), tol: 16, circular: true },
      { id: 'handToHipL', get: f => f.ratios.handToHipL, tol: 0.08 },
      { id: 'handToHipR', get: f => f.ratios.handToHipR, tol: 0.08 }
    ]
  },
  {
    key: 'hips', label: '髋部', weight: 0.10,
    metrics: [
      { id: 'hipLine', get: f => f.angles.hipLine, tol: 11 },
      { id: 'hipHeight', get: f => f._hipHeight ?? 0.5, tol: 0.06 }
    ]
  },
  {
    key: 'legs', label: '腿部', weight: 0.15,
    metrics: [
      { id: 'lKnee', get: f => f.angles.lKnee, tol: 15 },
      { id: 'rKnee', get: f => f.angles.rKnee, tol: 15 },
      { id: 'lThigh', get: f => dirAngle(f.dirs.lThigh), tol: 13, circular: true },
      { id: 'rThigh', get: f => dirAngle(f.dirs.rThigh), tol: 13, circular: true },
      { id: 'footGap', get: f => f.ratios.footGap, tol: 0.06 }
    ]
  }
];

const VIS_GROUPS = {
  head: [0, 7, 8, 1, 4],
  shoulder: [11, 12],
  torso: [11, 12, 23, 24],
  arms: [13, 14, 15, 16],
  hips: [23, 24],
  legs: [25, 26, 27, 28]
};

function visibilityByPart(points) {
  const out = {};
  for (const [part, idx] of Object.entries(VIS_GROUPS)) {
    const vs = idx.map(i => points[i]?.[3] ?? 0);
    out[part] = vs.reduce((a, b) => a + b, 0) / vs.length;
  }
  return out;
}

/** 计算评分用的附加指标（不参与相似度向量，但局部打分与规则需要） */
export function enrich(skeleton) {
  const f = extract(skeleton);
  const P = isotropic(skeleton.points, skeleton.bboxAspect ?? 0.4);
  const midShoulder = midpoint(P[LM.L_SHOULDER], P[LM.R_SHOULDER]);
  const midHip = midpoint(P[LM.L_HIP], P[LM.R_HIP]);
  f._noseOffset = skeleton.points[LM.NOSE][3] >= 0.3 ? P[LM.NOSE][0] - midShoulder[0] : 0;
  f._twist = midShoulder[0] - midHip[0];
  f._hipHeight = midHip[1];
  f._midShoulder = midShoulder;
  f._midHip = midHip;
  f._nose = P[LM.NOSE];
  f._shoulders = [P[LM.L_SHOULDER], P[LM.R_SHOULDER]];
  f._hips = [P[LM.L_HIP], P[LM.R_HIP]];
  f._wrists = [P[LM.L_WRIST], P[LM.R_WRIST]];
  f._ankles = [P[LM.L_ANKLE], P[LM.R_ANKLE]];
  f._ears = [P[LM.L_EAR], P[LM.R_EAR]];
  f._visibility = visibilityByPart(skeleton.points);
  return f;
}

/**
 * 分部位打分。
 * @returns {{total:number, parts:Object<string,{label:string,score:number,weight:number,lowConf:boolean}>}}
 */
export function scoreAgainst(refF, curF, { weights = null } = {}) {
  const parts = {};
  let total = 0, wsum = 0;

  for (const def of PART_DEFS) {
    const conf = curF._visibility?.[def.key] ?? 1;
    const lowConf = conf < 0.35;
    let sum = 0, w = 0;
    for (const m of def.metrics) {
      const a = m.get(refF), b = m.get(curF);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const s = 100 * Math.max(0, 1 - angDiff(a, b, m.circular) / m.tol);
      sum += s; w += 1;
    }
    const score = w ? sum / w : 0;
    const weight = (weights?.[def.key] ?? def.weight) * (lowConf ? 0.2 : 1);
    parts[def.key] = { label: def.label, score: Math.round(score), weight, lowConf };
    total += score * weight;
    wsum += weight;
  }

  return { total: wsum ? total / wsum : 0, parts };
}

/** 与参考骨架比较（自动尝试镜像，取更接近的那个） */
export function compare(refSkeleton, curSkeleton) {
  const refF = enrich(refSkeleton);
  let curF = enrich(curSkeleton);
  let res = scoreAgainst(refF, curF);
  const mirroredF = enrich(mirrorSkeleton(curSkeleton));
  const resM = scoreAgainst(refF, mirroredF);
  if (resM.total > res.total) { res = resM; curF = mirroredF; res.mirrored = true; }
  return { ...res, refF, curF };
}

/** 两副骨架的余弦相似度（0~1）：给"找相似姿势"用 */
export function similarityOf(refSkeleton, curSkeleton) {
  return cosine(toVector(extract(refSkeleton)), toVector(extract(curSkeleton)));
}

/**
 * 构图检查：需要人物在画面中的包围盒（0~1 画面坐标）。
 * @returns {{penalty:number, issues:string[], subjectRatio:number}}
 */
export function framingCheck(bbox, { minRatio = 0.35, maxRatio = 0.92 } = {}) {
  const issues = [];
  let penalty = 0;
  const ratio = bbox?.h ?? 0;
  if (bbox) {
    if (bbox.y < 0.02) { issues.push('headroom'); penalty += 5; }
    if (bbox.y + bbox.h > 0.985) { issues.push('footcut'); penalty += 5; }
    if (ratio < minRatio) { issues.push('toosmall'); penalty += 3; }
    if (ratio > maxRatio) { issues.push('toobig'); penalty += 3; }
  }
  return { penalty, issues, subjectRatio: ratio };
}

/** 组装规则引擎需要的一帧指标 */
export function frameMetrics(curSkeleton, bbox, brightness = null) {
  const f = enrich(curSkeleton);
  const P = isotropic(curSkeleton.points, curSkeleton.bboxAspect ?? 0.4);
  const eyeY = (P[2][1] + P[5][1]) / 2;
  const midAnkle = midpoint(P[LM.L_ANKLE], P[LM.R_ANKLE]);
  const handNearFace = Math.min(
    dist(P[LM.L_WRIST], P[LM.NOSE]),
    dist(P[LM.R_WRIST], P[LM.NOSE])
  ) < 0.10;
  const hipAnkleDx = Math.abs(f._midHip[0] - midAnkle[0]);
  return {
    cur: f,
    ref: null,
    framing: framingCheck(bbox),
    noseEyeDy: f._nose[1] - eyeY,
    handNearFace,
    hipAnkleDx,
    brightness
  };
}

/** 分数平滑（避免数字乱跳） */
export const smoothScore = (prev, next) => smooth(prev, next, 0.25);

/** 把参考骨架按目标框缩放，供叠加绘制 */
export function scaleSkeletonTo(refSkeleton, box) {
  return refSkeleton.points.map(([x, y, z, v]) => [
    box.x + x * box.w,
    box.y + y * box.h,
    z,
    v
  ]);
}

export { midpoint, dist };