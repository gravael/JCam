import { useEffect, useRef, useState } from "react";
import {
  type AspectRatioLabel,
  type ColorParams,
  type GuideOverlay,
  type OverlayState,
} from "../lib/types";
import { WebGLCameraRenderer } from "../lib/webgl";
import { CleanFrameIcon } from "./Icons";

export interface ToastMessage {
  id: number;
  text: string;
  isError: boolean;
}

interface ViewfinderProps {
  streamUrl: string | null;
  baseUrl: string;
  aspectRatio: AspectRatioLabel;
  colorParams: ColorParams;
  overlayState: OverlayState;
  mirror: boolean;
  guide: GuideOverlay;
  cleanHud: boolean;
  isRecording: boolean;
  flashSeq: number;
  emptyMessage: string;
  toast: ToastMessage | null;
  onFrameMetrics: (dims: [number, number], fps: number) => void;
  onRescan: () => void;
  onExitCleanHud: () => void;
}

export function Viewfinder({
  streamUrl,
  baseUrl,
  aspectRatio,
  colorParams,
  overlayState,
  mirror,
  guide,
  cleanHud,
  isRecording,
  flashSeq,
  emptyMessage,
  toast,
  onFrameMetrics,
  onRescan,
  onExitCleanHud,
}: ViewfinderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const rendererRef = useRef<WebGLCameraRenderer | null>(null);

  const [hasSignal, setHasSignal] = useState(false);
  const [boxSize, setBoxSize] = useState<[number, number]>([0, 0]);
  const [canvasAspect, setCanvasAspect] = useState(16 / 9);
  const [flashing, setFlashing] = useState(false);

  const paramsRef = useRef({
    ratio: aspectRatio,
    color: colorParams,
    overlay: overlayState,
    mirror,
  });
  paramsRef.current = { ratio: aspectRatio, color: colorParams, overlay: overlayState, mirror };

  const metricsCbRef = useRef(onFrameMetrics);
  metricsCbRef.current = onFrameMetrics;

  useEffect(() => {
    if (flashSeq === 0) return;
    setFlashing(true);
    const t = window.setTimeout(() => setFlashing(false), 140);
    return () => window.clearTimeout(t);
  }, [flashSeq]);

  // Track available viewfinder space so the canvas fits exact aspect ratio without clipping.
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

  // Init WebGL2 renderer once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new WebGLCameraRenderer(canvas);
    rendererRef.current = renderer;
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Sync custom PNG overlay texture into WebGL2 whenever the PNG source changes.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (overlayState.kind !== "png" || !overlayState.value) {
      renderer.clearOverlayTexture();
      return;
    }
    let cancelled = false;
    const ovlImg = new Image();
    ovlImg.crossOrigin = "anonymous";
    ovlImg.onload = () => {
      if (!cancelled) rendererRef.current?.setOverlayImage(ovlImg);
    };
    ovlImg.src = `${baseUrl}/overlay/${encodeURIComponent(overlayState.value)}`;
    return () => {
      cancelled = true;
    };
  }, [baseUrl, overlayState.kind, overlayState.value]);

  // Reset signal state when stream URL switches.
  useEffect(() => {
    setHasSignal(false);
  }, [streamUrl]);

  // Render loop: paints MJPEG stream frames through WebGL2 GPU shader at display cadence.
  useEffect(() => {
    if (!streamUrl) return;
    let rafId = 0;
    let seed = 0;
    let lastReport = performance.now();
    let frameCount = 0;
    let activeDims: [number, number] | null = null;

    const tick = (now: number) => {
      const img = imgRef.current;
      const renderer = rendererRef.current;
      if (img && renderer && img.complete && img.naturalWidth > 0) {
        seed = (seed + 1) & 0xffff;
        const dims = renderer.render(img, {
          ...paramsRef.current,
          seed,
        });
        if (dims) {
          if (!activeDims || activeDims[0] !== dims[0] || activeDims[1] !== dims[1]) {
            activeDims = dims;
            setCanvasAspect(dims[0] / Math.max(1, dims[1]));
            setHasSignal(true);
            metricsCbRef.current(dims, 30);
          }
          frameCount += 1;
        }
      }

      if (activeDims && now - lastReport >= 1000) {
        // Note: rAF measures rendered cadence (MJPEG decodes natively at camera 30fps).
        const fps = Math.min(30, (frameCount * 1000) / Math.max(1, now - lastReport));
        metricsCbRef.current(activeDims, fps);
        frameCount = 0;
        lastReport = now;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [streamUrl]);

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
      {/* Hidden MJPEG img fed straight from Rust loopback HTTP into WebGL2 texImage2D */}
      {streamUrl && (
        <img
          ref={imgRef}
          src={streamUrl}
          crossOrigin="anonymous"
          alt=""
          className="fixed w-px h-px opacity-0 pointer-events-none"
        />
      )}

      <div
        className={`relative overflow-hidden transition-[border-color] duration-150 ${
          hasSignal ? "opacity-100" : "opacity-0 pointer-events-none absolute"
        } ${isRecording ? "ring-2 ring-[#e53935]" : "ring-1 ring-[#1c1f26]"}`}
        style={{
          width: `${Math.max(1, Math.floor(fitW))}px`,
          height: `${Math.max(1, Math.floor(fitH))}px`,
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {guide !== "off" && <GuideOverlaySvg guide={guide} />}

        <div
          className={`pointer-events-none absolute inset-0 bg-white transition-opacity duration-150 ${
            flashing ? "opacity-80" : "opacity-0"
          }`}
        />
      </div>

      {!hasSignal && (
        <div className="relative w-[360px] h-[180px] flex flex-col items-center justify-center gap-3">
          <svg
            className="pointer-events-none absolute inset-0 w-full h-full text-[#242832]"
            viewBox="0 0 360 180"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M1 22V1h21M359 22V1h-21M1 158v21h21M359 158v21h-21" />
          </svg>
          <span className="font-telemetry text-[12px] tracking-wider text-[#848a96]">
            NO VIDEO SIGNAL
          </span>
          <p className="text-[12px] text-[#4e5460] text-center px-6">{emptyMessage}</p>
          <button
            type="button"
            onClick={onRescan}
            className="mt-1 px-3.5 py-1.5 rounded-md bg-[#181b21] hover:bg-[#22262f] border border-[#262b36] text-[12px] text-[#ebedf0] transition-colors cursor-pointer"
          >
            Scan Cameras
          </button>
        </div>
      )}

      {cleanHud && (
        <button
          type="button"
          title="Show HUD (H)"
          onClick={onExitCleanHud}
          className="absolute top-3 right-3 w-9 h-9 rounded-lg bg-[#0d0e11]/80 hover:bg-[#1b1e24] text-[#848a96] hover:text-[#ebedf0] flex items-center justify-center transition-colors cursor-pointer"
        >
          <CleanFrameIcon />
        </button>
      )}

      {toast && (
        <div
          key={toast.id}
          className={`pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-[#0d0e11]/90 border font-telemetry text-[11.5px] text-[#ebedf0] ${
            toast.isError ? "border-[#e53935]" : "border-[#2a2f3a]"
          }`}
        >
          {toast.text}
        </div>
      )}
    </main>
  );
}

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
