/**
 * MediaPipe PoseLandmarker 封装（浏览器本地推理，画面不上传）。
 * 优先使用本地 assets/vendor + assets/wasm + assets/models；缺失时自动回退 CDN。
 * 替换引擎（例如换 TensorFlow.js MoveNet）只需改这个文件。
 */
const VERSION = '1.2.3';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;

// 所有本地资源都以「仓库根」为基准解析（页面在子目录时也不会错）
const BASE = new URL('../../', import.meta.url);
const url = (p) => new URL(p, BASE).href;
const LOCAL_BUNDLE = url('assets/vendor/tasks-vision/vision_bundle.mjs');
const LOCAL_WASM = url('assets/wasm');
const LOCAL_MODEL = url('assets/models/pose_landmarker_lite.task');
const CDN_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

function bboxOf(landmarks) {
  let minX = 1, minY = 1, maxX = 0, maxY = 0, n = 0;
  for (const p of landmarks) {
    if ((p.visibility ?? 1) < 0.3) continue;
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    n++;
  }
  if (!n) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: Math.max(maxX - minX, 0.001), h: Math.max(maxY - minY, 0.001) };
}

async function exists(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

export class PoseEngine {
  constructor({ numPoses = 1, onStatus = () => {} } = {}) {
    this.numPoses = numPoses;
    this.onStatus = onStatus;
    this.landmarker = null;
    this.mode = 'VIDEO';
    this.delegate = null;
    this.source = null;   // 'local' | 'cdn'
  }

  async init() {
    this.onStatus('加载识别运行库…', 0.1);
    let lib;
    try {
      lib = await import(LOCAL_BUNDLE);
      this.source = 'local';
    } catch {
      lib = await import(`${CDN}/vision_bundle.mjs`);
      this.source = 'cdn';
    }

    this.onStatus('准备 WASM 运行时…', 0.35);
    const wasm = await exists(url('assets/wasm/vision_wasm_internal.js')) ? LOCAL_WASM : `${CDN}/wasm`;

    this.onStatus('加载姿态模型（约 5.5MB，只需一次）…', 0.6);
    const model = await exists(LOCAL_MODEL) ? LOCAL_MODEL : CDN_MODEL;

    const build = async (delegate) => {
      const fileset = await lib.FilesetResolver.forVisionTasks(wasm);
      return lib.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: this.mode,
        numPoses: this.numPoses,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
    };

    try {
      this.landmarker = await build('GPU');
      this.delegate = 'GPU';
    } catch (e1) {
      this.onStatus('GPU 不可用，切换到 CPU…', 0.8);
      this.landmarker = await build('CPU');
      this.delegate = 'CPU';
    }

    this.onStatus('就绪', 1);
    return this;
  }

  async setMode(mode) {
    if (!this.landmarker || this.mode === mode) return;
    await this.landmarker.setOptions({ runningMode: mode });
    this.mode = mode;
  }

  async setNumPoses(numPoses) {
    if (numPoses === this.numPoses) return;
    if (this.landmarker) await this.landmarker.setOptions({ numPoses });
    this.numPoses = numPoses;
  }

  /**
   * @param {HTMLVideoElement|HTMLImageElement|HTMLCanvasElement} source
   * @param {number} timestampMs VIDEO 模式必须严格递增
   * @returns {Array<{landmarks:number[][], world:number[][], bbox:{x,y,w,h}}>}
   */
  detect(source, timestampMs = 0) {
    if (!this.landmarker) return [];
    const res = this.mode === 'IMAGE'
      ? this.landmarker.detect(source)
      : this.landmarker.detectForVideo(source, timestampMs);

    const out = [];
    (res.landmarks || []).forEach((lm, i) => {
      out.push({
        landmarks: lm.map(p => [p.x, p.y, p.z ?? 0, p.visibility ?? 1]),
        world: (res.worldLandmarks?.[i] || []).map(p => [p.x, p.y, p.z ?? 0]),
        bbox: bboxOf(lm)
      });
    });
    return out;
  }

  dispose() {
    try { this.landmarker?.close?.(); } catch { /* ignore */ }
    this.landmarker = null;
  }
}
