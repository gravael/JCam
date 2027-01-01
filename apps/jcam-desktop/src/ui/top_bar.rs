use std::time::Duration;

use eframe::egui::{self, Align, FontId, Layout, Margin, Pos2, Rect, Stroke, UiBuilder, Vec2};
use jcam_capture::CameraDevice;

use super::format_timecode;
use super::theme;
use super::widgets;

pub const TOP_BAR_HEIGHT: f32 = 38.0;

pub struct TopBarState<'a> {
    pub devices: &'a [CameraDevice],
    pub selected_device: Option<usize>,
    pub resolution: Option<(u32, u32)>,
    pub measured_fps: f32,
    pub recording_elapsed: Option<Duration>,
    pub effects_count: usize,
}

#[derive(Default)]
pub struct TopBarActions {
    pub switch_device: Option<usize>,
    pub refresh_devices: bool,
}

pub fn show(ui: &mut egui::Ui, state: &TopBarState<'_>) -> TopBarActions {
    let mut actions = TopBarActions::default();

    let bar_frame = egui::Frame::new()
        .fill(theme::CHASSIS_SURFACE)
        .inner_margin(Margin::symmetric(14, 0));

    let resp = egui::Panel::top("jcam_top_hud")
        .exact_size(TOP_BAR_HEIGHT)
        .frame(bar_frame)
        .show_separator_line(false)
        .show(ui, |ui| {
            let full = ui.max_rect();
            let center_half = 64.0;
            let left_rect = Rect::from_min_max(
                full.left_top(),
                Pos2::new(
                    (full.center().x - center_half).max(full.left()),
                    full.bottom(),
                ),
            );
            let center_rect =
                Rect::from_center_size(full.center(), Vec2::new(center_half * 2.0, full.height()));
            let right_rect = Rect::from_min_max(
                Pos2::new(
                    (full.center().x + center_half).min(full.right()),
                    full.top(),
                ),
                full.right_bottom(),
            );

            // Left: borderless camera picker + circular rescan icon
            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(left_rect)
                    .layout(Layout::left_to_right(Align::Center)),
                |ui| {
                    let selected_label = state
                        .selected_device
                        .and_then(|i| state.devices.get(i))
                        .map_or_else(|| "No camera".to_owned(), CameraDevice::label);

                    egui::ComboBox::from_id_salt("jcam_camera_select")
                        .width(240.0)
                        .selected_text(
                            egui::RichText::new(selected_label)
                                .font(FontId::proportional(12.5))
                                .color(theme::TEXT_PRIMARY),
                        )
                        .show_ui(ui, |ui| {
                            for (idx, dev) in state.devices.iter().enumerate() {
                                let is_selected = state.selected_device == Some(idx);
                                if ui.selectable_label(is_selected, dev.label()).clicked()
                                    && !is_selected
                                {
                                    actions.switch_device = Some(idx);
                                }
                            }
                        });

                    if widgets::refresh_icon_button(ui).clicked() {
                        actions.refresh_devices = true;
                    }
                },
            );

            // Center: live recording tally centered above the lens (strictly when recording)
            if let Some(elapsed) = state.recording_elapsed {
                ui.scope_builder(
                    UiBuilder::new()
                        .max_rect(center_rect)
                        .layout(Layout::centered_and_justified(egui::Direction::LeftToRight)),
                    |ui| {
                        widgets::recording_tally(ui, &format_timecode(elapsed));
                    },
                );
            }

            // Right: clean tabular optical telemetry
            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(right_rect)
                    .layout(Layout::right_to_left(Align::Center)),
                |ui| {
                    ui.spacing_mut().item_spacing.x = 10.0;
                    if let Some((w, h)) = state.resolution {
                        ui.label(
                            egui::RichText::new(format!("{:.1} FPS", state.measured_fps))
                                .font(FontId::monospace(11.5))
                                .color(theme::TEXT_PRIMARY),
                        );
                        ui.label(
                            egui::RichText::new(format!("{w}x{h}"))
                                .font(FontId::monospace(11.5))
                                .color(theme::TEXT_MUTED),
                        );
                    }

                    if state.effects_count > 0 {
                        ui.label(
                            egui::RichText::new(format!("FX {}", state.effects_count))
                                .font(FontId::monospace(11.0))
                                .color(theme::ACCENT_AMBER),
                        );
                    }
                },
            );
        });

    let rect = resp.response.rect;
    ui.painter().line_segment(
        [
            Pos2::new(rect.left(), rect.bottom()),
            Pos2::new(rect.right(), rect.bottom()),
        ],
        Stroke::new(1.0, theme::HAIRLINE),
    );

    actions
}
