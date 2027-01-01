import { CornersInIcon, WebcamSlashIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { FaceTracker } from "../lib/faceTracker";
import {
  StickerCache,
  compileLensScript,
  createLensApi,
  type CompiledLensFn,
} from "../lib/lensEngine";
import {
  cropDimensions,
  type AspectRatioLabel,
  type ColorParams,
  type GuideOverlay,
  type OverlayState,
} from "../lib/types";
import { WebGLCameraRenderer } from "../lib/webgl";
import { Tip } from "./Tip";

export interface ToastMessage {
  id: number;
  text: string;
  isError: boolean;
}

export interface ViewfinderHandle {
  captureCompositePng: () => Promise<Uint8Array | null>;
}

interface ViewfinderProps {
  streamUrl: string | null;
  baseUrl: string;
  aspectRatio: AspectRatioLabel;
  colorParams: ColorParams;
  overlayState: OverlayState;
  lensScript: string;
  mirror: boolean;
  guide: GuideOverlay;
  cleanHud: boolean;
  isRecording: boolean;
  flashSeq: number;
  emptyMessage: string;
  toast: ToastMessage | null;
  onFrameMetrics: (dims: [number, number], fps: number) => void;
  onLensError: (error: string | null) => void;
  onRescan: () => void;
  onExitCleanHud: () => void;
}

export const Viewfinder = forwardRef<ViewfinderHandle, ViewfinderProps>(function Viewfinder(
  {
    streamUrl,
    baseUrl,
    aspectRatio,
    colorParams,
    overlayState,
    lensScript,
    mirror,
    guide,
    cleanHud,
    isRecording,
    flashSeq,
    emptyMessage,
    toast,
    onFrameMetrics,
    onLensError,
    onRescan,
    onExitCleanHud,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const arCanvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGLCameraRenderer | null>(null);
  const trackerRef = useRef<FaceTracker | null>(null);
  const detectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stickersRef = useRef<StickerCache>(new StickerCache());
  const compiledLensRef = useRef<CompiledLensFn | null>(null);
  const startTimeRef = useRef<number>(performance.now());
  const seedRef = useRef(0);
  const lastLensErrorRef = useRef<string | null>(null);

  const [hasSignal, setHasSignal] = useState(false);
  const [boxSize, setBoxSize] = useState<[number, number]>([0, 0]);
  const [canvasAspect, setCanvasAspect] = useState(16 / 9);
  const [flashing, setFlashing] = useState(false);
  const [trackerLoading, setTrackerLoading] = useState(false);

  const paramsRef = useRef({
    ratio: aspectRatio,
    color: colorParams,
    overlay: overlayState,
    mirror,
    baseUrl,
  });
  paramsRef.current = {
    ratio: aspectRatio,
    color: colorParams,
    overlay: overlayState,
    mirror,
    baseUrl,
  };

  const metricsCbRef = useRef(onFrameMetrics);
  metricsCbRef.current = onFrameMetrics;

  const lensErrorCbRef = useRef(onLensError);
  lensErrorCbRef.current = onLensError;

  const reportLensError = (err: string | null) => {
    if (lastLensErrorRef.current !== err) {
      lastLensErrorRef.current = err;
      lensErrorCbRef.current(err);
    }
  };

  // Expose composite WebGL2 + Face AR PNG snapshot for WYSIWYG photo capture.
  useImperativeHandle(ref, () => ({
    captureCompositePng: async () => {
      const glCanvas = canvasRef.current;
      if (!glCanvas || glCanvas.width === 0 || glCanvas.height === 0) return null;
      const out = document.createElement("canvas");
      out.width = glCanvas.width;
      out.height = glCanvas.height;
      const ctx = out.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(glCanvas, 0, 0);
      const arCanvas = arCanvasRef.current;
      if (arCanvas && arCanvas.width === out.width && arCanvas.height === out.height) {
        ctx.drawImage(arCanvas, 0, 0);
      }
      const blob = await new Promise<Blob | null>((resolve) =>
        out.toBlob(resolve, "image/png"),
      );
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    },
  }));

  useEffect(() => {
    if (flashSeq === 0) return;
    setFlashing(true);
    const t = window.setTimeout(() => setFlashing(false), 150);
    return () => window.clearTimeout(t);
  }, [flashSeq]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setBoxSize([rect.width, rect.height]);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new WebGLCameraRenderer(canvas);
    rendererRef.current = renderer;
    return () => {
      renderer.dispose();
      rendererRef.current = null;
      trackerRef.current?.dispose();
      trackerRef.current = null;
    };
  }, []);

  // Compile lens script only when it changes and lazy-load MediaPipe FaceTracker on demand.
  useEffect(() => {
    const { fn, error } = compileLensScript(lensScript);
    compiledLensRef.current = fn;
    reportLensError(error);

    if (!fn) {
      const arCanvas = arCanvasRef.current;
      const ctx = arCanvas?.getContext("2d");
      if (arCanvas && ctx) ctx.clearRect(0, 0, arCanvas.width, arCanvas.height);
      setTrackerLoading(false);
      return;
    }

    if (!trackerRef.current) {
      trackerRef.current = new FaceTracker();
    }
    const tracker = trackerRef.current;
    if (tracker.isReady()) return;

    let cancelled = false;
    setTrackerLoading(true);
    void tracker.ensureReady().then((ok) => {
      if (cancelled) return;
      setTrackerLoading(false);
      if (!ok) {
        reportLensError(tracker.error() ?? "Face tracker failed to load");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [lensScript]);

  // Reset smoothing when aspect ratio or mirror flips so anchors don't smear across jumps.
  useEffect(() => {
    trackerRef.current?.resetSmoothing();
  }, [aspectRatio, mirror]);

  // Re-render current GPU texture immediately when sliders, ratio, mirror, or overlay change.
  useEffect(() => {
    const dims = rendererRef.current?.rerender({
      ...paramsRef.current,
      seed: seedRef.current,
    });
    if (dims) {
      setCanvasAspect(dims[0] / Math.max(1, dims[1]));
    }
  }, [aspectRatio, colorParams, overlayState, mirror]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (overlayState.kind !== "png" || !overlayState.value) {
      renderer.clearOverlayTexture();
      renderer.rerender({ ...paramsRef.current, seed: seedRef.current });
      return;
    }
    let cancelled = false;
    const ovlImg = new Image();
    ovlImg.crossOrigin = "anonymous";
    ovlImg.onload = () => {
      if (!cancelled) {
        rendererRef.current?.setOverlayImage(ovlImg);
        rendererRef.current?.rerender({ ...paramsRef.current, seed: seedRef.current });
      }
    };
    ovlImg.src = `${baseUrl}/overlay/${encodeURIComponent(overlayState.value)}`;
    return () => {
      cancelled = true;
    };
  }, [baseUrl, overlayState.kind, overlayState.value]);

  // Pipelined binary `/frames` stream with latest-frame-wins drop queue -> WebGL2 -> Face AR pass.
  useEffect(() => {
    if (!streamUrl || !baseUrl) {
      setHasSignal(false);
      return;
    }

    setHasSignal(false);
    const controller = new AbortController();
    let cancelled = false;
    let frameCount = 0;
    let windowStart = performance.now();
    let lastDims: [number, number] | null = null;
    let pendingJpeg: Uint8Array<ArrayBuffer> | null = null;
    let decoding = false;

    const runFaceLensPass = (
      bitmap: ImageBitmap,
      outW: number,
      outH: number,
      now: number,
    ) => {
      const arCanvas = arCanvasRef.current;
      if (!arCanvas) return;

      if (arCanvas.width !== outW || arCanvas.height !== outH) {
        arCanvas.width = outW;
        arCanvas.height = outH;
      }

      const ctx = arCanvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, outW, outH);

      const fn = compiledLensRef.current;
      const tracker = trackerRef.current;
      if (!fn || !tracker || !tracker.isReady()) return;

      // Downscale cropped/mirrored frame onto a small 320px 2D canvas to avoid 1080p GPU->CPU readback.
      const maxDetectSide = 320;
      const scale = Math.min(1, maxDetectSide / Math.max(outW, outH));
      const detW = Math.max(64, Math.round(outW * scale));
      const detH = Math.max(64, Math.round(outH * scale));
      if (!detectCanvasRef.current) {
        detectCanvasRef.current = document.createElement("canvas");
      }
      const detCanvas = detectCanvasRef.current;
      if (detCanvas.width !== detW || detCanvas.height !== detH) {
        detCanvas.width = detW;
        detCanvas.height = detH;
      }
      const detCtx = detCanvas.getContext("2d");
      if (!detCtx) return;

      const [cropW, cropH] = cropDimensions(bitmap.width, bitmap.height, paramsRef.current.ratio);
      const sx = Math.floor((bitmap.width - cropW) * 0.5);
      const sy = Math.floor((bitmap.height - cropH) * 0.5);
      detCtx.save();
      if (paramsRef.current.mirror) {
        detCtx.translate(detW, 0);
        detCtx.scale(-1, 1);
      }
      detCtx.drawImage(bitmap, sx, sy, cropW, cropH, 0, 0, detW, detH);
      detCtx.restore();

      const faces = tracker.detect(detCanvas, outW, outH, now);
      if (faces.length === 0) return;

      const lensApi = createLensApi(ctx, paramsRef.current.baseUrl, stickersRef.current);
      const timeSec = (now - startTimeRef.current) * 0.001;
      try {
        for (const face of faces) {
          fn(lensApi, face, timeSec, ctx);
        }
        reportLensError(null);
      } catch (err) {
        reportLensError(err instanceof Error ? err.message : String(err));
      }
    };

    const drainDecode = async () => {
      if (decoding) return;
      decoding = true;
      try {
        while (!cancelled && pendingJpeg !== null) {
          const jpeg = pendingJpeg;
          pendingJpeg = null;
          const bitmap = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
          if (cancelled) {
            bitmap.close();
            return;
          }

          seedRef.current = (seedRef.current + 1) & 0xffff;
          const dims = rendererRef.current?.renderSource(bitmap, bitmap.width, bitmap.height, {
            ...paramsRef.current,
            seed: seedRef.current,
          });

          if (dims) {
            const now = performance.now();
            runFaceLensPass(bitmap, dims[0], dims[1], now);
            bitmap.close();

            frameCount += 1;
            const wasEmpty = lastDims === null;
            if (lastDims === null || lastDims[0] !== dims[0] || lastDims[1] !== dims[1]) {
              lastDims = dims;
              setCanvasAspect(dims[0] / Math.max(1, dims[1]));
              if (wasEmpty) {
                setHasSignal(true);
                metricsCbRef.current(dims, 30);
              }
            }

            if (now - windowStart >= 1000) {
              const fps = (frameCount * 1000) / Math.max(1, now - windowStart);
              metricsCbRef.current(dims, fps);
              frameCount = 0;
              windowStart = now;
            }
          } else {
            bitmap.close();
          }
        }
      } catch {
        // Ignore transient decode errors on reconnect.
      } finally {
        decoding = false;
      }
    };

    const enqueueFrame = (bytes: Uint8Array<ArrayBuffer>) => {
      pendingJpeg = bytes;
      void drainDecode();
    };

    const pumpBinaryStream = async () => {
      while (!cancelled) {
        try {
          const res = await fetch(`${baseUrl}/frames`, {
            signal: controller.signal,
            cache: "no-store",
          });
          if (!res.ok || !res.body) {
            await new Promise((r) => setTimeout(r, 200));
            continue;
          }

          const reader = res.body.getReader();
          let buf = new Uint8Array(new ArrayBuffer(256 * 1024));
          let filled = 0;

          while (!cancelled) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;

            if (filled + value.byteLength > buf.byteLength) {
              let nextCap = buf.byteLength;
              while (nextCap < filled + value.byteLength) nextCap *= 2;
              const grown = new Uint8Array(new ArrayBuffer(nextCap));
              grown.set(buf.subarray(0, filled));
              buf = grown;
            }
            buf.set(value, filled);
            filled += value.byteLength;

            let offset = 0;
            while (filled - offset >= 4) {
              const frameLen =
                ((buf[offset] << 24) |
                  (buf[offset + 1] << 16) |
                  (buf[offset + 2] << 8) |
                  buf[offset + 3]) >>>
                0;
              if (frameLen === 0 || frameLen > 16 * 1024 * 1024) {
                offset = filled;
                break;
              }
              if (filled - offset < 4 + frameLen) break;
              const copy = new Uint8Array(new ArrayBuffer(frameLen));
              copy.set(buf.subarray(offset + 4, offset + 4 + frameLen));
              offset += 4 + frameLen;
              enqueueFrame(copy);
            }

            if (offset > 0) {
              buf.copyWithin(0, offset, filled);
              filled -= offset;
            }
          }
        } catch {
          if (cancelled) return;
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    };

    void pumpBinaryStream();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [baseUrl, streamUrl]);

  const pad = cleanHud ? 0 : 10;
  const availW = Math.max(0, boxSize[0] - pad * 2);
  const availH = Math.max(0, boxSize[1] - pad * 2);
  let fitW = availW;
  let fitH = availW / canvasAspect;
  if (fitH > availH) {
    fitH = availH;
    fitW = availH * canvasAspect;
  }

  return (
    <main
      ref={containerRef}
      className="relative flex-1 min-w-0 min-h-0 bg-[#07080a] flex items-center justify-center overflow-hidden"
    >
      <div
        className={
          hasSignal
            ? `relative overflow-hidden transition-[box-shadow] duration-150 ${
                isRecording ? "ring-2 ring-[#e53935]" : "ring-1 ring-[#1d212a]"
              }`
            : "hidden"
        }
        style={{
          width: `${Math.max(1, Math.floor(fitW))}px`,
          height: `${Math.max(1, Math.floor(fitH))}px`,
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        <canvas
          ref={arCanvasRef}
          className="pointer-events-none absolute inset-0 w-full h-full block"
        />

        {guide !== "off" && <GuideOverlaySvg guide={guide} />}

        <AnimatePresence>
          {flashing && (
            <motion.div
              initial={{ opacity: 0.85 }}
              animate={{ opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
              className="pointer-events-none absolute inset-0 bg-white"
            />
          )}
        </AnimatePresence>
      </div>

      {!hasSignal && (
        <div className="w-[300px] h-[160px] flex flex-col items-center justify-center gap-3 rounded-xl border border-[#1d212a] bg-[#0c0e12]/70">
          <WebcamSlashIcon size={22} className="text-[#4f5563]" />
          <p className="text-[12px] text-[#7d8494] text-center px-5">{emptyMessage}</p>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onRescan}
            className="px-3.5 py-1.5 rounded-lg bg-[#171b22] hover:bg-[#212630] border border-[#272c38] text-[12px] font-medium text-[#eceef2] transition-colors cursor-pointer"
          >
            Rescan
          </motion.button>
        </div>
      )}

      <AnimatePresence>
        {trackerLoading && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md bg-[#111318]/90 border border-[#252a36] font-telemetry text-[11px] text-[#f5a623]"
          >
            Loading face tracker...
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {cleanHud && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.16 }}
            className="absolute top-3 right-3"
          >
            <Tip label="Show HUD" shortcut="H" side="left">
              <button
                type="button"
                onClick={onExitCleanHud}
                className="w-9 h-9 rounded-lg bg-[#0f1115]/85 hover:bg-[#191d25] border border-[#222732] text-[#8a909e] hover:text-[#eceef2] flex items-center justify-center transition-colors cursor-pointer"
              >
                <CornersInIcon size={17} />
              </button>
            </Tip>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            className={`pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-lg bg-[#111318]/92 border font-telemetry text-[11.5px] text-[#eceef2] shadow-[0_10px_28px_rgba(0,0,0,0.45)] ${
              toast.isError ? "border-[#e53935]" : "border-[#2a303d]"
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
});

function GuideOverlaySvg({ guide }: { guide: GuideOverlay }) {
  return (
    <svg
      className="pointer-events-none absolute inset-0 w-full h-full"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      {guide === "thirds" && (
        <g stroke="rgba(255,255,255,0.42)" strokeWidth="0.3" vectorEffect="non-scaling-stroke">
          <line x1="33.333" y1="0" x2="33.333" y2="100" />
          <line x1="66.666" y1="0" x2="66.666" y2="100" />
          <line x1="0" y1="33.333" x2="100" y2="33.333" />
          <line x1="0" y1="66.666" x2="100" y2="66.666" />
        </g>
      )}
      {guide === "cross" && (
        <g stroke="rgba(255,255,255,0.55)" strokeWidth="1" vectorEffect="non-scaling-stroke" fill="none">
          <line x1="47" y1="50" x2="53" y2="50" />
          <line x1="50" y1="45" x2="50" y2="55" />
          <path d="M5 12V5h7M95 12V5h-7M5 88v7h7M95 88v7h-7" />
        </g>
      )}
      {guide === "safe" && (
        <g fill="none" vectorEffect="non-scaling-stroke">
          <rect x="5" y="5" width="90" height="90" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
          <rect x="10" y="10" width="80" height="80" stroke="rgba(245,166,35,0.55)" strokeWidth="1" />
        </g>
      )}
    </svg>
  );
}
