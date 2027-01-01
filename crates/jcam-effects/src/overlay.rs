use std::path::{Path, PathBuf};

use image::imageops::FilterType;
use image::{RgbaImage, imageops};
use jcam_core::{Effect, Frame};
use serde::{Deserialize, Serialize};

use crate::EffectsError;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum BuiltinOverlay {
    CinemaFrame,
    InstantBorder,
}

impl BuiltinOverlay {
    pub fn label(self) -> &'static str {
        match self {
            Self::CinemaFrame => "Cinema Frame",
            Self::InstantBorder => "Instant Border",
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value")]
pub enum OverlaySource {
    #[default]
    None,
    Builtin(BuiltinOverlay),
    Png(PathBuf),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum OverlayFit {
    #[default]
    Stretch,
    Sticker,
}

/// Data-driven overlay configuration (saved to `overlays/*.json` for custom presets).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct OverlayConfig {
    pub source: OverlaySource,
    pub fit: OverlayFit,
    pub opacity: f32,
    pub scale: f32,
    pub offset_x: f32,
    pub offset_y: f32,
}

impl Default for OverlayConfig {
    fn default() -> Self {
        Self {
            source: OverlaySource::None,
            fit: OverlayFit::Stretch,
            opacity: 1.0,
            scale: 0.38,
            offset_x: 0.0,
            offset_y: 0.0,
        }
    }
}

#[derive(PartialEq, Eq)]
struct ScaledCacheKey {
    frame_w: u32,
    frame_h: u32,
    fit: OverlayFit,
    scale_milli: u32,
}

struct CachedBitmap {
    key: ScaledCacheKey,
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

/// Runtime overlay compositor with cached PNG decoding and scaling for 30+ FPS playback.
#[derive(Default)]
pub struct OverlayLayer {
    config: OverlayConfig,
    loaded_path: Option<PathBuf>,
    decoded_png: Option<RgbaImage>,
    scaled_cache: Option<CachedBitmap>,
}

impl OverlayLayer {
    pub fn config(&self) -> &OverlayConfig {
        &self.config
    }

    pub fn config_mut(&mut self) -> &mut OverlayConfig {
        &mut self.config
    }

    pub fn is_active(&self) -> bool {
        self.config.source != OverlaySource::None && self.config.opacity > 1e-3
    }

    pub fn set_config(&mut self, config: OverlayConfig) -> Result<(), EffectsError> {
        let source_changed = self.config.source != config.source;
        self.config = config;
        if source_changed {
            self.scaled_cache = None;
            self.reload_source()?;
        }
        Ok(())
    }

    pub fn set_source(&mut self, source: OverlaySource) -> Result<(), EffectsError> {
        if self.config.source == source {
            return Ok(());
        }
        self.config.source = source;
        self.scaled_cache = None;
        self.reload_source()
    }

    pub fn reload_source(&mut self) -> Result<(), EffectsError> {
        self.scaled_cache = None;
        match &self.config.source {
            OverlaySource::Png(path) => {
                if self.loaded_path.as_deref() != Some(path.as_path()) {
                    let img = image::open(path)?.to_rgba8();
                    self.loaded_path = Some(path.clone());
                    self.decoded_png = Some(img);
                }
            }
            OverlaySource::None | OverlaySource::Builtin(_) => {
                self.loaded_path = None;
                self.decoded_png = None;
            }
        }
        Ok(())
    }

    pub fn composite(&mut self, frame: &mut Frame) {
        let opacity = self.config.opacity.clamp(0.0, 1.0);
        if opacity < 1e-3 {
            return;
        }

        match &self.config.source {
            OverlaySource::None => {}
            OverlaySource::Builtin(kind) => match kind {
                BuiltinOverlay::CinemaFrame => draw_cinema_frame(frame, opacity),
                BuiltinOverlay::InstantBorder => draw_instant_border(frame, opacity),
            },
            OverlaySource::Png(_) => {
                let Some(src_img) = self.decoded_png.as_ref() else {
                    return;
                };
                let frame_w = frame.width();
                let frame_h = frame.height();
                let scale = self.config.scale.clamp(0.1, 2.0);
                let key = ScaledCacheKey {
                    frame_w,
                    frame_h,
                    fit: self.config.fit,
                    scale_milli: (scale * 1000.0).round() as u32,
                };

                let needs_rebuild = self
                    .scaled_cache
                    .as_ref()
                    .is_none_or(|cache| cache.key != key);
                if needs_rebuild {
                    let (dst_w, dst_h) = match self.config.fit {
                        OverlayFit::Stretch => (frame_w, frame_h),
                        OverlayFit::Sticker => {
                            let (sw, sh) = src_img.dimensions();
                            let target_h = ((frame_h as f32 * scale).round() as u32).max(2);
                            let target_w =
                                ((target_h as f64 * f64::from(sw) / f64::from(sh.max(1))).round()
                                    as u32)
                                    .max(2);
                            (target_w, target_h)
                        }
                    };
                    let resized = imageops::resize(src_img, dst_w, dst_h, FilterType::Triangle);
                    self.scaled_cache = Some(CachedBitmap {
                        key,
                        width: dst_w,
                        height: dst_h,
                        rgba: resized.into_raw(),
                    });
                }

                if let Some(cache) = self.scaled_cache.as_ref() {
                    let (origin_x, origin_y) = match self.config.fit {
                        OverlayFit::Stretch => (0_i32, 0_i32),
                        OverlayFit::Sticker => {
                            let cx = (frame_w as f32 * (0.5 + self.config.offset_x * 0.5)).round()
                                as i32;
                            let cy = (frame_h as f32 * (0.5 + self.config.offset_y * 0.5)).round()
                                as i32;
                            (
                                cx - (cache.width as i32 / 2),
                                cy - (cache.height as i32 / 2),
                            )
                        }
                    };
                    alpha_blend_rgba(
                        frame,
                        &cache.rgba,
                        cache.width,
                        cache.height,
                        origin_x,
                        origin_y,
                        opacity,
                    );
                }
            }
        }
    }
}

impl Effect for OverlayLayer {
    fn name(&self) -> &str {
        "overlay"
    }

    fn apply(&mut self, frame: &mut Frame) {
        self.composite(frame);
    }
}

/// Loads a PNG overlay path into `OverlaySource::Png`.
pub fn png_overlay_source(path: &Path) -> OverlaySource {
    OverlaySource::Png(path.to_path_buf())
}

/// Decodes an overlay PNG from disk into a validated RGBA `Frame` for GPU upload.
pub fn load_overlay_rgba(path: &Path) -> Result<Frame, EffectsError> {
    let img = image::open(path)?.to_rgba8();
    let (w, h) = img.dimensions();
    Frame::new(w, h, img.into_raw()).map_err(|_| {
        EffectsError::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "invalid decoded overlay dimensions",
        ))
    })
}

fn alpha_blend_rgba(
    dst: &mut Frame,
    src: &[u8],
    src_w: u32,
    src_h: u32,
    origin_x: i32,
    origin_y: i32,
    opacity: f32,
) {
    let dst_w = dst.width() as i32;
    let dst_h = dst.height() as i32;
    let op_u16 = (opacity.clamp(0.0, 1.0) * 255.0).round() as u16;

    let x_start = origin_x.max(0);
    let y_start = origin_y.max(0);
    let x_end = (origin_x + src_w as i32).min(dst_w);
    let y_end = (origin_y + src_h as i32).min(dst_h);
    if x_start >= x_end || y_start >= y_end {
        return;
    }

    let dst_stride = dst_w as usize;
    let src_stride = src_w as usize;
    let dst_px = dst.rgba_mut().as_chunks_mut::<4>().0;
    let src_px = src.as_chunks::<4>().0;

    for y in y_start..y_end {
        let sy = (y - origin_y) as usize;
        let dy = y as usize;
        let dst_row = &mut dst_px[dy * dst_stride..(dy + 1) * dst_stride];
        let src_row = &src_px[sy * src_stride..(sy + 1) * src_stride];

        for x in x_start..x_end {
            let sx = (x - origin_x) as usize;
            let sp = src_row[sx];
            let sa = (u16::from(sp[3]) * op_u16) / 255;
            if sa == 0 {
                continue;
            }
            let dp = &mut dst_row[x as usize];
            if sa == 255 {
                dp[0] = sp[0];
                dp[1] = sp[1];
                dp[2] = sp[2];
                continue;
            }
            let inv = 255 - sa;
            dp[0] = ((u16::from(sp[0]) * sa + u16::from(dp[0]) * inv) / 255) as u8;
            dp[1] = ((u16::from(sp[1]) * sa + u16::from(dp[1]) * inv) / 255) as u8;
            dp[2] = ((u16::from(sp[2]) * sa + u16::from(dp[2]) * inv) / 255) as u8;
        }
    }
}

fn fill_rect_blend(
    frame: &mut Frame,
    x0: usize,
    y0: usize,
    x1: usize,
    y1: usize,
    color: [u8; 4],
    opacity: f32,
) {
    let w = frame.width() as usize;
    let h = frame.height() as usize;
    let x0 = x0.min(w);
    let x1 = x1.min(w);
    let y0 = y0.min(h);
    let y1 = y1.min(h);
    let sa = (u16::from(color[3]) * (opacity.clamp(0.0, 1.0) * 255.0).round() as u16) / 255;
    if sa == 0 || x0 >= x1 || y0 >= y1 {
        return;
    }
    let inv = 255 - sa;
    let pixels = frame.rgba_mut().as_chunks_mut::<4>().0;
    for y in y0..y1 {
        let row = &mut pixels[y * w..(y + 1) * w];
        for px in &mut row[x0..x1] {
            px[0] = ((u16::from(color[0]) * sa + u16::from(px[0]) * inv) / 255) as u8;
            px[1] = ((u16::from(color[1]) * sa + u16::from(px[1]) * inv) / 255) as u8;
            px[2] = ((u16::from(color[2]) * sa + u16::from(px[2]) * inv) / 255) as u8;
        }
    }
}

/// Baked-in cinema optical frame: subtle matte bars + corner L-brackets.
fn draw_cinema_frame(frame: &mut Frame, opacity: f32) {
    let w = frame.width() as usize;
    let h = frame.height() as usize;
    let bar = (h / 11).max(2);
    let matte = [8, 9, 11, 235];
    fill_rect_blend(frame, 0, 0, w, bar, matte, opacity);
    fill_rect_blend(frame, 0, h.saturating_sub(bar), w, h, matte, opacity);

    let pad_x = (w / 24).max(8);
    let pad_y = bar + (h / 32).max(6);
    let arm = (w.min(h) / 18).max(12);
    let thick = (w.min(h) / 360).max(2);
    let mark = [238, 240, 244, 195];

    // Four optical corner brackets
    fill_rect_blend(
        frame,
        pad_x,
        pad_y,
        pad_x + arm,
        pad_y + thick,
        mark,
        opacity,
    );
    fill_rect_blend(
        frame,
        pad_x,
        pad_y,
        pad_x + thick,
        pad_y + arm,
        mark,
        opacity,
    );

    let rx = w.saturating_sub(pad_x);
    fill_rect_blend(
        frame,
        rx.saturating_sub(arm),
        pad_y,
        rx,
        pad_y + thick,
        mark,
        opacity,
    );
    fill_rect_blend(
        frame,
        rx.saturating_sub(thick),
        pad_y,
        rx,
        pad_y + arm,
        mark,
        opacity,
    );

    let by = h.saturating_sub(pad_y);
    fill_rect_blend(
        frame,
        pad_x,
        by.saturating_sub(thick),
        pad_x + arm,
        by,
        mark,
        opacity,
    );
    fill_rect_blend(
        frame,
        pad_x,
        by.saturating_sub(arm),
        pad_x + thick,
        by,
        mark,
        opacity,
    );

    fill_rect_blend(
        frame,
        rx.saturating_sub(arm),
        by.saturating_sub(thick),
        rx,
        by,
        mark,
        opacity,
    );
    fill_rect_blend(
        frame,
        rx.saturating_sub(thick),
        by.saturating_sub(arm),
        rx,
        by,
        mark,
        opacity,
    );
}

/// Baked-in instant-film border: warm paper frame with thick bottom chin.
fn draw_instant_border(frame: &mut Frame, opacity: f32) {
    let w = frame.width() as usize;
    let h = frame.height() as usize;
    let side = (w.min(h) / 22).max(6);
    let bottom = (h / 6).max(side * 2);
    let paper = [244, 241, 234, 255];
    let inner_line = [180, 176, 168, 160];

    fill_rect_blend(frame, 0, 0, w, side, paper, opacity);
    fill_rect_blend(frame, 0, h.saturating_sub(bottom), w, h, paper, opacity);
    fill_rect_blend(
        frame,
        0,
        side,
        side,
        h.saturating_sub(bottom),
        paper,
        opacity,
    );
    fill_rect_blend(
        frame,
        w.saturating_sub(side),
        side,
        w,
        h.saturating_sub(bottom),
        paper,
        opacity,
    );

    // Subtle inner paper edge
    let hairline = (w.min(h) / 480).max(1);
    fill_rect_blend(
        frame,
        side,
        side,
        w.saturating_sub(side),
        side + hairline,
        inner_line,
        opacity,
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alpha_blends_semi_transparent_sticker_onto_frame() {
        let mut frame =
            Frame::new(4, 4, [0, 0, 0, 255].repeat(16)).unwrap_or_else(|e| panic!("{e}"));
        let src = [200, 100, 50, 255].repeat(4); // 2x2 opaque
        alpha_blend_rgba(&mut frame, &src, 2, 2, 1, 1, 0.5);

        // Center pixel (1,1) blended ~50% with black
        let px = &frame.rgba()[(4 + 1) * 4..(4 + 2) * 4];
        assert!((px[0] as i32 - 100).abs() <= 2);
        assert!((px[1] as i32 - 50).abs() <= 2);
        // Corner pixel (0,0) untouched
        assert_eq!(&frame.rgba()[0..4], &[0, 0, 0, 255]);
    }
}
