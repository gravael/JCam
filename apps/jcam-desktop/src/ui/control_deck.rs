use eframe::egui::{self, Align, Layout, Margin, Pos2, Rect, Stroke, UiBuilder, Vec2};
use jcam_core::AspectRatio;

use super::theme;
use super::widgets;
use super::{CaptureMode, GuideOverlay};

pub const CONTROL_DECK_HEIGHT: f32 = 96.0;

pub struct ControlDeckState<'a> {
    pub mode: CaptureMode,
    pub is_recording: bool,
    pub has_frame: bool,
    pub aspect_ratio: AspectRatio,
    pub mirror_preview: bool,
    pub guide: GuideOverlay,
    pub studio_active: bool,
    pub last_thumb: Option<&'a egui::TextureHandle>,
    pub capture_count: usize,
}

#[derive(Default)]
pub struct ControlDeckActions {
    pub trigger_shutter: bool,
    pub new_mode: Option<CaptureMode>,
    pub cycle_aspect_ratio: bool,
    pub toggle_mirror: bool,
    pub cycle_guide: bool,
    pub toggle_studio: bool,
    pub enter_clean_hud: bool,
    pub open_gallery: bool,
}

pub fn show(ui: &mut egui::Ui, state: &ControlDeckState<'_>) -> ControlDeckActions {
    let mut actions = ControlDeckActions::default();

    let deck_frame = egui::Frame::new()
        .fill(theme::CHASSIS_SURFACE)
        .inner_margin(Margin::symmetric(20, 8));

    let resp = egui::Panel::bottom("jcam_control_deck")
        .exact_size(CONTROL_DECK_HEIGHT)
        .frame(deck_frame)
        .show_separator_line(false)
        .show(ui, |ui| {
            let full = ui.max_rect();
            let center_half = 84.0;
            let left_max_x = (full.center().x - center_half).max(full.left());
            let right_min_x = (full.center().x + center_half).min(full.right());

            let left_rect =
                Rect::from_min_max(full.left_top(), Pos2::new(left_max_x, full.bottom()));
            let center_rect =
                Rect::from_center_size(full.center(), Vec2::new(center_half * 2.0, full.height()));
            let right_rect =
                Rect::from_min_max(Pos2::new(right_min_x, full.top()), full.right_bottom());

            // Left: tactile last-capture thumbnail (click opens in-app gallery)
            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(left_rect)
                    .layout(Layout::left_to_right(Align::Center)),
                |ui| {
                    if widgets::last_capture_thumb(ui, state.last_thumb, state.capture_count)
                        .clicked()
                    {
                        actions.open_gallery = true;
                    }
                },
            );

            // Center: minimal PHOTO / VIDEO selector + hardware shutter release
            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(center_rect)
                    .layout(Layout::top_down(Align::Center)),
                |ui| {
                    let mut current_mode = state.mode;
                    widgets::mode_switcher(ui, &mut current_mode, state.is_recording);
                    if current_mode != state.mode {
                        actions.new_mode = Some(current_mode);
                    }

                    ui.add_space(6.0);

                    let enabled = state.has_frame || state.is_recording;
                    if widgets::shutter_button(ui, state.mode, state.is_recording, enabled)
                        .clicked()
                        && enabled
                    {
                        actions.trigger_shutter = true;
                    }
                },
            );

            // Right: optical tools, zero clutter text
            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(right_rect)
                    .layout(Layout::right_to_left(Align::Center)),
                |ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;
                    if widgets::clean_hud_icon_button(ui).clicked() {
                        actions.enter_clean_hud = true;
                    }
                    if widgets::guide_icon_button(ui, state.guide).clicked() {
                        actions.cycle_guide = true;
                    }
                    if widgets::mirror_icon_button(ui, state.mirror_preview).clicked() {
                        actions.toggle_mirror = true;
                    }
                    if widgets::aspect_ratio_button(ui, state.aspect_ratio, state.is_recording)
                        .clicked()
                        && !state.is_recording
                    {
                        actions.cycle_aspect_ratio = true;
                    }
                    if widgets::studio_icon_button(ui, state.studio_active).clicked() {
                        actions.toggle_studio = true;
                    }
                },
            );
        });

    let rect = resp.response.rect;
    ui.painter().line_segment(
        [
            Pos2::new(rect.left(), rect.top()),
            Pos2::new(rect.right(), rect.top()),
        ],
        Stroke::new(1.0, theme::HAIRLINE),
    );

    actions
}
