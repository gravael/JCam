import { cropDimensions, type AspectRatioLabel, type ColorParams, type OverlayState } from "./types";

const VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -3.0), vec2(-1.0, 1.0), vec2(3.0, 1.0));
  vec2 uv[3]  = vec2[3](vec2(0.0, 2.0),   vec2(0.0, 0.0),  vec2(2.0, 0.0));
  gl_Position = vec4(pos[gl_VertexID], 0.0, 1.0);
  vUv = uv[gl_VertexID];
}
`;

export const DEFAULT_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform sampler2D uOvlTex;
uniform vec4 uGradeA;   // exp_gain, contrast_k, sat_k, fade_lift
uniform vec4 uGradeB;   // temp_r, tint_g, temp_b, vignette
uniform vec4 uGradeC;   // grain, seed, out_w, out_h
uniform vec4 uCropUv;   // u_min, v_min, u_size, v_size
uniform vec4 uOverlayA; // mode(0..4), opacity, scale, png_aspect
uniform vec4 uOverlayB; // offset_x, offset_y, mirror(0/1), 0

float hashNoise(vec2 pixel, float seed) {
  float p = dot(pixel, vec2(12.9898, 78.233)) + seed * 37.719;
  return fract(sin(p) * 43758.5453) - 0.5;
}

bool inBox(vec2 p, vec2 minP, vec2 maxP) {
  return p.x >= minP.x && p.x < maxP.x && p.y >= minP.y && p.y < maxP.y;
}

vec3 blendOver(vec3 dst, vec3 src, float a) {
  return mix(dst, src, clamp(a, 0.0, 1.0));
}

vec3 applyCinemaFrame(vec3 rgb, vec2 px, vec2 res, float opacity) {
  float w = res.x;
  float h = res.y;
  float bar = max(floor(h / 11.0), 2.0);
  vec3 matte = vec3(8.0, 9.0, 11.0) / 255.0;
  if (px.y < bar || px.y >= (h - bar)) {
    rgb = blendOver(rgb, matte, (235.0 / 255.0) * opacity);
  }

  float padX = max(floor(w / 24.0), 8.0);
  float padY = bar + max(floor(h / 32.0), 6.0);
  float arm = max(floor(min(w, h) / 18.0), 12.0);
  float thick = max(floor(min(w, h) / 360.0), 2.0);
  float rx = w - padX;
  float by = h - padY;

  bool hit =
    inBox(px, vec2(padX, padY), vec2(padX + arm, padY + thick)) ||
    inBox(px, vec2(padX, padY), vec2(padX + thick, padY + arm)) ||
    inBox(px, vec2(rx - arm, padY), vec2(rx, padY + thick)) ||
    inBox(px, vec2(rx - thick, padY), vec2(rx, padY + arm)) ||
    inBox(px, vec2(padX, by - thick), vec2(padX + arm, by)) ||
    inBox(px, vec2(padX, by - arm), vec2(padX + thick, by)) ||
    inBox(px, vec2(rx - arm, by - thick), vec2(rx, by)) ||
    inBox(px, vec2(rx - thick, by - arm), vec2(rx, by));

  if (hit) {
    rgb = blendOver(rgb, vec3(238.0, 240.0, 244.0) / 255.0, (195.0 / 255.0) * opacity);
  }
  return rgb;
}

vec3 applyInstantBorder(vec3 rgb, vec2 px, vec2 res, float opacity) {
  float w = res.x;
  float h = res.y;
  float side = max(floor(min(w, h) / 22.0), 6.0);
  float bottom = max(floor(h / 6.0), side * 2.0);
  vec3 paper = vec3(244.0, 241.0, 234.0) / 255.0;

  if (px.y < side || px.y >= (h - bottom) || px.x < side || px.x >= (w - side)) {
    rgb = blendOver(rgb, paper, opacity);
  } else {
    float hairline = max(floor(min(w, h) / 480.0), 1.0);
    if (px.y < side + hairline) {
      rgb = blendOver(rgb, vec3(180.0, 176.0, 168.0) / 255.0, (160.0 / 255.0) * opacity);
    }
  }
  return rgb;
}

void main() {
  vec2 uv = vUv;
  if (uOverlayB.z > 0.5) {
    uv.x = 1.0 - uv.x;
  }

  vec2 srcUv = uCropUv.xy + uv * uCropUv.zw;
  vec3 rgb = texture(uSrcTex, srcUv).rgb;

  float expGain = uGradeA.x;
  float contrastK = uGradeA.y;
  float satK = uGradeA.z;
  float fadeLift = uGradeA.w;
  float fadeScale = 1.0 - fadeLift;

  rgb *= expGain * uGradeB.xyz;
  rgb = (rgb - 0.5) * contrastK + 0.5;
  float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = vec3(luma) + (rgb - vec3(luma)) * satK;
  rgb = rgb * fadeScale + vec3(fadeLift);

  float vignette = uGradeB.w;
  if (vignette > 0.0001) {
    vec2 centered = uv * 2.0 - 1.0;
    float r2 = min(dot(centered, centered) * 0.5, 1.0);
    rgb *= (1.0 - vignette * 0.72 * r2 * r2);
  }

  float grain = uGradeC.x;
  vec2 outRes = uGradeC.zw;
  if (grain > 0.0001) {
    rgb += hashNoise(floor(uv * outRes), uGradeC.y) * grain;
  }

  rgb = clamp(rgb, 0.0, 1.0);

  // Overlays render in unmirrored display orientation so borders/stickers stay readable.
  vec2 ovlUv = vUv;
  int mode = int(uOverlayA.x + 0.5);
  float opacity = uOverlayA.y;
  if (mode != 0 && opacity > 0.001) {
    if (mode == 1) {
      vec4 ovl = texture(uOvlTex, ovlUv);
      rgb = blendOver(rgb, ovl.rgb, ovl.a * opacity);
    } else if (mode == 2) {
      float scale = uOverlayA.z;
      float pngAspect = uOverlayA.w;
      float outAspect = outRes.x / max(outRes.y, 1.0);
      float halfH = scale * 0.5;
      float halfW = (scale * pngAspect / max(outAspect, 0.001)) * 0.5;
      vec2 center = vec2(0.5 + uOverlayB.x * 0.5, 0.5 + uOverlayB.y * 0.5);
      vec2 localUv = (ovlUv - (center - vec2(halfW, halfH))) / vec2(halfW * 2.0, halfH * 2.0);
      if (localUv.x >= 0.0 && localUv.x <= 1.0 && localUv.y >= 0.0 && localUv.y <= 1.0) {
        vec4 ovl = texture(uOvlTex, localUv);
        rgb = blendOver(rgb, ovl.rgb, ovl.a * opacity);
      }
    } else if (mode == 3) {
      rgb = applyCinemaFrame(rgb, floor(ovlUv * outRes), outRes, opacity);
    } else if (mode == 4) {
      rgb = applyInstantBorder(rgb, floor(ovlUv * outRes), outRes, opacity);
    }
  }

  fragColor = vec4(clamp(rgb, 0.0, 1.0), 1.0);
}
`;

export interface RenderParams {
  ratio: AspectRatioLabel;
  color: ColorParams;
  overlay: OverlayState;
  mirror: boolean;
  seed: number;
}

interface UniformLocations {
  srcTex: WebGLUniformLocation | null;
  ovlTex: WebGLUniformLocation | null;
  gradeA: WebGLUniformLocation | null;
  gradeB: WebGLUniformLocation | null;
  gradeC: WebGLUniformLocation | null;
  cropUv: WebGLUniformLocation | null;
  overlayA: WebGLUniformLocation | null;
  overlayB: WebGLUniformLocation | null;
}

/**
 * Single-pass WebGL2 GPU camera renderer.
 * Uses cached uniform locations and `texSubImage2D` updates to avoid per-frame allocations.
 */
export class WebGLCameraRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms: UniformLocations;
  private srcTex: WebGLTexture;
  private ovlTex: WebGLTexture;
  private vao: WebGLVertexArrayObject;
  private ovlAspect = 1.0;
  private srcDims: [number, number] | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false,
      desynchronized: true,
      powerPreference: "high-performance",
    });
    if (!gl) {
      throw new Error("WebGL2 unavailable");
    }
    this.gl = gl;
    this.program = this.buildProgram(DEFAULT_FRAGMENT_SHADER);
    this.uniforms = this.lookupUniforms(this.program);
    this.vao = gl.createVertexArray();
    this.srcTex = this.createTexture();
    this.ovlTex = this.createTexture();
    this.clearOverlayTexture();

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform1i(this.uniforms.srcTex, 0);
    gl.uniform1i(this.uniforms.ovlTex, 1);
  }

  private lookupUniforms(program: WebGLProgram): UniformLocations {
    const gl = this.gl;
    return {
      srcTex: gl.getUniformLocation(program, "uSrcTex"),
      ovlTex: gl.getUniformLocation(program, "uOvlTex"),
      gradeA: gl.getUniformLocation(program, "uGradeA"),
      gradeB: gl.getUniformLocation(program, "uGradeB"),
      gradeC: gl.getUniformLocation(program, "uGradeC"),
      cropUv: gl.getUniformLocation(program, "uCropUv"),
      overlayA: gl.getUniformLocation(program, "uOverlayA"),
      overlayB: gl.getUniformLocation(program, "uOverlayB"),
    };
  }

  private createTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private buildProgram(fragmentSrc: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fragmentSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) ?? "link failed";
      gl.deleteProgram(prog);
      throw new Error(info);
    }
    return prog;
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error("failed to create shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader) ?? "compile failed";
      gl.deleteShader(shader);
      throw new Error(info);
    }
    return shader;
  }

  clearOverlayTexture(): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.ovlTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]),
    );
    this.ovlAspect = 1.0;
  }

  setOverlayImage(img: HTMLImageElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.ovlTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.ovlAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  }

  renderSource(
    source: TexImageSource,
    srcW: number,
    srcH: number,
    params: RenderParams,
  ): [number, number] | null {
    if (srcW <= 0 || srcH <= 0) return null;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    const sameDims = this.srcDims !== null && this.srcDims[0] === srcW && this.srcDims[1] === srcH;
    if (sameDims) {
      // Reuse existing GPU texture storage — avoids driver reallocation every frame.
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.srcDims = [srcW, srcH];
    }
    return this.rerender(params);
  }

  rerender(params: RenderParams): [number, number] | null {
    if (!this.srcDims) return null;
    const [srcW, srcH] = this.srcDims;
    const [outW, outH] = cropDimensions(srcW, srcH, params.ratio);
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    if (canvas.width !== outW || canvas.height !== outH) {
      canvas.width = outW;
      canvas.height = outH;
    }

    gl.viewport(0, 0, outW, outH);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.ovlTex);

    const c = params.color;
    const expGain = Math.pow(2, Math.max(-2, Math.min(2, c.exposure)));
    const contrastK = Math.max(0.1, 1 + c.contrast);
    const satK = Math.max(0, 1 + c.saturation);
    const fadeLift = Math.max(0, Math.min(1, c.fade)) * 0.16;

    gl.uniform4f(this.uniforms.gradeA, expGain, contrastK, satK, fadeLift);
    gl.uniform4f(
      this.uniforms.gradeB,
      1 + c.temperature * 0.18,
      1 - c.tint * 0.14,
      1 - c.temperature * 0.18,
      Math.max(0, Math.min(1, c.vignette)),
    );
    gl.uniform4f(
      this.uniforms.gradeC,
      Math.max(0, Math.min(1, c.grain)) * 0.14,
      params.seed % 4096,
      outW,
      outH,
    );

    const uSize = outW / srcW;
    const vSize = outH / srcH;
    gl.uniform4f(this.uniforms.cropUv, (1 - uSize) * 0.5, (1 - vSize) * 0.5, uSize, vSize);

    const ovl = params.overlay;
    const mode =
      ovl.kind === "none"
        ? 0
        : ovl.kind === "png"
          ? ovl.fit === "sticker"
            ? 2
            : 1
          : ovl.kind === "cinema"
            ? 3
            : 4;
    gl.uniform4f(this.uniforms.overlayA, mode, ovl.opacity, ovl.scale, this.ovlAspect);
    gl.uniform4f(this.uniforms.overlayB, ovl.offsetX, ovl.offsetY, params.mirror ? 1 : 0, 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return [outW, outH];
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.ovlTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
