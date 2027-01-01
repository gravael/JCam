/// <reference lib="webworker" />
import { FaceTracker, type TrackedFace } from "../lib/faceTracker";

interface InitMsg {
  type: "init";
}

interface DetectMsg {
  type: "detect";
  bitmap: ImageBitmap;
  outW: number;
  outH: number;
  timestampMs: number;
}

interface ResetMsg {
  type: "reset";
}

type WorkerIn = InitMsg | DetectMsg | ResetMsg;

type WorkerOut =
  | { type: "ready"; ok: boolean; error: string | null }
  | { type: "result"; faces: TrackedFace[] };

const tracker = new FaceTracker();
let canvas: OffscreenCanvas | null = null;

self.onmessage = async (event: MessageEvent<WorkerIn>) => {
  const msg = event.data;

  if (msg.type === "init") {
    const ok = await tracker.ensureReady();
    const reply: WorkerOut = { type: "ready", ok, error: tracker.error() };
    self.postMessage(reply);
    return;
  }

  if (msg.type === "reset") {
    tracker.resetSmoothing();
    return;
  }

  if (msg.type === "detect") {
    const { bitmap, outW, outH, timestampMs } = msg;
    try {
      const w = bitmap.width;
      const h = bitmap.height;
      if (!canvas || canvas.width !== w || canvas.height !== h) {
        canvas = new OffscreenCanvas(w, h);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        bitmap.close();
        self.postMessage({ type: "result", faces: [] } satisfies WorkerOut);
        return;
      }
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();

      // OffscreenCanvas is accepted by MediaPipe VisionTaskRunner in Web Workers.
      const faces = tracker.detect(
        canvas as unknown as HTMLCanvasElement,
        outW,
        outH,
        timestampMs,
      );
      self.postMessage({ type: "result", faces } satisfies WorkerOut);
    } catch {
      bitmap.close();
      self.postMessage({ type: "result", faces: [] } satisfies WorkerOut);
    }
  }
};
