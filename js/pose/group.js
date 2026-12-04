/** 合影参考、实时角色分配和屏幕平面的站位评估。 */
import { LANDMARK_COUNT, LM, LR_PAIRS, midpoint, VIS_THRESHOLD } from './features.js';

export const ROLE_COLORS = ['#f3c37b', '#77d9f1', '#8fe3af', '#c9b1ff', '#ffa5cc', '#ffad94'];

const visible = point => point && point[3] >= VIS_THRESHOLD;
const centerOf = (a, b) => visible(a) && visible(b) ? [...midpoint(a, b), 0, 1] : null;
const shoulder = points => centerOf(points[LM.L_SHOULDER], points[LM.R_SHOULDER]);
const hip = points => centerOf(points[LM.L_HIP], points[LM.R_HIP]);
const anchor = points => visible(points[LM.NOSE]) ? points[LM.NOSE] : shoulder(points) || points.find(visible);
const clampScore = value => Math.max(0, Math.min(100, Math.round(value)));
const unit = (a, b, aspect) => {
  if (!visible(a) || !visible(b)) return null;
  const x = (b[0] - a[0]) * aspect, y = b[1] - a[1];
  const length = Math.hypot(x, y);
  return length > 0.006 ? { x: x / length, y: y / length, length } : null;
};

export function makeGroupReference(pose) {
  const { referencePeople, peopleCount, aspectRatio, cast } = pose;
  if (!Array.isArray(referencePeople) || referencePeople.length !== peopleCount || peopleCount < 2
      || !referencePeople.every(points => points.length === LANDMARK_COUNT && anchor(points))) return null;
  return {
    aspect: aspectRatio > 0 ? aspectRatio : 1,
    people: referencePeople.map((points, i) => ({
      points, index: i, name: cast?.[i]?.role || `画面从左第 ${i + 1} 位`,
      direction: cast?.[i]?.direction || '',
      color: ROLE_COLORS[i]
    }))
  };
}

function inCameraFrame(points, referenceAspect, cameraAspect) {
  const w = Math.min(1, referenceAspect / cameraAspect);
  const h = Math.min(1, cameraAspect / referenceAspect);
  return points.map(([x, y, z, v]) => [0.5 + (x - 0.5) * w, 0.5 + (y - 0.5) * h, z, v]);
}

function displayPoints(landmarks, mirrored) {
  const points = landmarks.map(([x, y, z, v]) => [
    mirrored ? 1 - x : x, y, z, x >= 0 && x <= 1 && y >= 0 && y <= 1 ? v : 0
  ]);
  if (mirrored) {
    for (const [left, right] of LR_PAIRS) [points[left], points[right]] = [points[right], points[left]];
  }
  return points;
}

const averageAnchor = list => [
  list.reduce((total, p) => total + p.anchor[0], 0) / list.length,
  list.reduce((total, p) => total + p.anchor[1], 0) / list.length
];
const distance = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.75);

function assign(targets, found, previous, now, locks) {
  // 人数相同且全体平移时，先消除整体位移，再以之前的角色位置稳定分配。
  const equalCount = targets.length === found.length;
  const refCenter = averageAnchor(targets);
  const liveCenter = equalCount ? averageAnchor(found) : refCenter;
  const shift = [liveCenter[0] - refCenter[0], liveCenter[1] - refCenter[1]];
  const goal = targets.map((target, i) => {
    const old = previous[i];
    if (old && now - old.seen <= 1200) {
      return {
        position: [0.24 * (target.anchor[0] + shift[0]) + 0.76 * old.anchor[0],
          0.24 * (target.anchor[1] + shift[1]) + 0.76 * old.anchor[1]],
        tracked: true
      };
    }
    return { position: [target.anchor[0] + shift[0], target.anchor[1] + shift[1]], tracked: false };
  });
  const reserved = new Set(locks.values());
  const costs = goal.map((target, role) => found.map(person => {
    if (locks.has(role)) return locks.get(role) === person.trackId ? 0 : Infinity;
    if (reserved.has(person.trackId)) return Infinity;
    const samePerson = person.trackId != null && person.trackId === previous[role]?.trackId;
    return distance(target.position, person.anchor) - (samePerson ? 0.05 : 0);
  }));
  const memo = new Map();

  function solve(role, used) {
    if (role === targets.length) return { cost: 0, choices: [] };
    const key = role * (1 << found.length) + used;
    if (memo.has(key)) return memo.get(key);
    const rest = solve(role + 1, used);
    const skipCost = locks.has(role) ? 0.35 : equalCount ? 2 : goal[role].tracked ? 0.25 : 0.29;
    let best = { cost: skipCost + rest.cost, choices: [-1, ...rest.choices] };
    for (let i = 0; i < found.length; i++) {
      if (used & (1 << i)) continue;
      const next = solve(role + 1, used | (1 << i));
      const cost = costs[role][i] + next.cost;
      if (cost < best.cost) best = { cost, choices: [i, ...next.choices] };
    }
    memo.set(key, best);
    return best;
  }

  return solve(0, 0).choices;
}

// 只比对双方都可见的骨段。半身/特写缺失的关节不会被扣分。
const segments = [
  ['head', '头颈', '头部', shoulder, LM.NOSE, 32],
  ['head', '头面', '脸部', 5, 2, 27],
  ['head', '头面', '鼻尖', 2, LM.NOSE, 45],
  ['head', '头面', '鼻尖', 5, LM.NOSE, 45],
  ['shoulder', '肩线', '肩', LM.R_SHOULDER, LM.L_SHOULDER, 32],
  ['torso', '躯干', '上半身', hip, shoulder, 32],
  ['arms', '手臂', '手肘', LM.L_SHOULDER, LM.L_ELBOW, 52],
  ['arms', '手臂', '手肘', LM.R_SHOULDER, LM.R_ELBOW, 52],
  ['arms', '手臂', '手腕', LM.L_ELBOW, LM.L_WRIST, 55],
  ['arms', '手臂', '手腕', LM.R_ELBOW, LM.R_WRIST, 55],
  ['hips', '髋部', '髋部', LM.R_HIP, LM.L_HIP, 35],
  ['legs', '腿部', '膝盖', LM.L_HIP, LM.L_KNEE, 48],
  ['legs', '腿部', '膝盖', LM.R_HIP, LM.R_KNEE, 48],
  ['legs', '腿部', '脚踝', LM.L_KNEE, LM.L_ANKLE, 48],
  ['legs', '腿部', '脚踝', LM.R_KNEE, LM.R_ANKLE, 48]
];
const at = (points, key) => typeof key === 'function' ? key(points) : points[key];

function assessPose(target, actual, aspect) {
  const scores = {};
  let correction = null;
  for (const [part, label, joint, start, end, tolerance] of segments) {
    const ref = unit(at(target, start), at(target, end), aspect);
    const cur = unit(at(actual, start), at(actual, end), aspect);
    if (!ref || !cur) continue;
    const delta = Math.atan2(Math.abs(ref.x * cur.y - ref.y * cur.x), ref.x * cur.x + ref.y * cur.y) * 180 / Math.PI;
    const score = clampScore(100 * (1 - delta / tolerance));
    const values = scores[part] ?? (scores[part] = []);
    values.push(score);
    const severity = delta / tolerance;
    if (delta < 11 || severity <= (correction?.severity || 0)) continue;
    const dx = ref.x - cur.x, dy = ref.y - cur.y;
    const where = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '右' : '左') : (dy > 0 ? '下' : '上');
    const endPoint = at(actual, end);
    const side = ['arms', 'legs', 'shoulder'].includes(part)
      ? (endPoint[0] < (anchor(actual)?.[0] ?? 0.5) ? '画面偏左的' : '画面偏右的') : '';
    correction = { severity, message: `${label} · ${side}${joint}往画面${where}方调整一点` };
  }
  const parts = Object.fromEntries(Object.entries(scores).map(([part, values]) => [
    part, { score: clampScore(values.reduce((a, b) => a + b, 0) / values.length) }
  ]));
  const values = Object.values(parts);
  return {
    parts,
    score: values.length ? clampScore(values.reduce((sum, part) => sum + part.score, 0) / values.length) : null,
    feedback: correction?.message ?? (values.length ? '可见部位接近参考，保持动作' : '请露出头肩、手臂或腿部以便比对')
  };
}

function typicalScale(matches, aspect) {
  const scale = [];
  for (const match of matches) {
    const ref = match.target, actual = match.points;
    for (const [start, end] of [[shoulder, hip], [LM.NOSE, shoulder], [LM.L_SHOULDER, LM.R_SHOULDER], [5, 2]]) {
      const a = unit(at(ref, start), at(ref, end), aspect);
      const b = unit(at(actual, start), at(actual, end), aspect);
      if (a && b) {
        scale.push(b.length / a.length);
        break;
      }
    }
  }
  scale.sort((a, b) => a - b);
  return scale.length ? Math.max(0.2, Math.min(4, scale[Math.floor(scale.length / 2)])) : 1;
}

function assessFormation(matches, found, aspect) {
  const missing = matches.filter(role => !role.points);
  if (found.length > matches.length) return { score: null, advice: '入镜人数多于参考，请让多出的人先离开取景框' };
  if (missing.length) return { score: null, advice: `请补齐 ${missing.map(role => `${role.index + 1} 号位`).join('、')}` };

  const scale = typicalScale(matches, aspect);
  let spacing, levels, reversed;
  let hasHorizontalPair = false;
  for (let i = 1; i < matches.length; i++) {
    const left = matches[i - 1], right = matches[i];
    const refX = (right.targetAnchor[0] - left.targetAnchor[0]) * scale;
    const refY = (right.targetAnchor[1] - left.targetAnchor[1]) * scale;
    const currentX = right.anchor[0] - left.anchor[0];
    const currentY = right.anchor[1] - left.anchor[1];
    if (refX > 0.04 && currentX < -0.035 && !reversed) {
      reversed = `${i} 号和 ${i + 1} 号的左右顺序反了，请对照编号调整`;
    }
    if (Math.abs(refX) > 0.04) {
      hasHorizontalPair = true;
      const difference = Math.abs(currentX) - Math.abs(refX);
      const severity = Math.abs(difference) / Math.max(0.055, Math.abs(refX));
      if (Math.abs(difference) > 0.035 && severity > 0.27 && (!spacing || severity > spacing.severity)) {
        spacing = { severity, advice: `${i} 号和 ${i + 1} 号间距偏${difference > 0 ? '大，靠近' : '小，拉开'}一点` };
      }
    }
    const differenceY = Math.abs(currentY - refY);
    if (Math.abs(refY) > 0.07 && differenceY > Math.max(0.055, Math.abs(refY) * 0.4) &&
        (!levels || differenceY > levels.severity)) {
      levels = { severity: differenceY, advice: `参考里 ${refY > 0 ? i : i + 1} 号位置更高，调整两人的高低层次` };
    }
  }
  const cut = matches.some(role => role.points.some(point => visible(point) &&
    (point[0] < 0.018 || point[0] > 0.982 || point[1] < 0.017 || point[1] > 0.983)));
  const points = matches.map(role => ({ anchor: role.anchor }));
  const aim = matches.map(role => ({ anchor: role.targetAnchor }));
  const center = averageAnchor(points), target = averageAnchor(aim);
  const shift = center[0] - target[0];
  const advice = [];
  if (cut) advice.push('边缘人物太贴近画框，稍微后退或移动相机');
  if (reversed) advice.push(reversed);
  if (spacing) advice.push(spacing.advice);
  if (levels) advice.push(levels.advice);
  if (!cut && Math.abs(shift) > 0.12) advice.push(`全组往画面${shift > 0 ? '左' : '右'}移一点`);
  return {
    score: clampScore(100 - (cut ? 12 : 0) - (reversed ? 18 : 0) - Math.min(35, (spacing?.severity || 0) * 37)
      - Math.min(24, (levels?.severity || 0) * 170) - (Math.abs(shift) > 0.12 ? 10 : 0)),
    advice: advice.slice(0, 2).join('。') || '站位、间距和高低层次接近参考',
    positioning: advice.find(text => text !== spacing?.advice) || '左右位置和高低层次接近参考',
    spacing: spacing?.advice || (hasHorizontalPair ? '相邻间距接近参考' : '按参考保留前后错位')
  };
}

export function matchGroup(reference, detections, {
  aspect = 16 / 9, mirrored = false, previous = [], now = 0, locks = new Map()
} = {}) {
  const targets = reference.people.map(role => {
    const target = inCameraFrame(role.points, reference.aspect, aspect);
    return { ...role, target, anchor: anchor(target) };
  });
  const found = detections.slice(0, reference.people.length + 1).flatMap(person => {
    if (person.landmarks?.length !== LANDMARK_COUNT) return [];
    const points = displayPoints(person.landmarks, mirrored);
    if (points.filter(visible).length < 4) return [];
    return [{ points, anchor: anchor(points), trackId: person.trackId }];
  });
  const choices = assign(targets, found, previous, now, locks);
  const matches = targets.map((role, i) => {
    const current = found[choices[i]];
    const base = { index: i, name: role.name, direction: role.direction, color: role.color,
      target: role.target, targetAnchor: role.anchor, locked: locks.has(i) };
    if (!current) return { ...base, points: null, score: null, feedback: locks.has(i) ? '等待原来的组员入镜' : '等待入镜' };
    return { ...base, ...current, ...assessPose(role.target, current.points, aspect) };
  });
  const tracks = matches.map((role, i) => {
    if (!role.points) return previous[i] && now - previous[i].seen <= 1200 ? previous[i] : null;
    return { anchor: role.anchor, seen: now, trackId: role.trackId };
  });
  const formation = assessFormation(matches, found, aspect);
  const scores = matches.map(role => role.score).filter(score => score != null);
  return {
    matches, tracks, formation, detected: found.length, found,
    score: formation.score == null || !scores.length ? null
      : clampScore(scores.reduce((a, b) => a + b, 0) / scores.length * 0.75 + formation.score * 0.25)
  };
}
