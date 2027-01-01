import { FaceTracker, type TrackedFace } from "./faceTracker";

/**
 * Non-blocking face tracker running MediaPipe on a dedicated Web Worker CPU core.
 * Main thread video rendering never stalls waiting for ML inference; automatically
 * falls back to main-thread FaceTracker if OffscreenCanvas/Worker init fails.
 */
export class AsyncFaceTracker {
  private worker: Worker | null = null;
  private fallback: FaceTracker | null = null;
  private ready = false;
  private busy = false;
  private latestFaces: TrackedFace[] = [];
  private initError: string | null = null;
  private initPromise: Promise<boolean> | null = null;
  private stageOffscreen: OffscreenCanvas | null = null;
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private fallbackTick = 0;

  isReady(): boolean {
    return this.ready;
  }

  error(): string | null {
    return this.initError;
  }

  faces(): TrackedFace[] {
    return this.latestFaces;
  }

  resetSmoothing(): void {
    this.latestFaces = [];
    this.worker?.postMessage({ type: "reset" });
    this.fallback?.resetSmoothing();
  }

  async ensureReady(): Promise<boolean> {
    if (this.ready) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
        const workerOk = await this.tryInitWorker();
        if (workerOk) {
          this.ready = true;
          this.initError = null;
          return true;
        }
      }

      // Fallback to main-thread tracker (still downscaled to 256px).
      const fb = new FaceTracker();
      const ok = await fb.ensureReady();
      if (ok) {
        this.fallback = fb;
        this.ready = true;
        this.initError = null;
        return true;
      }
      this.initError = fb.error() ?? "Face tracker failed to initialize";
      return false;
    })();

    return this.initPromise;
  }

  private tryInitWorker(): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const worker = new Worker(new URL("../workers/faceWorker.ts", import.meta.url), {
          type: "module",
        });

        const timeout = window.setTimeout(() => {
          worker.terminate();
          resolve(false);
        }, 8000);

        worker.onerror = () => {
          window.clearTimeout(timeout);
          worker.terminate();
          resolve(false);
        };

        worker.onmessage = (e: MessageEvent<{ type: string; ok?: boolean; faces?: TrackedFace[] }>) => {
          const msg = e.data;
          if (msg.type === "ready") {
            window.clearTimeout(timeout);
            if (msg.ok) {
              this.worker = worker;
              worker.onerror = () => {
                this.busy = false;
              };
              resolve(true);
            } else {
              worker.terminate();
              resolve(false);
            }
          } else if (msg.type === "result") {
            this.busy = false;
            this.latestFaces = msg.faces ?? [];
          }
        };

        worker.postMessage({ type: "init" });
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Submits a tiny 256px cropped frame for detection ONLY if the worker is idle.
   * Never blocks video rendering; returns immediately while worker computes in parallel.
   */
  submitFrame(
    bitmap: ImageBitmap,
    sx: number,
    sy: number,
    cropW: number,
    cropH: number,
    outW: number,
    outH: number,
    mirror: boolean,
    timestampMs: number,
  ): void {
    if (!this.ready || this.busy) return;

    const maxSide = 256;
    const scale = Math.min(1, maxSide / Math.max(cropW, cropH));
    const detW = Math.max(64, Math.round(cropW * scale));
    const detH = Math.max(64, Math.round(cropH * scale));

    if (this.worker) {
      // Synchronously crop/scale/mirror onto a tiny OffscreenCanvas before caller closes `bitmap`.
      if (
        !this.stageOffscreen ||
        this.stageOffscreen.width !== detW ||
        this.stageOffscreen.height !== detH
      ) {
        this.stageOffscreen = new OffscreenCanvas(detW, detH);
      }
      const ctx = this.stageOffscreen.getContext("2d");
      if (!ctx) return;
      ctx.save();
      if (mirror) {
        ctx.translate(detW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(bitmap, sx, sy, cropW, cropH, 0, 0, detW, detH);
      ctx.restore();
      const smallBmp = this.stageOffscreen.transferToImageBitmap();
      this.busy = true;
      this.worker.postMessage(
        { type: "detect", bitmap: smallBmp, outW, outH, timestampMs },
        [smallBmp],
      );
      return;
    }

    if (this.fallback) {
      // Throttle fallback main-thread inference to ~15 Hz so 30 FPS video render stays steady.
      if ((this.fallbackTick++ & 1) === 1) return;
      if (!this.fallbackCanvas) {
        this.fallbackCanvas = document.createElement("canvas");
      }
      if (this.fallbackCanvas.width !== detW || this.fallbackCanvas.height !== detH) {
        this.fallbackCanvas.width = detW;
        this.fallbackCanvas.height = detH;
      }
      const ctx = this.fallbackCanvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      if (mirror) {
        ctx.translate(detW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(bitmap, sx, sy, cropW, cropH, 0, 0, detW, detH);
      ctx.restore();
      this.latestFaces = this.fallback.detect(this.fallbackCanvas, outW, outH, timestampMs);
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.fallback?.dispose();
    this.fallback = null;
    this.latestFaces = [];
    this.ready = false;
    this.busy = false;
  }
}
