export type CaptureMode = "photo" | "video";

export type GuideOverlay = "off" | "thirds" | "cross" | "safe";

export type AspectRatioLabel = "FULL" | "4:3" | "1:1" | "3:4" | "9:16" | "21:9" | "16:9";

export const ASPECT_RATIOS: AspectRatioLabel[] = [
  "FULL",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
  "21:9",
  "16:9",
];

export const GUIDE_CYCLE: GuideOverlay[] = ["off", "thirds", "cross", "safe"];

export interface ColorParams {
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  fade: number;
  vignette: number;
  grain: number;
}

export const NEUTRAL_COLOR: ColorParams = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  fade: 0,
  vignette: 0,
  grain: 0,
};

export function isColorNeutral(c: ColorParams): boolean {
  return (
    Math.abs(c.exposure) < 1e-4 &&
    Math.abs(c.contrast) < 1e-4 &&
    Math.abs(c.saturation) < 1e-4 &&
    Math.abs(c.temperature) < 1e-4 &&
    Math.abs(c.tint) < 1e-4 &&
    Math.abs(c.fade) < 1e-4 &&
    Math.abs(c.vignette) < 1e-4 &&
    Math.abs(c.grain) < 1e-4
  );
}

export interface OverlayState {
  kind: "none" | "cinema" | "instant" | "png";
  value: string | null;
  fit: "stretch" | "sticker";
  opacity: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export const DEFAULT_OVERLAY: OverlayState = {
  kind: "none",
  value: null,
  fit: "stretch",
  opacity: 1,
  scale: 0.38,
  offsetX: 0,
  offsetY: 0,
};

export interface DeviceDto {
  idx: number;
  label: string;
  name: string;
}

export interface ColorPresetDto {
  name: string;
  params: ColorParams;
  fileName: string | null;
}

export interface OverlayAssetDto {
  name: string;
  fileName: string;
  isPresetJson: boolean;
}

export interface LensPresetDto {
  name: string;
  script: string;
  icon: string | null;
  fileName: string;
}

export interface PhotoDto {
  fileName: string;
  url: string;
}

export interface BootstrapDto {
  baseUrl: string;
  devices: DeviceDto[];
  selectedDevice: number | null;
  resolution: [number, number] | null;
  nominalFps: number;
  aspectRatio: AspectRatioLabel;
  colorPresets: ColorPresetDto[];
  overlayAssets: OverlayAssetDto[];
  lensPresets: LensPresetDto[];
  photos: PhotoDto[];
  isRecording: boolean;
}

export interface CameraOpenDto {
  selectedDevice: number;
  resolution: [number, number];
  nominalFps: number;
}

export interface RecordStopDto {
  fileName: string;
  frameCount: number;
}

export function cropDimensions(
  srcW: number,
  srcH: number,
  ratio: AspectRatioLabel,
): [number, number] {
  const fractions: Record<AspectRatioLabel, [number, number] | null> = {
    FULL: null,
    "16:9": [16, 9],
    "4:3": [4, 3],
    "1:1": [1, 1],
    "3:4": [3, 4],
    "9:16": [9, 16],
    "21:9": [21, 9],
  };
  const frac = fractions[ratio];
  if (!frac || srcW <= 0 || srcH <= 0) return [srcW, srcH];
  const [num, den] = frac;
  let rawW: number;
  let rawH: number;
  if (srcW * den > srcH * num) {
    rawW = Math.min(srcW, Math.floor((srcH * num) / den));
    rawH = srcH;
  } else {
    rawW = srcW;
    rawH = Math.min(srcH, Math.floor((srcW * den) / num));
  }
  const dstW = srcW >= 2 ? Math.max(2, rawW & ~1) : Math.max(1, rawW);
  const dstH = srcH >= 2 ? Math.max(2, rawH & ~1) : Math.max(1, rawH);
  return [dstW, dstH];
}

export function formatTimecode(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
