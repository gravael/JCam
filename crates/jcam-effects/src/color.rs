use jcam_core::{Effect, Frame};
use serde::{Deserialize, Serialize};

/// Real-time color grading parameters. Serializes cleanly to human-editable JSON presets.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ColorParams {
    pub exposure: f32,
    pub contrast: f32,
    pub saturation: f32,
    pub temperature: f32,
    pub tint: f32,
    pub fade: f32,
    pub vignette: f32,
    pub grain: f32,
}

impl Default for ColorParams {
    fn default() -> Self {
        Self {
            exposure: 0.0,
            contrast: 0.0,
            saturation: 0.0,
            temperature: 0.0,
            tint: 0.0,
            fade: 0.0,
            vignette: 0.0,
            grain: 0.0,
        }
    }
}

impl ColorParams {
    pub fn is_neutral(&self) -> bool {
        self.exposure.abs() < 1e-4
            && self.contrast.abs() < 1e-4
            && self.saturation.abs() < 1e-4
            && self.temperature.abs() < 1e-4
            && self.tint.abs() < 1e-4
            && self.fade.abs() < 1e-4
            && self.vignette.abs() < 1e-4
            && self.grain.abs() < 1e-4
    }

    pub fn apply_with_seed(&self, frame: &mut Frame, frame_seed: u32) {
        if self.is_neutral() {
            return;
        }

        let exp_gain = 2.0_f32.powf(self.exposure.clamp(-2.0, 2.0));
        let contrast_k = (1.0 + self.contrast.clamp(-0.9, 1.5)).max(0.1);
        let sat_k = (1.0 + self.saturation.clamp(-1.0, 1.5)).max(0.0);
        let temp_r = 1.0 + self.temperature.clamp(-1.0, 1.0) * 0.18;
        let temp_b = 1.0 - self.temperature.clamp(-1.0, 1.0) * 0.18;
        let tint_g = 1.0 - self.tint.clamp(-1.0, 1.0) * 0.14;
        let fade_lift = self.fade.clamp(0.0, 1.0) * 0.16;
        let fade_scale = 1.0 - fade_lift;
        let vignette = self.vignette.clamp(0.0, 1.0);
        let grain = self.grain.clamp(0.0, 1.0) * 0.14;

        let width = frame.width() as usize;
        let height = frame.height() as usize;
        let pixels = frame.rgba_mut().as_chunks_mut::<4>().0;

        if vignette < 1e-4 && grain < 1e-4 {
            for px in pixels {
                grade_rgb(
                    px, exp_gain, contrast_k, sat_k, temp_r, tint_g, temp_b, fade_lift, fade_scale,
                    1.0, 0.0,
                );
            }
            return;
        }

        let inv_half_w = 2.0 / (width.max(1) as f32);
        let inv_half_h = 2.0 / (height.max(1) as f32);
        let mut rng = frame_seed.wrapping_mul(0x9E37_79B9) ^ 0xA5A5_5A5A;
        if rng == 0 {
            rng = 1;
        }

        for y in 0..height {
            let ny = y as f32 * inv_half_h - 1.0;
            let ny_sq = ny * ny;
            let row = &mut pixels[y * width..(y + 1) * width];

            for (x, px) in row.iter_mut().enumerate() {
                let vig_mul = if vignette > 1e-4 {
                    let nx = x as f32 * inv_half_w - 1.0;
                    let r2 = ((nx * nx + ny_sq) * 0.5).min(1.0);
                    1.0 - vignette * 0.72 * r2 * r2
                } else {
                    1.0
                };

                let noise = if grain > 1e-4 {
                    rng ^= rng << 13;
                    rng ^= rng >> 17;
                    rng ^= rng << 5;
                    let unit = ((rng >> 9) as f32) * (1.0 / 8_388_608.0) - 0.5;
                    unit * grain
                } else {
                    0.0
                };

                grade_rgb(
                    px, exp_gain, contrast_k, sat_k, temp_r, tint_g, temp_b, fade_lift, fade_scale,
                    vig_mul, noise,
                );
            }
        }
    }
}

impl Effect for ColorParams {
    fn name(&self) -> &str {
        "color-grade"
    }

    fn apply(&mut self, frame: &mut Frame) {
        self.apply_with_seed(frame, 1);
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn grade_rgb(
    px: &mut [u8; 4],
    exp_gain: f32,
    contrast_k: f32,
    sat_k: f32,
    temp_r: f32,
    tint_g: f32,
    temp_b: f32,
    fade_lift: f32,
    fade_scale: f32,
    vig_mul: f32,
    noise: f32,
) {
    const INV_255: f32 = 1.0 / 255.0;

    let mut r = px[0] as f32 * INV_255 * exp_gain * temp_r;
    let mut g = px[1] as f32 * INV_255 * exp_gain * tint_g;
    let mut b = px[2] as f32 * INV_255 * exp_gain * temp_b;

    r = (r - 0.5) * contrast_k + 0.5;
    g = (g - 0.5) * contrast_k + 0.5;
    b = (b - 0.5) * contrast_k + 0.5;

    let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = luma + (r - luma) * sat_k;
    g = luma + (g - luma) * sat_k;
    b = luma + (b - luma) * sat_k;

    r = (r * fade_scale + fade_lift) * vig_mul + noise;
    g = (g * fade_scale + fade_lift) * vig_mul + noise;
    b = (b * fade_scale + fade_lift) * vig_mul + noise;

    px[0] = (r.clamp(0.0, 1.0) * 255.0) as u8;
    px[1] = (g.clamp(0.0, 1.0) * 255.0) as u8;
    px[2] = (b.clamp(0.0, 1.0) * 255.0) as u8;
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ColorPreset {
    pub name: String,
    pub params: ColorParams,
    #[serde(skip)]
    pub path: Option<std::path::PathBuf>,
}

pub fn builtin_color_presets() -> Vec<ColorPreset> {
    vec![
        ColorPreset {
            name: "None".to_owned(),
            params: ColorParams::default(),
            path: None,
        },
        ColorPreset {
            name: "Warm Film".to_owned(),
            params: ColorParams {
                exposure: 0.05,
                contrast: 0.12,
                saturation: -0.08,
                temperature: 0.35,
                tint: 0.06,
                fade: 0.30,
                vignette: 0.28,
                grain: 0.18,
            },
            path: None,
        },
        ColorPreset {
            name: "Cool Cinema".to_owned(),
            params: ColorParams {
                exposure: -0.04,
                contrast: 0.22,
                saturation: -0.15,
                temperature: -0.35,
                tint: -0.08,
                fade: 0.12,
                vignette: 0.32,
                grain: 0.10,
            },
            path: None,
        },
        ColorPreset {
            name: "Mono".to_owned(),
            params: ColorParams {
                exposure: 0.04,
                contrast: 0.28,
                saturation: -1.0,
                temperature: 0.0,
                tint: 0.0,
                fade: 0.08,
                vignette: 0.20,
                grain: 0.14,
            },
            path: None,
        },
        ColorPreset {
            name: "Noir".to_owned(),
            params: ColorParams {
                exposure: -0.12,
                contrast: 0.55,
                saturation: -1.0,
                temperature: 0.0,
                tint: 0.0,
                fade: 0.0,
                vignette: 0.65,
                grain: 0.28,
            },
            path: None,
        },
        ColorPreset {
            name: "Faded 90s".to_owned(),
            params: ColorParams {
                exposure: 0.08,
                contrast: -0.08,
                saturation: -0.22,
                temperature: 0.22,
                tint: 0.14,
                fade: 0.55,
                vignette: 0.18,
                grain: 0.24,
            },
            path: None,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neutral_color_params_leaves_frame_unchanged() {
        let mut frame = Frame::new(2, 1, vec![10, 120, 240, 255, 50, 60, 70, 255])
            .unwrap_or_else(|e| panic!("{e}"));
        let original = frame.rgba().to_vec();
        ColorParams::default().apply_with_seed(&mut frame, 42);
        assert_eq!(frame.rgba(), original.as_slice());
    }

    #[test]
    fn monochrome_filter_equalizes_rgb_channels() {
        let mut frame = Frame::new(1, 1, vec![220, 80, 40, 255]).unwrap_or_else(|e| panic!("{e}"));
        let mono = ColorParams {
            saturation: -1.0,
            ..Default::default()
        };
        mono.apply_with_seed(&mut frame, 1);
        let px = frame.rgba();
        assert_eq!(px[0], px[1]);
        assert_eq!(px[1], px[2]);
        assert_eq!(px[3], 255);
    }
}
