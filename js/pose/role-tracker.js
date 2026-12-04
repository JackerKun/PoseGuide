/** 以短时位移和衣服色彩维持会话内编号。只保留数值特征。 */
import { LM, VIS_THRESHOLD, midpoint } from './features.js';

const visible = p => p && p[3] >= VIS_THRESHOLD && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
const center = (a, b) => visible(a) && visible(b) ? midpoint(a, b) : null;
const delta = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.8);
const blend = (a, b, factor) => a.map((v, i) => v + (b[i] - v) * factor);
const COLOR_BINS = 16;

function observation(pose, colors) {
  const points = pose.landmarks;
  if (!points || points.filter(visible).length < 4) return null;
  const shoulders = center(points[LM.L_SHOULDER], points[LM.R_SHOULDER]);
  const nose = points[LM.NOSE];
  return { pose, position: shoulders || (visible(nose) ? nose.slice(0, 2) : points.find(visible).slice(0, 2)),
    color: colors };
}

function colorDistance(a, b) {
  if (!a || !b) return null;
  return 1 - a.reduce((sum, v, i) => sum + Math.min(v, b[i]), 0);
}

function linkCost(track, observed, now, locked) {
  const age = now - track.seen;
  const seconds = Math.min(age, 440) / 1000;
  const projected = track.position.map((v, i) => v + track.velocity[i] * seconds);
  const location = delta(projected, observed.position);
  const color = colorDistance(track.color, observed.color);
  if (!locked) {
    if (location > 0.17 || (color != null && color > 0.8 && location > 0.045)) return Infinity;
    return location + (color ?? 0) * 0.13;
  }
  // 短时优先跟随运动；长时遮挡只在衣服特征足够接近时恢复。
  if (age > 540 || location > 0.18) {
    if (color == null || color > 0.28) return Infinity;
    return color * 0.45 + Math.min(location, 0.45) * 0.20;
  }
  if (color != null && color > 0.68) return Infinity;
  return location * 0.85 + (color ?? 0.07) * 0.32;
}

function associate(tracks, found, pinned, now) {
  const costs = tracks.map(track => {
    const locked = pinned.has(track.id);
    const row = found.map(observed => linkCost(track, observed, now, locked));
    if (locked && now - track.seen > 540) {
      found.forEach((candidate, i) => {
        const claimed = tracks.some(other => other.id !== track.id && now - other.seen <= 260
          && delta(other.position, candidate.position) < 0.057 && (colorDistance(other.color, candidate.color) ?? 1) <= 0.28);
        const ambiguous = tracks.some(other => other.id !== track.id && pinned.has(other.id)
          && now - other.seen > 540 && (colorDistance(other.color, candidate.color) ?? 1) <= 0.28
          && Math.abs(colorDistance(other.color, candidate.color) - (colorDistance(track.color, candidate.color) ?? 1)) < 0.09);
        if (claimed || ambiguous) row[i] = Infinity;
      });
      const possible = row.map((cost, i) => ({ cost, color: colorDistance(track.color, found[i].color) }))
        .filter(candidate => Number.isFinite(candidate.cost))
        .sort((a, b) => a.color - b.color);
      // 同色衣服都符合时，保留空号等用户确认。
      if (possible.length > 1 && possible[1].color - possible[0].color < 0.09) return row.map(() => Infinity);
    }
    return row;
  });
  const visited = new Map();

  function solve(i, used) {
    if (i === tracks.length) return { cost: 0, links: [] };
    const key = i * (1 << found.length) + used;
    if (visited.has(key)) return visited.get(key);
    const skip = solve(i + 1, used);
    const penalty = pinned.has(tracks[i].id) ? 0.31 : 0.19;
    let best = { cost: penalty + skip.cost, links: [-1, ...skip.links] };
    for (let j = 0; j < found.length; j++) {
      if (used & (1 << j) || !Number.isFinite(costs[i][j])) continue;
      const rest = solve(i + 1, used | (1 << j));
      const cost = costs[i][j] + rest.cost;
      if (cost < best.cost) best = { cost, links: [j, ...rest.links] };
    }
    visited.set(key, best);
    return best;
  }

  return solve(0, 0).links;
}

export function trackPeople(detections, previous = { records: [], nextId: 1 }, {
  pinned = new Set(), now = 0, colors = []
} = {}) {
  const found = detections.slice(0, 7).map((pose, i) => observation(pose, colors[i])).filter(Boolean);
  const tracks = previous.records
    .filter(track => pinned.has(track.id) || now - track.seen <= 1200)
    .sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || b.seen - a.seen)
    .slice(0, 16);
  const links = associate(tracks, found, pinned, now);
  const ids = Array(found.length);
  const records = tracks.map((track, i) => {
    const observed = found[links[i]];
    if (!observed) return track;
    ids[links[i]] = track.id;
    const dt = (now - track.seen) / 1000;
    const movement = (dt >= 0.03 && dt <= 0.48)
      ? observed.position.map((value, axis) => Math.max(-1.2, Math.min(1.2, (value - track.position[axis]) / dt)))
      : [0, 0];
    const overlap = found.some(other => other !== observed && delta(observed.position, other.position) < 0.055);
    const updateColor = !overlap && observed.color;
    const color = track.color
      ? updateColor && !pinned.has(track.id) ? blend(track.color, updateColor, 0.23) : track.color
      : updateColor || null;
    return { id: track.id, position: observed.position, seen: now, velocity: blend(track.velocity, movement, 0.64), color };
  });
  let nextId = previous.nextId;
  found.forEach((observed, i) => {
    if (ids[i] != null) return;
    const id = nextId++;
    ids[i] = id;
    records.push({ id, seen: now, position: observed.position, velocity: [0, 0], color: observed.color });
  });
  return { records, nextId, poses: found.map((observed, i) => ({ ...observed.pose, trackId: ids[i] })) };
}

function sampleColor(values, r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min;
  if (max < 47 || range / max < 0.24) {
    values[Math.min(3, Math.floor(max / 64))]++;
    return;
  }
  const hue = max === r ? (g - b) / range : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  const slot = ((hue + 6) % 6) * 2;
  const lower = Math.floor(slot);
  values[4 + lower] += 1 - (slot - lower);
  values[4 + (lower + 1) % 12] += slot - lower;
}

export function shirtColor(frame, points) {
  const left = points?.[LM.L_SHOULDER], right = points?.[LM.R_SHOULDER];
  if (!visible(left) || !visible(right) || !frame) return null;
  const { width, height, data } = frame;
  const leftHip = points[LM.L_HIP], rightHip = points[LM.R_HIP];
  const widthInPixels = Math.hypot((left[0] - right[0]) * width, (left[1] - right[1]) * height);
  if (widthInPixels < 6) return null;
  const torso = Math.min(0.28, widthInPixels * 0.80 / height);
  const lowerLeft = visible(leftHip) ? leftHip : [left[0], left[1] + torso];
  const lowerRight = visible(rightHip) ? rightHip : [right[0], right[1] + torso];
  const colors = Array(COLOR_BINS).fill(0);
  let count = 0;
  for (const depth of [0.27, 0.37, 0.47, 0.57, 0.67]) {
    const edgeA = blend(left.slice(0, 2), lowerLeft.slice(0, 2), depth);
    const edgeB = blend(right.slice(0, 2), lowerRight.slice(0, 2), depth);
    for (const across of [0.21, 0.31, 0.41, 0.51, 0.61, 0.71, 0.79]) {
      const [x, y] = blend(edgeA, edgeB, across);
      if (x < 0 || x >= 1 || y < 0 || y >= 1) continue;
      const offset = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
      sampleColor(colors, data[offset], data[offset + 1], data[offset + 2]);
      count++;
    }
  }
  return count >= 15 ? colors.map(value => value / count) : null;
}

export function pickTrackedPerson(found, x, y, aspect = 1) {
  let best = null;
  for (const subject of found) {
    if (subject.trackId == null) continue;
    const points = subject.points.filter(visible);
    const xs = points.map(([px]) => px), ys = points.map(([, py]) => py);
    const left = Math.min(...xs), right = Math.max(...xs);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    const edgeX = Math.max(left - x, 0, x - right) * aspect;
    const edgeY = Math.max(top - y, 0, y - bottom);
    const edge = Math.hypot(edgeX, edgeY);
    if (edge > 0.055) continue;
    const distanceToBody = Math.min(...points.map(([px, py]) => Math.hypot((px - x) * aspect, py - y)));
    const score = distanceToBody + edge * 2;
    if (!best || score < best.score) best = { score, subject };
  }
  return best?.subject || null;
}
