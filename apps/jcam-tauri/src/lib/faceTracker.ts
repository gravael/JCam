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
 * Lazy-loaded MediaPipe FaceLandmarker wrapper (478 landmarks + 52 ARKit blendshapes).
 * Zero CPU/GPU cost until first `ensureReady()` call when a Face AR lens is activated.
 */
export class FaceTracker {
  private landmarker: FaceLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private lastTimestamp = -1;
  private initError: string | null = null;

  isReady(): boolean {
    return this.landmarker !== null;
  }

  error(): string | null {
    return this.initError;
  }

  async ensureReady(): Promise<boolean> {
    if (this.landmarker) return true;
    if (this.initPromise) {
      await this.initPromise;
      return this.landmarker !== null;
    }

    this.initPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
        try {
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/mediapipe/face_landmarker.task",
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numFaces: 2,
            outputFaceBlendshapes: true,
          });
        } catch {
          // Clean CPU fallback if GPU WebGL delegate is unavailable on a driver.
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/mediapipe/face_landmarker.task",
              delegate: "CPU",
            },
            runningMode: "VIDEO",
            numFaces: 2,
            outputFaceBlendshapes: true,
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

  detect(canvas: HTMLCanvasElement, timestampMs: number): TrackedFace[] {
    if (!this.landmarker || canvas.width === 0 || canvas.height === 0) return [];
    const ts = Math.max(Math.floor(timestampMs), this.lastTimestamp + 1);
    this.lastTimestamp = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(canvas, ts);
    } catch {
      return [];
    }

    const w = canvas.width;
    const h = canvas.height;
    const faces: TrackedFace[] = [];

    for (let i = 0; i < result.faceLandmarks.length; i++) {
      const lm = result.faceLandmarks[i];
      if (!lm || lm.length < 468) continue;

      const pt = (idx: number): Point2D => ({
        x: lm[idx].x * w,
        y: lm[idx].y * h,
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
      const noseTip = pt(1);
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

      faces.push({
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
      });
    }

    return faces;
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.initPromise = null;
  }
}
