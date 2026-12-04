/**
 * 骨架特征：归一化 / 关节角 / 方向向量 / 比例 / 镜像 / 特征向量。
 * 纯函数，无 DOM 依赖 —— 浏览器与 Node 构建脚本共用同一份实现（这是数据一致性的前提）。
 * 规范见 docs/开发文档.md §5.7 与 §7.3。
 */

export const LANDMARK_COUNT = 33;
export const VIS_THRESHOLD = 0.3;

/** 关键点索引（与 MediaPipe Pose 一致，不可改） */
export const LM = {
  NOSE: 0, L_EAR: 7, R_EAR: 8,
  L_SHOULDER: 11, R_SHOULDER: 12, L_ELBOW: 13, R_ELBOW: 14, L_WRIST: 15, R_WRIST: 16,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANKLE: 27, R_ANKLE: 28,
  L_HEEL: 29, R_HEEL: 30, L_FOOT: 31, R_FOOT: 32
};

/** 左右互换表（镜像时使用） */
export const LR_PAIRS = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10],
  [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]
];

/** 骨架连线（绘制用） */
export const POSE_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
  [24, 26], [26, 28], [28, 30], [28, 32], [30, 32]
];

/** 特征向量维度顺序（改顺序 = 必须重建索引） */
export const FEATURE_KEYS = [
  'shoulderLine', 'hipLine', 'torsoLean', 'neck',
  'lElbow', 'rElbow', 'lHip', 'rHip', 'lKnee', 'rKnee',
  'lUpperArm.x', 'lUpperArm.y', 'rUpperArm.x', 'rUpperArm.y',
  'lForearm.x', 'lForearm.y', 'rForearm.x', 'rForearm.y',
  'lThigh.x', 'lThigh.y', 'rThigh.x', 'rThigh.y',
  'lShin.x', 'lShin.y', 'rShin.x', 'rShin.y',
  'handToHipL', 'handToHipR', 'wristAboveHipL', 'wristAboveHipR',
  'footGap', 'shoulderToHip', 'headTilt'
];
export const FEATURE_VERSION = 1;

// ---------------------------------------------------------------- 基础工具

const toPoint = p => Array.isArray(p)
  ? { x: p[0], y: p[1], z: p[2] ?? 0, v: p[3] ?? 1 }
  : { x: p.x, y: p.y, z: p.z ?? 0, v: p.visibility ?? p.v ?? 1 };

export const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 以 b 为顶点的夹角（度） */
export function angle3(a, b, c) {
  const abx = a[0] - b[0], aby = a[1] - b[1];
  const cbx = c[0] - b[0], cby = c[1] - b[1];
  const cos = (abx * cbx + aby * cby) / (Math.hypot(abx, aby) * Math.hypot(cbx, cby) + 1e-9);
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}

/** 相对水平的角度（度），y 轴向下，正=向右下倾 */
export const lineAngle = (a, b) =>
  Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;

/** 单位方向向量（只取 x,y） */
export function dir(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) + 1e-9;
  return [dx / len, dy / len];
}

// ---------------------------------------------------------------- 归一化

/**
 * 把任意来源的关键点归一化到人物包围盒。
 * @param {Array} raw 33 个点，[{x,y,z,visibility}] 或 [[x,y,z,v]]
 * @returns {{version:number, space:string, bboxAspect:number, mirrored:boolean, points:number[][]}}
 */
export function normalize(raw, { mirrored = false, minVisibility = VIS_THRESHOLD } = {}) {
  const pts = raw.map(toPoint);
  if (pts.length !== LANDMARK_COUNT) throw new Error(`需要 ${LANDMARK_COUNT} 个关键点，实际 ${pts.length}`);

  const visible = pts.filter(p => p.v >= minVisibility);
  const use = visible.length >= 4 ? visible : pts;
  const xs = use.map(p => p.x), ys = use.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = Math.max(maxX - minX, 1e-6), bh = Math.max(maxY - minY, 1e-6);

  return {
    version: 1,
    space: 'person-bbox',
    bboxAspect: +Math.min(5, Math.max(0.05, bw / bh)).toFixed(4),
    mirrored,
    points: pts.map(p => [
      +((p.x - minX) / bw).toFixed(4),
      +((p.y - minY) / bh).toFixed(4),
      +(p.z / bh).toFixed(4),
      +p.v.toFixed(3)
    ])
  };
}

/** 骨架 → 反向绘制用的绝对坐标（给一个目标框） */
export function toAbsolute(skeleton, box) {
  return skeleton.points.map(([x, y, z, v]) => [
    box.x + x * box.w,
    box.y + y * box.h,
    z,
    v
  ]);
}

/** 骨架自身包围盒：恒为 {x:0,y:0,w:1,h:1}，保留给外部统一接口 */
export const skeletonBBox = () => ({ x: 0, y: 0, w: 1, h: 1 });

/** 水平镜像骨架（左右索引互换 + x 取反） */
export function mirrorSkeleton(skeleton) {
  const pts = skeleton.points.map(p => p.slice());
  for (const [a, b] of LR_PAIRS) {
    const t = pts[a]; pts[a] = pts[b]; pts[b] = t;
  }
  const out = pts.map(([x, y, z, v]) => [+(1 - x).toFixed(4), y, z, v]);
  return { ...skeleton, mirrored: !skeleton.mirrored, points: out };
}

/** 等比例空间：x 按 bboxAspect 换算，避免紧裁图把姿势"压扁" */
export function isotropic(points, bboxAspect) {
  return points.map(([x, y, z, v]) => [(x - 0.5) * bboxAspect, y, z, v]);
}

// ---------------------------------------------------------------- 特征提取

/**
 * 从骨架提取可比较的指标（角度/方向/比例）。
 * 输入必须是 §5.7 规范的包围盒归一化骨架。
 */
export function extract(skeleton) {
  const P = isotropic(skeleton.points, skeleton.bboxAspect ?? 0.4);
  const p = i => P[i];
  const midShoulder = midpoint(p(LM.L_SHOULDER), p(LM.R_SHOULDER));
  const midHip = midpoint(p(LM.L_HIP), p(LM.R_HIP));

  const angles = {
    shoulderLine: lineAngle(p(LM.R_SHOULDER), p(LM.L_SHOULDER)), // 0=水平，正=左肩更低
    hipLine: lineAngle(p(LM.R_HIP), p(LM.L_HIP)),
    torsoLean: lineAngle(midHip, midShoulder) + 90,             // 0=直立，正=向右倒
    neck: angle3(midShoulder, p(LM.L_SHOULDER), p(LM.NOSE)),     // 鼻-肩近似颈角
    lElbow: angle3(p(LM.L_SHOULDER), p(LM.L_ELBOW), p(LM.L_WRIST)),
    rElbow: angle3(p(LM.R_SHOULDER), p(LM.R_ELBOW), p(LM.R_WRIST)),
    lHip: angle3(p(LM.L_SHOULDER), p(LM.L_HIP), p(LM.L_KNEE)),
    rHip: angle3(p(LM.R_SHOULDER), p(LM.R_HIP), p(LM.R_KNEE)),
    lKnee: angle3(p(LM.L_HIP), p(LM.L_KNEE), p(LM.L_ANKLE)),
    rKnee: angle3(p(LM.R_HIP), p(LM.R_KNEE), p(LM.R_ANKLE))
  };

  const dirs = {
    lUpperArm: dir(p(LM.L_SHOULDER), p(LM.L_ELBOW)),
    rUpperArm: dir(p(LM.R_SHOULDER), p(LM.R_ELBOW)),
    lForearm: dir(p(LM.L_ELBOW), p(LM.L_WRIST)),
    rForearm: dir(p(LM.R_ELBOW), p(LM.R_WRIST)),
    lThigh: dir(p(LM.L_HIP), p(LM.L_KNEE)),
    rThigh: dir(p(LM.R_HIP), p(LM.R_KNEE)),
    lShin: dir(p(LM.L_KNEE), p(LM.L_ANKLE)),
    rShin: dir(p(LM.R_KNEE), p(LM.R_ANKLE))
  };

  // y 已按包围盒高度归一化 → 身高 ≡ 1，这些比例天然无量纲
  const ratios = {
    handToHipL: dist(p(LM.L_WRIST), p(LM.L_HIP)),
    handToHipR: dist(p(LM.R_WRIST), p(LM.R_HIP)),
    wristAboveHipL: p(LM.L_HIP)[1] - p(LM.L_WRIST)[1],  // 正=手在髋上方
    wristAboveHipR: p(LM.R_HIP)[1] - p(LM.R_WRIST)[1],
    footGap: Math.abs(p(LM.L_ANKLE)[0] - p(LM.R_ANKLE)[0]),
    shoulderToHip: dist(midShoulder, midHip),
    headTilt: lineAngle(p(LM.R_EAR), p(LM.L_EAR))       // 0=头正，正=向右歪
  };

  return { angles, dirs, ratios };
}

/** 特征向量用的权重（上肢比下肢更能区分人像姿势） */
export const FEATURE_WEIGHTS = FEATURE_KEYS.map(k => {
  if (k.startsWith('lUpperArm') || k.startsWith('rUpperArm')) return 1.4;
  if (k.startsWith('lForearm') || k.startsWith('rForearm')) return 1.2;
  if (k === 'shoulderLine' || k === 'hipLine') return 1.2;
  if (k === 'torsoLean') return 1.3;
  if (k.endsWith('.x') || k.endsWith('.y')) return 1.0;      // 腿/胫
  if (k === 'neck' || k === 'headTilt') return 0.8;
  return 1.0;
});

/** 拍平成定长向量（角度归一到 0~1，其余保持原量纲） */
export function toVector(f) {
  const a = f.angles, d = f.dirs, r = f.ratios;
  const map = {
    shoulderLine: a.shoulderLine / 180, hipLine: a.hipLine / 180,
    torsoLean: a.torsoLean / 180, neck: a.neck / 180,
    lElbow: a.lElbow / 180, rElbow: a.rElbow / 180,
    lHip: a.lHip / 180, rHip: a.rHip / 180,
    lKnee: a.lKnee / 180, rKnee: a.rKnee / 180,
    'lUpperArm.x': d.lUpperArm[0], 'lUpperArm.y': d.lUpperArm[1],
    'rUpperArm.x': d.rUpperArm[0], 'rUpperArm.y': d.rUpperArm[1],
    'lForearm.x': d.lForearm[0], 'lForearm.y': d.lForearm[1],
    'rForearm.x': d.rForearm[0], 'rForearm.y': d.rForearm[1],
    'lThigh.x': d.lThigh[0], 'lThigh.y': d.lThigh[1],
    'rThigh.x': d.rThigh[0], 'rThigh.y': d.rThigh[1],
    'lShin.x': d.lShin[0], 'lShin.y': d.lShin[1],
    'rShin.x': d.rShin[0], 'rShin.y': d.rShin[1],
    handToHipL: r.handToHipL, handToHipR: r.handToHipR,
    wristAboveHipL: r.wristAboveHipL, wristAboveHipR: r.wristAboveHipR,
    footGap: r.footGap, shoulderToHip: r.shoulderToHip, headTilt: r.headTilt / 180
  };
  return FEATURE_KEYS.map(k => +(map[k] ?? 0).toFixed(4));
}

/** 加权余弦相似度（0~1，负值截断） */
export function cosine(a, b, w = FEATURE_WEIGHTS) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    const wi = w[i] ?? 1;
    dot += wi * a[i] * b[i]; na += wi * a[i] * a[i]; nb += wi * b[i] * b[i];
  }
  const s = dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9);
  return Math.max(0, s);
}

/** 两副骨架的直接相似度（内部自动尝试镜像，取向较高者） */
export function similarity(a, b, { mirror = true } = {}) {
  const va = toVector(extract(a));
  const vb = toVector(extract(b));
  let best = cosine(va, vb);
  if (mirror) best = Math.max(best, cosine(va, toVector(extract(mirrorSkeleton(b)))));
  return best;
}

/** 取画面中最大的那个人（多人时教练页默认比对主体） */
export function pickMainPerson(poseList) {
  if (!poseList || !poseList.length) return null;
  return poseList
    .map(p => ({ pose: p, area: (p.bbox?.w ?? 0) * (p.bbox?.h ?? 0) }))
    .sort((x, y) => y.area - x.area)[0].pose;
}

/** 一阶指数平滑，避免分数在帧间乱跳 */
export function smooth(prev, next, alpha = 0.3) {
  return prev == null ? next : alpha * next + (1 - alpha) * prev;
}