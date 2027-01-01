import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

export interface Point2D {
  x: number;
  y: number;
}

export interface FaceBlendshapes {
  jawOpen: number;
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  mouthSmile: number;
  browUp: number;
  raw: Record<string, number>;
}

/** Ergonomic face anchor coordinates in rendered canvas pixel space. */
export interface TrackedFace {
  forehead: Point2D;
  leftTemple: Point2D;
  rightTemple: Point2D;
  leftEye: Point2D;
  rightEye: Point2D;
  leftCheek: Point2D;
  rightCheek: Point2D;
  noseBridge: Point2D;
  noseTip: Point2D;
  mouthTop: Point2D;
  mouthBottom: Point2D;
  mouthCenter: Point2D;
  mouthLeft: Point2D;
  mouthRight: Point2D;
  chin: Point2D;
  center: Point2D;
  width: number;
  height: number;
  roll: number;
  blend: FaceBlendshapes;
}

/**
 * One-Euro adaptive low-pass filter (Casiez et al., CHI 2012).
 * Rock-steady when the face is still (zero jitter) and responsive during fast head turns (zero lag).
 */
class OneEuro {
  private prevX: number | null = null;
  private prevDx = 0;
  private prevT = 0;
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  constructor(minCutoff = 1.4, beta = 0.012, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(x: number, tSec: number): number {
    if (this.prevX === null) {
      this.prevX = x;
      this.prevT = tSec;
      this.prevDx = 0;
      return x;
    }

    const dt = Math.max(1 / 240, Math.min(0.25, tSec - this.prevT));
    this.prevT = tSec;

    const dx = (x - this.prevX) / dt;
    const aD = this.alpha(this.dCutoff, dt);
    const edX = aD * dx + (1 - aD) * this.prevDx;
    this.prevDx = edX;

    const cutoff = this.minCutoff + this.beta * Math.abs(edX);
    const a = this.alpha(cutoff, dt);
    const out = a * x + (1 - a) * this.prevX;
    this.prevX = out;
    return out;
  }
}

class PointFilter {
  private fx: OneEuro;
  private fy: OneEuro;
  constructor(minCutoff = 1.3, beta = 0.012) {
    this.fx = new OneEuro(minCutoff, beta);
    this.fy = new OneEuro(minCutoff, beta);
  }
  filter(pt: Point2D, tSec: number): Point2D {
    return { x: this.fx.filter(pt.x, tSec), y: this.fy.filter(pt.y, tSec) };
  }
}

class FaceSmoother {
  forehead = new PointFilter();
  leftTemple = new PointFilter();
  rightTemple = new PointFilter();
  leftEye = new PointFilter();
  rightEye = new PointFilter();
  leftCheek = new PointFilter();
  rightCheek = new PointFilter();
  noseBridge = new PointFilter();
  noseTip = new PointFilter();
  mouthTop = new PointFilter(2.0, 0.02);
  mouthBottom = new PointFilter(2.0, 0.02);
  mouthLeft = new PointFilter(1.8, 0.015);
  mouthRight = new PointFilter(1.8, 0.015);
  chin = new PointFilter();
  width = new OneEuro(1.2, 0.01);
  height = new OneEuro(1.2, 0.01);
  rollCos = new OneEuro(1.6, 0.015);
  rollSin = new OneEuro(1.6, 0.015);
  jawOpen = new OneEuro(3.2, 0.04);
  smile = new OneEuro(2.4, 0.03);

  smooth(raw: TrackedFace, tSec: number): TrackedFace {
    const forehead = this.forehead.filter(raw.forehead, tSec);
    const leftTemple = this.leftTemple.filter(raw.leftTemple, tSec);
    const rightTemple = this.rightTemple.filter(raw.rightTemple, tSec);
    const leftEye = this.leftEye.filter(raw.leftEye, tSec);
    const rightEye = this.rightEye.filter(raw.rightEye, tSec);
    const leftCheek = this.leftCheek.filter(raw.leftCheek, tSec);
    const rightCheek = this.rightCheek.filter(raw.rightCheek, tSec);
    const noseBridge = this.noseBridge.filter(raw.noseBridge, tSec);
    const noseTip = this.noseTip.filter(raw.noseTip, tSec);
    const mouthTop = this.mouthTop.filter(raw.mouthTop, tSec);
    const mouthBottom = this.mouthBottom.filter(raw.mouthBottom, tSec);
    const mouthLeft = this.mouthLeft.filter(raw.mouthLeft, tSec);
    const mouthRight = this.mouthRight.filter(raw.mouthRight, tSec);
    const chin = this.chin.filter(raw.chin, tSec);
    const mouthCenter = {
      x: (mouthTop.x + mouthBottom.x) * 0.5,
      y: (mouthTop.y + mouthBottom.y) * 0.5,
    };

    const cos = this.rollCos.filter(Math.cos(raw.roll), tSec);
    const sin = this.rollSin.filter(Math.sin(raw.roll), tSec);

    return {
      forehead,
      leftTemple,
      rightTemple,
      leftEye,
      rightEye,
      leftCheek,
      rightCheek,
      noseBridge,
      noseTip,
      mouthTop,
      mouthBottom,
      mouthCenter,
      mouthLeft,
      mouthRight,
      chin,
      center: noseTip,
      width: this.width.filter(raw.width, tSec),
      height: this.height.filter(raw.height, tSec),
      roll: Math.atan2(sin, cos),
      blend: {
        ...raw.blend,
        jawOpen: this.jawOpen.filter(raw.blend.jawOpen, tSec),
        mouthSmile: this.smile.filter(raw.blend.mouthSmile, tSec),
      },
    };
  }
}

/**
 * Lazy-loaded MediaPipe FaceLandmarker with downscaled inference input + One-Euro smoothing.
 * Zero CPU/GPU cost until `ensureReady()` is called when a Face AR lens is activated.
 */
export class FaceTracker {
  private landmarker: FaceLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private lastTimestamp = -1;
  private initError: string | null = null;
  private smoothers: FaceSmoother[] = [];

  isReady(): boolean {
    return this.landmarker !== null;
  }

  error(): string | null {
    return this.initError;
  }

  resetSmoothing(): void {
    this.smoothers = [];
  }

  async ensureReady(): Promise<boolean> {
    if (this.landmarker) return true;
    if (this.initPromise) {
      await this.initPromise;
      return this.landmarker !== null;
    }

    this.initPromise = (async () => {
      try {
        const base = globalThis.location?.href ?? "http://localhost/";
        const wasmRoot = new URL("/mediapipe/wasm", base).href;
        const modelPath = new URL("/mediapipe/face_landmarker.task", base).href;
        const vision = await FilesetResolver.forVisionTasks(wasmRoot);
        const opts = {
          runningMode: "VIDEO" as const,
          numFaces: 1,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputFaceBlendshapes: true,
        };
        try {
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: modelPath,
              delegate: "GPU",
            },
            ...opts,
          });
        } catch {
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: modelPath,
              delegate: "CPU",
            },
            ...opts,
          });
        }
        this.initError = null;
      } catch (err) {
        this.initError = err instanceof Error ? err.message : String(err);
      }
    })();

    await this.initPromise;
    return this.landmarker !== null;
  }

  /**
   * Runs detection on a small 2D canvas (e.g. 320px wide, avoiding 1080p GPU readback),
   * then maps smoothed landmarks into full `(outW, outH)` AR canvas coordinates.
   */
  detect(
    detectCanvas: HTMLCanvasElement,
    outW: number,
    outH: number,
    timestampMs: number,
  ): TrackedFace[] {
    if (!this.landmarker || detectCanvas.width === 0 || detectCanvas.height === 0) return [];
    const ts = Math.max(Math.floor(timestampMs), this.lastTimestamp + 1);
    this.lastTimestamp = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(detectCanvas, ts);
    } catch {
      return [];
    }

    if (result.faceLandmarks.length === 0) {
      this.smoothers = [];
      return [];
    }

    const tSec = ts * 0.001;
    const faces: TrackedFace[] = [];

    for (let i = 0; i < result.faceLandmarks.length; i++) {
      const lm = result.faceLandmarks[i];
      if (!lm || lm.length < 468) continue;

      const pt = (idx: number): Point2D => ({
        x: lm[idx].x * outW,
        y: lm[idx].y * outH,
      });
      const mid = (a: Point2D, b: Point2D): Point2D => ({
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
      });

      const forehead = pt(10);
      const leftTemple = pt(234);
      const rightTemple = pt(454);
      const leftEye = mid(pt(33), pt(133));
      const rightEye = mid(pt(362), pt(263));
      const leftCheek = pt(50);
      const rightCheek = pt(280);
      const noseBridge = pt(168);
      // Landmark 4 is the exact nose tip apex (more centered than landmark 1).
      const noseTip = pt(4);
      const mouthTop = pt(13);
      const mouthBottom = pt(14);
      const mouthCenter = mid(mouthTop, mouthBottom);
      const mouthLeft = pt(61);
      const mouthRight = pt(291);
      const chin = pt(152);

      const width = Math.hypot(rightTemple.x - leftTemple.x, rightTemple.y - leftTemple.y);
      const height = Math.hypot(chin.x - forehead.x, chin.y - forehead.y);
      const roll = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);

      const raw: Record<string, number> = {};
      const bsList = result.faceBlendshapes?.[i]?.categories ?? [];
      for (const cat of bsList) {
        raw[cat.categoryName] = cat.score;
      }

      const blend: FaceBlendshapes = {
        jawOpen: raw.jawOpen ?? 0,
        eyeBlinkLeft: raw.eyeBlinkLeft ?? 0,
        eyeBlinkRight: raw.eyeBlinkRight ?? 0,
        mouthSmile: ((raw.mouthSmileLeft ?? 0) + (raw.mouthSmileRight ?? 0)) * 0.5,
        browUp: raw.browInnerUp ?? 0,
        raw,
      };

      const rawFace: TrackedFace = {
        forehead,
        leftTemple,
        rightTemple,
        leftEye,
        rightEye,
        leftCheek,
        rightCheek,
        noseBridge,
        noseTip,
        mouthTop,
        mouthBottom,
        mouthCenter,
        mouthLeft,
        mouthRight,
        chin,
        center: noseTip,
        width,
        height,
        roll,
        blend,
      };

      if (!this.smoothers[i]) {
        this.smoothers[i] = new FaceSmoother();
      }
      faces.push(this.smoothers[i].smooth(rawFace, tSec));
    }

    return faces;
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.initPromise = null;
    this.smoothers = [];
  }
}
