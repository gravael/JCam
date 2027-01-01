import type { Point2D, TrackedFace } from "./faceTracker";

export interface BuiltinLens {
  id: string;
  name: string;
  icon: string;
  script: string;
  fileName: string | null;
}

export interface LensDrawOptions {
  width?: number;
  height?: number;
  offsetX?: number;
  offsetY?: number;
  rotate?: number;
  opacity?: number;
}

export interface LensTextOptions {
  size?: number;
  color?: string;
  offsetX?: number;
  offsetY?: number;
  rotate?: number;
  opacity?: number;
}

export type BuiltinPartName =
  | "dog_ears"
  | "dog_nose"
  | "dog_tongue"
  | "cat_ears"
  | "cat_whiskers"
  | "sunglasses"
  | "blush"
  | "halo";

export interface LensApi {
  /** Draws a built-in illustrated AR face part anchored to a landmark. */
  part: (name: BuiltinPartName, anchor: Point2D, opts?: LensDrawOptions) => void;
  /** Draws a custom transparent PNG from `overlays/<fileName>` anchored to a landmark. */
  sticker: (fileName: string, anchor: Point2D, opts?: LensDrawOptions) => void;
  /** Draws face-tracked text anchored to a landmark. */
  text: (content: string, anchor: Point2D, opts?: LensTextOptions) => void;
  /** Draws a soft filled circle at an anchor. */
  circle: (anchor: Point2D, radius: number, color: string, opacity?: number) => void;
}

export type CompiledLensFn = (
  lens: LensApi,
  face: TrackedFace,
  time: number,
  ctx: CanvasRenderingContext2D,
) => void;

export const BUILTIN_LENSES: BuiltinLens[] = [
  {
    id: "none",
    name: "None",
    icon: "prohibit",
    script: "",
    fileName: null,
  },
  {
    id: "puppy",
    name: "Puppy",
    icon: "dog",
    fileName: null,
    script: `// Classic Puppy Lens — ears crown the head, nose centers on apex, tongue emerges on jawOpen
lens.part("dog_ears", face.forehead, {
  width: face.width * 1.48,
  offsetY: -face.height * 0.24,
  rotate: face.roll,
});

lens.part("dog_nose", face.noseTip, {
  width: face.width * 0.36,
  offsetY: face.height * 0.012,
  rotate: face.roll,
});

if (face.blend.jawOpen > 0.20) {
  const openAmt = Math.min(1.0, (face.blend.jawOpen - 0.20) / 0.45);
  const mouthW = Math.hypot(
    face.mouthRight.x - face.mouthLeft.x,
    face.mouthRight.y - face.mouthLeft.y,
  );
  lens.part("dog_tongue", face.mouthCenter, {
    width: Math.max(mouthW * 0.78, face.width * 0.28),
    height: face.height * (0.16 + openAmt * 0.24),
    offsetY: -face.height * 0.015,
    rotate: face.roll + Math.sin(time * 9) * 0.045 * openAmt,
  });
}`,
  },
  {
    id: "cat",
    name: "Cat",
    icon: "cat",
    fileName: null,
    script: `// Pointed cat ears, whiskers, and rosy cheeks
lens.part("cat_ears", face.forehead, {
  width: face.width * 1.28,
  offsetY: -face.height * 0.14,
  rotate: face.roll,
});

lens.part("blush", face.leftCheek, { width: face.width * 0.28, opacity: 0.45 });
lens.part("blush", face.rightCheek, { width: face.width * 0.28, opacity: 0.45 });

lens.part("cat_whiskers", face.noseTip, {
  width: face.width * 1.15,
  offsetY: face.height * 0.02,
  rotate: face.roll,
});`,
  },
  {
    id: "shades",
    name: "Shades",
    icon: "sunglasses",
    fileName: null,
    script: `// Glossy cinema shades tracking eyes and head tilt
lens.part("sunglasses", face.noseBridge, {
  width: face.width * 0.96,
  offsetY: face.height * 0.02,
  rotate: face.roll,
});`,
  },
  {
    id: "halo",
    name: "Halo",
    icon: "sparkle",
    fileName: null,
    script: `// Floating golden halo + soft blush
const bob = Math.sin(time * 2.6) * face.height * 0.025;

lens.part("halo", face.forehead, {
  width: face.width * 0.86,
  offsetY: -face.height * 0.32 + bob,
  rotate: face.roll * 0.5,
});

lens.part("blush", face.leftCheek, { width: face.width * 0.3, opacity: 0.5 });
lens.part("blush", face.rightCheek, { width: face.width * 0.3, opacity: 0.5 });`,
  },
];

export function compileLensScript(
  script: string,
): { fn: CompiledLensFn | null; error: string | null } {
  const trimmed = script.trim();
  if (!trimmed) return { fn: null, error: null };
  try {
    // Runs strictly in the local user-controlled desktop app for user-authored lenses.
    const fn = new Function("lens", "face", "time", "ctx", `"use strict";\n${trimmed}`) as CompiledLensFn;
    return { fn, error: null };
  } catch (err) {
    return { fn: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Caches transparent PNG stickers loaded from the local Rust `/overlay/` endpoint. */
export class StickerCache {
  private map = new Map<string, HTMLImageElement | "loading" | "error">();

  get(baseUrl: string, fileName: string): HTMLImageElement | null {
    const key = `${baseUrl}/${fileName}`;
    const existing = this.map.get(key);
    if (existing instanceof HTMLImageElement) return existing;
    if (existing === "loading" || existing === "error") return null;

    this.map.set(key, "loading");
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => this.map.set(key, img);
    img.onerror = () => this.map.set(key, "error");
    img.src = `${baseUrl}/overlay/${encodeURIComponent(fileName)}`;
    return null;
  }
}

export function createLensApi(
  ctx: CanvasRenderingContext2D,
  baseUrl: string,
  stickers: StickerCache,
): LensApi {
  return {
    part(name, anchor, opts = {}) {
      if (!anchor) return;
      const w = opts.width ?? 120;
      const h = opts.height ?? w;
      const ox = opts.offsetX ?? 0;
      const oy = opts.offsetY ?? 0;
      const rot = opts.rotate ?? 0;
      const alpha = opts.opacity ?? 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(anchor.x + ox, anchor.y + oy);
      ctx.rotate(rot);
      drawBuiltinPart(ctx, name, w, h);
      ctx.restore();
    },

    sticker(fileName, anchor, opts = {}) {
      if (!anchor || !fileName) return;
      const img = stickers.get(baseUrl, fileName);
      if (!img || img.naturalWidth === 0) return;

      const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const w = opts.width ?? 140;
      const h = opts.height ?? w / aspect;
      const ox = opts.offsetX ?? 0;
      const oy = opts.offsetY ?? 0;
      const rot = opts.rotate ?? 0;
      const alpha = opts.opacity ?? 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(anchor.x + ox, anchor.y + oy);
      ctx.rotate(rot);
      ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    },

    text(content, anchor, opts = {}) {
      if (!anchor || !content) return;
      const size = opts.size ?? 24;
      const ox = opts.offsetX ?? 0;
      const oy = opts.offsetY ?? 0;
      const rot = opts.rotate ?? 0;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, opts.opacity ?? 1));
      ctx.translate(anchor.x + ox, anchor.y + oy);
      ctx.rotate(rot);
      ctx.font = `600 ${Math.round(size)}px "Schibsted Grotesk Variable", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = Math.max(2, size * 0.14);
      ctx.strokeStyle = "rgba(7, 8, 10, 0.78)";
      ctx.strokeText(content, 0, 0);
      ctx.fillStyle = opts.color ?? "#ffffff";
      ctx.fillText(content, 0, 0);
      ctx.restore();
    },

    circle(anchor, radius, color, opacity = 1) {
      if (!anchor) return;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, Math.max(1, radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  };
}

function drawBuiltinPart(
  ctx: CanvasRenderingContext2D,
  name: BuiltinPartName,
  w: number,
  h: number,
) {
  switch (name) {
    case "dog_ears": {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.translate(w * 0.37, 0);
        ctx.rotate(0.36);

        // Outer floppy caramel ear rising above crown and curving cleanly outside the temple
        const earGrad = ctx.createLinearGradient(0, -w * 0.14, w * 0.14, w * 0.22);
        earGrad.addColorStop(0, "#cf8c46");
        earGrad.addColorStop(0.6, "#9e5f25");
        earGrad.addColorStop(1, "#6b3b13");
        ctx.fillStyle = earGrad;
        ctx.beginPath();
        ctx.moveTo(-w * 0.09, 0);
        ctx.bezierCurveTo(-w * 0.02, -w * 0.18, w * 0.18, -w * 0.14, w * 0.18, w * 0.08);
        ctx.bezierCurveTo(w * 0.18, w * 0.24, w * 0.04, w * 0.27, -w * 0.03, w * 0.16);
        ctx.bezierCurveTo(-w * 0.07, w * 0.10, -w * 0.11, w * 0.05, -w * 0.09, 0);
        ctx.closePath();
        ctx.fill();

        // Dark plush inner ear
        ctx.fillStyle = "#4d2a0f";
        ctx.beginPath();
        ctx.moveTo(-w * 0.03, w * 0.01);
        ctx.bezierCurveTo(w * 0.02, -w * 0.09, w * 0.12, -w * 0.06, w * 0.11, w * 0.07);
        ctx.bezierCurveTo(w * 0.11, w * 0.17, w * 0.03, w * 0.19, -w * 0.01, w * 0.11);
        ctx.closePath();
        ctx.fill();

        // Soft fur highlight along top fold
        ctx.strokeStyle = "rgba(255, 228, 190, 0.36)";
        ctx.lineWidth = Math.max(1.5, w * 0.012);
        ctx.beginPath();
        ctx.moveTo(-w * 0.05, -w * 0.04);
        ctx.quadraticCurveTo(w * 0.06, -w * 0.13, w * 0.15, -w * 0.02);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case "dog_nose": {
      // Soft snout pad behind nose
      const padGrad = ctx.createRadialGradient(0, w * 0.06, w * 0.05, 0, w * 0.06, w * 0.56);
      padGrad.addColorStop(0, "rgba(218, 178, 134, 0.42)");
      padGrad.addColorStop(1, "rgba(218, 178, 134, 0)");
      ctx.fillStyle = padGrad;
      ctx.beginPath();
      ctx.ellipse(0, w * 0.08, w * 0.55, w * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy dark puppy nose
      const noseGrad = ctx.createRadialGradient(-w * 0.1, -w * 0.12, w * 0.04, 0, 0, w * 0.46);
      noseGrad.addColorStop(0, "#4c3f3b");
      noseGrad.addColorStop(0.45, "#231c1a");
      noseGrad.addColorStop(1, "#0f0b0a");
      ctx.fillStyle = noseGrad;
      ctx.beginPath();
      ctx.moveTo(0, w * 0.28);
      ctx.bezierCurveTo(-w * 0.42, w * 0.22, -w * 0.46, -w * 0.24, 0, -w * 0.22);
      ctx.bezierCurveTo(w * 0.46, -w * 0.24, w * 0.42, w * 0.22, 0, w * 0.28);
      ctx.closePath();
      ctx.fill();

      // Wet specular highlight
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.beginPath();
      ctx.ellipse(-w * 0.13, -w * 0.08, w * 0.11, w * 0.055, -0.35, 0, Math.PI * 2);
      ctx.fill();

      // Cute center philtrum line
      ctx.strokeStyle = "rgba(28, 20, 18, 0.72)";
      ctx.lineWidth = Math.max(2, w * 0.032);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, w * 0.26);
      ctx.lineTo(0, w * 0.40);
      ctx.stroke();
      break;
    }

    case "dog_tongue": {
      // Tapered rounded root emerges from inside the mouth with soft inner-mouth shadow at top.
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#a83350");
      grad.addColorStop(0.22, "#e35a79");
      grad.addColorStop(0.65, "#f57d99");
      grad.addColorStop(1, "#ff9fb5");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-w * 0.34, h * 0.04);
      ctx.quadraticCurveTo(0, -h * 0.06, w * 0.34, h * 0.04);
      ctx.bezierCurveTo(w * 0.50, h * 0.45, w * 0.44, h, 0, h);
      ctx.bezierCurveTo(-w * 0.44, h, -w * 0.50, h * 0.45, -w * 0.34, h * 0.04);
      ctx.closePath();
      ctx.fill();

      // Center tongue crease
      ctx.strokeStyle = "rgba(155, 32, 64, 0.42)";
      ctx.lineWidth = Math.max(2, w * 0.042);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, h * 0.06);
      ctx.lineTo(0, h * 0.72);
      ctx.stroke();

      // Subtle glossy highlight
      ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
      ctx.beginPath();
      ctx.ellipse(-w * 0.16, h * 0.58, w * 0.08, h * 0.17, 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "cat_ears": {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.translate(w * 0.28, 0);
        ctx.rotate(0.22);

        ctx.fillStyle = "#1c1e24";
        ctx.beginPath();
        ctx.moveTo(-w * 0.14, w * 0.08);
        ctx.quadraticCurveTo(-w * 0.04, -w * 0.24, w * 0.04, -w * 0.26);
        ctx.quadraticCurveTo(w * 0.16, -w * 0.14, w * 0.16, w * 0.10);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#e88da1";
        ctx.beginPath();
        ctx.moveTo(-w * 0.08, w * 0.05);
        ctx.quadraticCurveTo(-w * 0.01, -w * 0.14, w * 0.03, -w * 0.16);
        ctx.quadraticCurveTo(w * 0.10, -w * 0.08, w * 0.10, w * 0.06);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case "cat_whiskers": {
      ctx.strokeStyle = "rgba(240, 242, 246, 0.85)";
      ctx.lineWidth = Math.max(1.5, w * 0.011);
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        for (const [dy, angle] of [
          [-0.04, -0.14],
          [0.01, 0.0],
          [0.06, 0.15],
        ]) {
          ctx.beginPath();
          ctx.moveTo(side * w * 0.14, w * dy);
          ctx.lineTo(side * w * 0.48, w * (dy + angle));
          ctx.stroke();
        }
      }
      // Small pink triangle nose
      ctx.fillStyle = "#eb7c95";
      ctx.beginPath();
      ctx.moveTo(0, w * 0.05);
      ctx.lineTo(-w * 0.06, -w * 0.02);
      ctx.lineTo(w * 0.06, -w * 0.02);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "sunglasses": {
      const lensW = w * 0.41;
      const lensH = w * 0.27;
      const gap = w * 0.05;

      // Bridge
      ctx.strokeStyle = "#16181e";
      ctx.lineWidth = Math.max(3, w * 0.032);
      ctx.beginPath();
      ctx.moveTo(-gap, -lensH * 0.2);
      ctx.quadraticCurveTo(0, -lensH * 0.36, gap, -lensH * 0.2);
      ctx.stroke();

      for (const side of [-1, 1]) {
        const cx = side * (gap + lensW * 0.5);
        const x0 = cx - lensW * 0.5;
        const y0 = -lensH * 0.42;

        const lensGrad = ctx.createLinearGradient(x0, y0, x0, y0 + lensH);
        lensGrad.addColorStop(0, "rgba(18, 22, 30, 0.94)");
        lensGrad.addColorStop(1, "rgba(32, 38, 52, 0.84)");
        ctx.fillStyle = lensGrad;
        ctx.strokeStyle = "#12141a";
        ctx.lineWidth = Math.max(2.5, w * 0.025);
        ctx.beginPath();
        ctx.roundRect(x0, y0, lensW, lensH, [lensH * 0.16, lensH * 0.16, lensH * 0.44, lensH * 0.44]);
        ctx.fill();
        ctx.stroke();

        // Crisp diagonal lens reflection
        ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
        ctx.beginPath();
        ctx.moveTo(x0 + lensW * 0.16, y0 + lensH * 0.08);
        ctx.lineTo(x0 + lensW * 0.36, y0 + lensH * 0.08);
        ctx.lineTo(x0 + lensW * 0.14, y0 + lensH * 0.85);
        ctx.lineTo(x0 + lensW * 0.04, y0 + lensH * 0.85);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case "blush": {
      const r = w * 0.5;
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, "rgba(244, 114, 148, 0.72)");
      grad.addColorStop(0.55, "rgba(244, 114, 148, 0.28)");
      grad.addColorStop(1, "rgba(244, 114, 148, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "halo": {
      ctx.strokeStyle = "#f7c948";
      ctx.lineWidth = Math.max(4, w * 0.048);
      ctx.shadowColor = "rgba(247, 201, 72, 0.75)";
      ctx.shadowBlur = w * 0.12;
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 0.46, w * 0.13, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255, 248, 214, 0.85)";
      ctx.lineWidth = Math.max(1.5, w * 0.016);
      ctx.beginPath();
      ctx.ellipse(0, -w * 0.008, w * 0.44, w * 0.115, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
}
