/**
 * 摄像头叠加层：视频帧 + 当前骨架（分部位着色）+ 参考骨架（虚线）+ 构图辅助线。
 * 全部用 Canvas 2D 手绘，无第三方依赖。
 */
import { POSE_CONNECTIONS, LM } from './features.js';

const COLORS = {
  good: '#34d399',
  warn: '#fbbf24',
  bad: '#f87171',
  ghost: 'rgba(255,255,255,0.42)',
  joint: 'rgba(255,255,255,0.88)',
  guide: 'rgba(255,255,255,0.10)'
};

/** 视频以 object-fit: cover 铺在容器里时，计算实际绘制矩形 */
export function coverRect(video, canvas, contain = false) {
  const vw = video.videoWidth || 16;
  const vh = video.videoHeight || 9;
  const cw = canvas.clientWidth || 1;
  const ch = canvas.clientHeight || 1;
  const scale = (contain ? Math.min : Math.max)(cw / vw, ch / vh);
  const dw = vw * scale, dh = vh * scale;
  return { x: (cw - dw) / 2, y: (ch - dh) / 2, w: dw, h: dh, scale };
}

/** 哪些骨骼属于哪个部位（用于按分部位得分着色） */
const PART_OF_EDGE = {
  '11-12': 'shoulder', '11-23': 'torso', '12-24': 'torso', '23-24': 'hips',
  '11-13': 'arms', '13-15': 'arms', '15-17': 'arms', '15-19': 'arms', '15-21': 'arms', '17-19': 'arms',
  '12-14': 'arms', '14-16': 'arms', '16-18': 'arms', '16-20': 'arms', '16-22': 'arms', '18-20': 'arms',
  '23-25': 'legs', '25-27': 'legs', '27-29': 'legs', '27-31': 'legs', '29-31': 'legs',
  '24-26': 'legs', '26-28': 'legs', '28-30': 'legs', '28-32': 'legs', '30-32': 'legs',
  '0-1': 'head', '1-2': 'head', '2-3': 'head', '3-7': 'head', '0-4': 'head',
  '4-5': 'head', '5-6': 'head', '6-8': 'head', '9-10': 'head'
};

const levelColor = (score) => (score == null ? COLORS.good : score >= 75 ? COLORS.good : score >= 50 ? COLORS.warn : COLORS.bad);
const SPARSE_FACE_CONNECTIONS = [[LM.NOSE, 2], [LM.NOSE, 5], [LM.NOSE, 9]];

export function createOverlay(canvas) {
  const ctx = canvas.getContext('2d');
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  function clear() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  /** 归一化坐标 → canvas 像素（支持镜像显示） */
  function makeMapper(video, mirrored, contain = false) {
    const r = coverRect(video, canvas, contain);
    return ([x, y]) => {
      const px = mirrored ? (1 - x) : x;
      return [(r.x + px * r.w) * dpr, (r.y + y * r.h) * dpr];
    };
  }

  function drawGuides(map) {
    ctx.save();
    ctx.strokeStyle = COLORS.guide;
    ctx.lineWidth = 1 * dpr;
    for (const f of [1 / 3, 2 / 3]) {
      const a = map([f, 0]), b = map([f, 1]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      const c = map([0, f]), d = map([1, f]);
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
    }
    ctx.restore();
  }

  function drawSkeleton(points, map, { partScores = null, alpha = 1, dashed = false, width = 3, backdrop = true, color } = {}) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const segs = [];
    const connections = color && points[1]?.[3] < 0.3 && points[4]?.[3] < 0.3
      ? [...POSE_CONNECTIONS, ...SPARSE_FACE_CONNECTIONS] : POSE_CONNECTIONS;
    for (const [a, b] of connections) {
      const pa = points[a], pb = points[b];
      if (!pa || !pb) continue;
      if ((pa[3] ?? 1) < 0.3 || (pb[3] ?? 1) < 0.3) continue;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      segs.push({
        A: map([pa[0], pa[1]]),
        B: map([pb[0], pb[1]]),
        part: PART_OF_EDGE[key] || null,
        thick: (key === '11-12' || key === '23-24' ? width * 1.6 : width) * dpr
      });
    }

    ctx.setLineDash(dashed ? [5 * dpr, 7 * dpr] : []);

    // 先画深色描边：在亮背景（白墙、天空）上也能看清
    if (backdrop) {
      ctx.strokeStyle = dashed ? 'rgba(0,0,0,0.32)' : 'rgba(0,0,0,0.45)';
      for (const s of segs) {
        ctx.lineWidth = s.thick + 3.4 * dpr;
        ctx.beginPath(); ctx.moveTo(s.A[0], s.A[1]); ctx.lineTo(s.B[0], s.B[1]); ctx.stroke();
      }
    }

    for (const s of segs) {
      const score = partScores && s.part ? partScores[s.part]?.score : null;
      ctx.strokeStyle = dashed ? color || COLORS.ghost : (score == null || score >= 75) && color || levelColor(score);
      ctx.lineWidth = s.thick;
      ctx.beginPath(); ctx.moveTo(s.A[0], s.A[1]); ctx.lineTo(s.B[0], s.B[1]); ctx.stroke();
    }

    if (!dashed) {
      ctx.setLineDash([]);
      // 只在大关节画小圆点，避免"白点串珠"的廉价感
      const keyJoints = [LM.NOSE, LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP, LM.L_KNEE, LM.R_KNEE];
      for (const i of keyJoints) {
        const p = points[i];
        if (!p || (p[3] ?? 1) < 0.3) continue;
        const [x, y] = map([p[0], p[1]]);
        ctx.beginPath();
        ctx.arc(x, y, (i === LM.NOSE ? 3.2 : 2.4) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10,12,14,0.82)';
        ctx.fill();
        ctx.lineWidth = 1.3 * dpr;
        ctx.strokeStyle = COLORS.joint;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * @param {Object} o
   * @param {HTMLVideoElement} o.video
   * @param {number[][]} o.points 当前骨架（画面归一化坐标）
   * @param {number[][]} [o.ghostPoints] 参考骨架（画面归一化坐标）
   * @param {Object} [o.partScores]
   * @param {boolean} [o.mirrored]
   * @param {boolean} [o.showGhost]
   * @param {boolean} [o.showGuides]
   */
  function draw({ video, points, ghostPoints = null, partScores = null, mirrored = true, showGhost = true, showGuides = true }) {
    resize();
    clear();
    if (!video) return;
    const map = makeMapper(video, mirrored);
    if (showGuides) drawGuides(map);
    if (ghostPoints && showGhost) drawSkeleton(ghostPoints, map, { dashed: true, width: 2.4, alpha: 0.9 });
    if (points) drawSkeleton(points, map, { partScores, width: 3 });
  }

  /** 照片分析模式：把图片画进 canvas，再叠骨架（图片是 contain 摆放） */
  function drawImage(image, points, { ghostPoints = null, partScores = null, showGhost = true } = {}) {
    resize();
    clear();
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const scale = Math.min(cw / image.width, ch / image.height);
    const dw = image.width * scale, dh = image.height * scale;
    const ox = (cw - dw) / 2, oy = (ch - dh) / 2;
    ctx.drawImage(image, ox * dpr, oy * dpr, dw * dpr, dh * dpr);
    const map = ([x, y]) => [(ox + x * dw) * dpr, (oy + y * dh) * dpr];
    if (ghostPoints && showGhost) drawSkeleton(ghostPoints, map, { dashed: true, width: 2.4, alpha: 0.9 });
    if (points) drawSkeleton(points, map, { partScores, width: 3 });
  }

  function drawGroup({ video, image, matches, showGhost }) {
    resize();
    clear();
    if (!video && !image) return;
    const source = video || { videoWidth: image.naturalWidth, videoHeight: image.naturalHeight };
    if (image) {
      const { x, y, w, h } = coverRect(source, canvas, true);
      ctx.drawImage(image, x * dpr, y * dpr, w * dpr, h * dpr);
    }
    // 角色分配已使用屏幕方向，这里无需再次镜像坐标。
    const map = makeMapper(source, false, true);
    if (showGhost) {
      for (const role of matches) drawSkeleton(role.target, map, { color: role.color, dashed: true, width: 2, alpha: 0.6 });
    }
    for (const role of matches) {
      if (!role.points) continue;
      drawSkeleton(role.points, map, { color: role.color, partScores: role.parts, width: 2.4 });
    }
    for (const role of matches) {
      if (!role.points && !showGhost) continue;
      const [x, y] = map(role.anchor || role.targetAnchor);
      const offset = 19 * dpr;
      ctx.beginPath();
      ctx.arc(x, Math.max(offset, y - offset), 10 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = role.points ? role.color : 'rgba(13,15,17,0.86)';
      ctx.fill();
      ctx.strokeStyle = role.color;
      ctx.lineWidth = 1.6 * dpr;
      ctx.stroke();
      if (role.locked) {
        ctx.beginPath();
        ctx.arc(x, Math.max(offset, y - offset), 13 * dpr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.font = `bold ${11 * dpr}px sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillStyle = role.points ? '#17110b' : role.color;
      ctx.fillText(String(role.index + 1), x, Math.max(offset, y - offset));
    }
  }

  return { draw, drawImage, drawGroup, clear, resize };
}
