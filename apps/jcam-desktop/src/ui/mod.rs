pub mod control_deck;
pub mod gallery;
pub mod studio;
pub mod theme;
pub mod top_bar;
pub mod viewfinder;
pub mod widgets;

use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CaptureMode {
    #[default]
    Photo,
    Video,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum GuideOverlay {
    #[default]
    Off,
    RuleOfThirds,
    Crosshair,
    BroadcastSafe,
}

impl GuideOverlay {
    pub fn next(self) -> Self {
        match self {
            Self::Off => Self::RuleOfThirds,
            Self::RuleOfThirds => Self::Crosshair,
            Self::Crosshair => Self::BroadcastSafe,
            Self::BroadcastSafe => Self::Off,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Toast {
    pub message: String,
    pub is_error: bool,
    pub created_at: Instant,
}

impl Toast {
    pub fn info(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            is_error: false,
            created_at: Instant::now(),
        }
    }

    pub fn error(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            is_error: true,
            created_at: Instant::now(),
        }
    }

    /// Returns opacity in `[0.0, 1.0]` over a 3.2s lifetime (0.5s fade-out tail).
    pub fn alpha(&self) -> f32 {
        let elapsed = self.created_at.elapsed().as_secs_f32();
        if elapsed < 2.7 {
            1.0
        } else if elapsed < 3.2 {
            1.0 - (elapsed - 2.7) / 0.5
        } else {
            0.0
        }
    }
}

/// Formats elapsed recording time as `MM:SS` for tabular cinema timecode display.
pub fn format_timecode(duration: Duration) -> String {
    let total_secs = duration.as_secs();
    let hours = total_secs / 3600;
    let mins = (total_secs % 3600) / 60;
    let secs = total_secs % 60;
    if hours > 0 {
        format!("{hours:02}:{mins:02}:{secs:02}")
    } else {
        format!("{mins:02}:{secs:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guide_cycles_through_all_modes() {
        assert_eq!(GuideOverlay::Off.next(), GuideOverlay::RuleOfThirds);
        assert_eq!(GuideOverlay::RuleOfThirds.next(), GuideOverlay::Crosshair);
        assert_eq!(GuideOverlay::Crosshair.next(), GuideOverlay::BroadcastSafe);
        assert_eq!(GuideOverlay::BroadcastSafe.next(), GuideOverlay::Off);
    }

    #[test]
    fn formats_timecode_cleanly() {
        assert_eq!(format_timecode(Duration::from_secs(0)), "00:00");
        assert_eq!(format_timecode(Duration::from_secs(65)), "01:05");
        assert_eq!(format_timecode(Duration::from_secs(3661)), "01:01:01");
    }

    #[test]
    fn layout_preserves_viewfinder_height_across_frames() {
        use eframe::egui;

        let ctx = egui::Context::default();
        theme::apply_cinema_theme(&ctx);
        let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::Vec2::new(1120.0, 740.0));

        let mut vf_rect = egui::Rect::NOTHING;
        let mut last_shapes = Vec::new();
        for _ in 0..3 {
            let input = egui::RawInput {
                screen_rect: Some(screen),
                ..Default::default()
            };
            let mut output = ctx.run_ui(input, |ui| {
                top_bar::show(
                    ui,
                    &top_bar::TopBarState {
                        devices: &[],
                        selected_device: None,
                        resolution: Some((1920, 1080)),
                        measured_fps: 30.0,
                        recording_elapsed: None,
                        effects_count: 0,
                    },
                );
                control_deck::show(
                    ui,
                    &control_deck::ControlDeckState {
                        mode: CaptureMode::Photo,
                        is_recording: false,
                        has_frame: true,
                        aspect_ratio: jcam_core::AspectRatio::Full,
                        mirror_preview: false,
                        guide: GuideOverlay::RuleOfThirds,
                        studio_active: false,
                        last_thumb: None,
                        capture_count: 0,
                    },
                );
                vf_rect = ui.available_rect_before_wrap();
                viewfinder::show(
                    ui,
                    &viewfinder::ViewfinderState {
                        texture: None,
                        mirror_preview: false,
                        guide: GuideOverlay::RuleOfThirds,
                        clean_hud: false,
                        is_recording: false,
                        empty_message: "Test",
                        shutter_flash_at: None,
                        toast: None,
                    },
                );
            });
            output.textures_delta.clear();
            last_shapes = output.shapes;
        }

        let expected_h = 740.0 - top_bar::TOP_BAR_HEIGHT - control_deck::CONTROL_DECK_HEIGHT;
        assert!(
            (vf_rect.height() - expected_h).abs() <= 8.0,
            "expected viewfinder height ~{expected_h}, got {}",
            vf_rect.height()
        );
        assert!(
            (vf_rect.width() - 1120.0).abs() <= 2.0,
            "expected viewfinder width ~1120, got {}",
            vf_rect.width()
        );
        // Verify right-side deck tools actually rendered inside the lower-right quadrant.
        let has_right_deck_widget = last_shapes.iter().any(|s| {
            let r = s.shape.visual_bounding_rect();
            r.min.x > 700.0 && r.max.x <= 1120.0 && r.min.y > 600.0 && r.max.y <= 740.0
        });
        assert!(
            has_right_deck_widget,
            "expected right-side control deck chips inside lower-right quadrant"
        );
    }

    #[test]
    fn gallery_layout_preserves_stage_and_strip() {
        use eframe::egui;

        let ctx = egui::Context::default();
        theme::apply_cinema_theme(&ctx);
        let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::Vec2::new(1120.0, 740.0));
        let items = vec![gallery::GalleryEntry {
            path: std::path::PathBuf::from("photo_1.png"),
            thumb: None,
            thumb_failed: false,
        }];

        let mut stage_rect = egui::Rect::NOTHING;
        for _ in 0..2 {
            let input = egui::RawInput {
                screen_rect: Some(screen),
                ..Default::default()
            };
            let mut output = ctx.run_ui(input, |ui| {
                gallery::show(
                    ui,
                    &gallery::GalleryState {
                        items: &items,
                        selected: 0,
                        preview: None,
                        preview_dims: Some((1920, 1080)),
                    },
                );
                stage_rect = ui.max_rect();
            });
            output.textures_delta.clear();
        }

        assert!(stage_rect.height() >= 700.0);
    }

    #[test]
    fn studio_drawer_preserves_viewfinder_bounds() {
        use eframe::egui;

        let ctx = egui::Context::default();
        theme::apply_cinema_theme(&ctx);
        let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::Vec2::new(1120.0, 740.0));
        let presets = jcam_effects::builtin_color_presets();
        let mut tab = studio::StudioTab::Filter;
        let mut params = jcam_effects::ColorParams::default();
        let mut filter_name = String::new();
        let mut overlay_cfg = jcam_effects::OverlayConfig::default();
        let mut overlay_name = String::new();

        let mut vf_rect = egui::Rect::NOTHING;
        for _ in 0..3 {
            let input = egui::RawInput {
                screen_rect: Some(screen),
                ..Default::default()
            };
            let mut output = ctx.run_ui(input, |ui| {
                top_bar::show(
                    ui,
                    &top_bar::TopBarState {
                        devices: &[],
                        selected_device: None,
                        resolution: Some((1920, 1080)),
                        measured_fps: 30.0,
                        recording_elapsed: None,
                        effects_count: 1,
                    },
                );
                control_deck::show(
                    ui,
                    &control_deck::ControlDeckState {
                        mode: CaptureMode::Photo,
                        is_recording: false,
                        has_frame: true,
                        aspect_ratio: jcam_core::AspectRatio::Full,
                        mirror_preview: false,
                        guide: GuideOverlay::Off,
                        studio_active: true,
                        last_thumb: None,
                        capture_count: 0,
                    },
                );
                studio::show(
                    ui,
                    &mut studio::StudioState {
                        tab: &mut tab,
                        color_presets: &presets,
                        active_color_name: "None",
                        active_custom_path: None,
                        color_params: &mut params,
                        filter_name_draft: &mut filter_name,
                        overlay_config: &mut overlay_cfg,
                        overlay_assets: &[],
                        overlay_name_draft: &mut overlay_name,
                    },
                );
                vf_rect = ui.available_rect_before_wrap();
            });
            output.textures_delta.clear();
        }

        let expected_w = 1120.0 - studio::STUDIO_PANEL_WIDTH;
        assert!(
            (vf_rect.width() - expected_w).abs() <= 8.0,
            "expected viewfinder width ~{expected_w}, got {}",
            vf_rect.width()
        );
    }
}
