// Fullscreen-triangle camera pipeline: aspect crop + color grading + overlay compositing.
// Designed as a single-pass WGSL stage so custom user shader effects can plug into this pipeline later.

struct Params {
    // x: exp_gain, y: contrast_k, z: sat_k, w: fade_lift
    grade_a: vec4<f32>,
    // x: temp_r, y: tint_g, z: temp_b, w: vignette
    grade_b: vec4<f32>,
    // x: grain_strength, y: frame_seed, z: out_w, w: out_h
    grade_c: vec4<f32>,
    // Crop UV rect inside source frame: (u_min, v_min, u_size, v_size)
    crop_uv: vec4<f32>,
    // x: mode (0=none, 1=png_stretch, 2=png_sticker, 3=cinema_frame, 4=instant_border)
    // y: opacity, z: sticker_scale, w: png_aspect
    overlay_a: vec4<f32>,
    // x: offset_x, y: offset_y, z: 0.0, w: 0.0
    overlay_b: vec4<f32>,
}

@group(0) @binding(0) var src_tex: texture_2d<f32>;
@group(0) @binding(1) var ovl_tex: texture_2d<f32>;
@group(0) @binding(2) var tex_sampler: sampler;
@group(0) @binding(3) var<uniform> params: Params;

struct VertexOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
}

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -3.0),
        vec2<f32>(-1.0, 1.0),
        vec2<f32>(3.0, 1.0),
    );
    var uvs = array<vec2<f32>, 3>(
        vec2<f32>(0.0, 2.0),
        vec2<f32>(0.0, 0.0),
        vec2<f32>(2.0, 0.0),
    );
    var out: VertexOut;
    out.pos = vec4<f32>(positions[idx], 0.0, 1.0);
    out.uv = uvs[idx];
    return out;
}

fn hash_noise(pixel: vec2<f32>, seed: f32) -> f32 {
    let p = dot(pixel, vec2<f32>(12.9898, 78.233)) + seed * 37.719;
    return fract(sin(p) * 43758.5453) - 0.5;
}

fn in_box(p: vec2<f32>, min_p: vec2<f32>, max_p: vec2<f32>) -> bool {
    return p.x >= min_p.x && p.x < max_p.x && p.y >= min_p.y && p.y < max_p.y;
}

fn blend_over(dst: vec3<f32>, src_rgb: vec3<f32>, alpha: f32) -> vec3<f32> {
    return mix(dst, src_rgb, clamp(alpha, 0.0, 1.0));
}

fn apply_cinema_frame(rgb_in: vec3<f32>, px: vec2<f32>, res: vec2<f32>, opacity: f32) -> vec3<f32> {
    var rgb = rgb_in;
    let w = res.x;
    let h = res.y;
    let bar = max(floor(h / 11.0), 2.0);

    let matte = vec3<f32>(8.0, 9.0, 11.0) / 255.0;
    if px.y < bar || px.y >= (h - bar) {
        rgb = blend_over(rgb, matte, (235.0 / 255.0) * opacity);
    }

    let pad_x = max(floor(w / 24.0), 8.0);
    let pad_y = bar + max(floor(h / 32.0), 6.0);
    let arm = max(floor(min(w, h) / 18.0), 12.0);
    let thick = max(floor(min(w, h) / 360.0), 2.0);
    let rx = w - pad_x;
    let by = h - pad_y;

    let hit_mark = in_box(px, vec2<f32>(pad_x, pad_y), vec2<f32>(pad_x + arm, pad_y + thick))
        || in_box(px, vec2<f32>(pad_x, pad_y), vec2<f32>(pad_x + thick, pad_y + arm))
        || in_box(px, vec2<f32>(rx - arm, pad_y), vec2<f32>(rx, pad_y + thick))
        || in_box(px, vec2<f32>(rx - thick, pad_y), vec2<f32>(rx, pad_y + arm))
        || in_box(px, vec2<f32>(pad_x, by - thick), vec2<f32>(pad_x + arm, by))
        || in_box(px, vec2<f32>(pad_x, by - arm), vec2<f32>(pad_x + thick, by))
        || in_box(px, vec2<f32>(rx - arm, by - thick), vec2<f32>(rx, by))
        || in_box(px, vec2<f32>(rx - thick, by - arm), vec2<f32>(rx, by));

    if hit_mark {
        let mark = vec3<f32>(238.0, 240.0, 244.0) / 255.0;
        rgb = blend_over(rgb, mark, (195.0 / 255.0) * opacity);
    }
    return rgb;
}

fn apply_instant_border(rgb_in: vec3<f32>, px: vec2<f32>, res: vec2<f32>, opacity: f32) -> vec3<f32> {
    var rgb = rgb_in;
    let w = res.x;
    let h = res.y;
    let side = max(floor(min(w, h) / 22.0), 6.0);
    let bottom = max(floor(h / 6.0), side * 2.0);
    let paper = vec3<f32>(244.0, 241.0, 234.0) / 255.0;

    if px.y < side || px.y >= (h - bottom) || px.x < side || px.x >= (w - side) {
        rgb = blend_over(rgb, paper, opacity);
    } else {
        let hairline = max(floor(min(w, h) / 480.0), 1.0);
        if px.y < (side + hairline) {
            let line = vec3<f32>(180.0, 176.0, 168.0) / 255.0;
            rgb = blend_over(rgb, line, (160.0 / 255.0) * opacity);
        }
    }
    return rgb;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
    let src_uv = params.crop_uv.xy + in.uv * params.crop_uv.zw;
    let sample = textureSampleLevel(src_tex, tex_sampler, src_uv, 0.0);

    let exp_gain = params.grade_a.x;
    let contrast_k = params.grade_a.y;
    let sat_k = params.grade_a.z;
    let fade_lift = params.grade_a.w;
    let fade_scale = 1.0 - fade_lift;

    let temp_rgb = vec3<f32>(params.grade_b.x, params.grade_b.y, params.grade_b.z);
    let vignette = params.grade_b.w;
    let grain = params.grade_c.x;
    let seed = params.grade_c.y;
    let out_res = vec2<f32>(params.grade_c.z, params.grade_c.w);

    var rgb = sample.rgb * exp_gain * temp_rgb;
    rgb = (rgb - vec3<f32>(0.5)) * contrast_k + vec3<f32>(0.5);

    let luma = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    rgb = vec3<f32>(luma) + (rgb - vec3<f32>(luma)) * sat_k;
    rgb = rgb * fade_scale + vec3<f32>(fade_lift);

    if vignette > 0.0001 {
        let centered = in.uv * 2.0 - vec2<f32>(1.0);
        let r2 = min(dot(centered, centered) * 0.5, 1.0);
        rgb = rgb * (1.0 - vignette * 0.72 * r2 * r2);
    }

    if grain > 0.0001 {
        let px_coord = floor(in.uv * out_res);
        let n = hash_noise(px_coord, seed) * grain;
        rgb = rgb + vec3<f32>(n);
    }

    rgb = clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));

    let mode = u32(round(params.overlay_a.x));
    let opacity = params.overlay_a.y;
    if mode != 0u && opacity > 0.001 {
        if mode == 1u {
            let ovl = textureSampleLevel(ovl_tex, tex_sampler, in.uv, 0.0);
            rgb = blend_over(rgb, ovl.rgb, ovl.a * opacity);
        } else if mode == 2u {
            let scale = params.overlay_a.z;
            let png_aspect = params.overlay_a.w;
            let out_aspect = out_res.x / max(out_res.y, 1.0);
            let half_h = scale * 0.5;
            let half_w = (scale * png_aspect / max(out_aspect, 0.001)) * 0.5;
            let center = vec2<f32>(0.5 + params.overlay_b.x * 0.5, 0.5 + params.overlay_b.y * 0.5);
            let local_uv = (in.uv - (center - vec2<f32>(half_w, half_h))) / vec2<f32>(half_w * 2.0, half_h * 2.0);
            let inside = local_uv.x >= 0.0 && local_uv.x <= 1.0 && local_uv.y >= 0.0 && local_uv.y <= 1.0;
            if inside {
                let ovl = textureSampleLevel(ovl_tex, tex_sampler, local_uv, 0.0);
                rgb = blend_over(rgb, ovl.rgb, ovl.a * opacity);
            }
        } else if mode == 3u {
            rgb = apply_cinema_frame(rgb, floor(in.uv * out_res), out_res, opacity);
        } else if mode == 4u {
            rgb = apply_instant_border(rgb, floor(in.uv * out_res), out_res, opacity);
        }
    }

    return vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
