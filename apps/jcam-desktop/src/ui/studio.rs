use std::path::PathBuf;

use eframe::egui::{
    self, Color32, CornerRadius, FontId, Margin, Pos2, Sense, Stroke, StrokeKind, Ui, Vec2,
};
use jcam_effects::{
    BuiltinOverlay, ColorParams, ColorPreset, OverlayAsset, OverlayConfig, OverlayFit,
    OverlaySource,
};

use super::theme;
use super::widgets;

pub const STUDIO_PANEL_WIDTH: f32 = 276.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum StudioTab {
    #[default]
    Filter,
    Overlay,
}

pub struct StudioState<'a> {
    pub tab: &'a mut StudioTab,
    pub color_presets: &'a [ColorPreset],
    pub active_color_name: &'a str,
    pub active_custom_path: Option<&'a PathBuf>,
    pub color_params: &'a mut ColorParams,
    pub filter_name_draft: &'a mut String,
    pub overlay_config: &'a mut OverlayConfig,
    pub overlay_assets: &'a [OverlayAsset],
    pub overlay_name_draft: &'a mut String,
}

#[derive(Default)]
pub struct StudioActions {
    pub close: bool,
    pub select_color_preset: Option<usize>,
    pub reset_color: bool,
    pub save_color_preset: bool,
    pub delete_color_preset: Option<PathBuf>,
    pub select_overlay_source: Option<OverlaySource>,
    pub load_overlay_asset: Option<PathBuf>,
    pub save_overlay_preset: bool,
    pub rescan_overlays: bool,
    pub open_overlays_dir: bool,
}

pub fn show(ui: &mut Ui, state: &mut StudioState<'_>) -> StudioActions {
    let mut actions = StudioActions::default();

    let panel_frame = egui::Frame::new()
        .fill(theme::CHASSIS_SURFACE)
        .inner_margin(Margin::symmetric(14, 12));

    let resp = egui::Panel::right("jcam_studio_drawer")
        .exact_size(STUDIO_PANEL_WIDTH)
        .frame(panel_frame)
        .show_separator_line(false)
        .show(ui, |ui| {
            // Header tabs: Filter icon | Overlay icon + close icon
            ui.horizontal(|ui| {
                if widgets::filter_tab_icon(ui, *state.tab == StudioTab::Filter).clicked() {
                    *state.tab = StudioTab::Filter;
                }
                ui.add_space(4.0);
                if widgets::overlay_tab_icon(ui, *state.tab == StudioTab::Overlay).clicked() {
                    *state.tab = StudioTab::Overlay;
                }

                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if widgets::close_icon_button(ui).clicked() {
                        actions.close = true;
                    }
                });
            });

            ui.add_space(8.0);
            draw_divider(ui);
            ui.add_space(10.0);

            egui::ScrollArea::vertical()
                .auto_shrink([false, false])
                .show(ui, |ui| match *state.tab {
                    StudioTab::Filter => show_filter_tab(ui, state, &mut actions),
                    StudioTab::Overlay => show_overlay_tab(ui, state, &mut actions),
                });
        });

    let rect = resp.response.rect;
    ui.painter().line_segment(
        [
            Pos2::new(rect.left(), rect.top()),
            Pos2::new(rect.left(), rect.bottom()),
        ],
        Stroke::new(1.0, theme::HAIRLINE),
    );

    actions
}

fn show_filter_tab(ui: &mut Ui, state: &mut StudioState<'_>, actions: &mut StudioActions) {
    section_header(ui, "PRESETS");
    ui.add_space(6.0);

    let avail_w = ui.available_width();
    let chip_w = (avail_w - 6.0) * 0.5;
    egui::Grid::new("jcam_filter_presets")
        .num_columns(2)
        .spacing(Vec2::new(6.0, 6.0))
        .show(ui, |ui| {
            for (idx, preset) in state.color_presets.iter().enumerate() {
                let selected = preset.name == state.active_color_name;
                if preset_tile(ui, &preset.name, chip_w, selected).clicked() {
                    actions.select_color_preset = Some(idx);
                }
                if idx % 2 == 1 {
                    ui.end_row();
                }
            }
        });

    ui.add_space(14.0);
    ui.horizontal(|ui| {
        section_header(ui, "GRADE");
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if small_action_btn(ui, "Reset").clicked() {
                actions.reset_color = true;
            }
        });
    });
    ui.add_space(6.0);

    grade_slider(
        ui,
        "Exposure",
        &mut state.color_params.exposure,
        -1.0..=1.0,
        0.0,
    );
    grade_slider(
        ui,
        "Contrast",
        &mut state.color_params.contrast,
        -0.7..=1.0,
        0.0,
    );
    grade_slider(
        ui,
        "Saturation",
        &mut state.color_params.saturation,
        -1.0..=1.0,
        0.0,
    );
    grade_slider(
        ui,
        "Warmth",
        &mut state.color_params.temperature,
        -1.0..=1.0,
        0.0,
    );
    grade_slider(ui, "Tint", &mut state.color_params.tint, -1.0..=1.0, 0.0);
    grade_slider(ui, "Fade", &mut state.color_params.fade, 0.0..=1.0, 0.0);
    grade_slider(
        ui,
        "Vignette",
        &mut state.color_params.vignette,
        0.0..=1.0,
        0.0,
    );
    grade_slider(ui, "Grain", &mut state.color_params.grain, 0.0..=1.0, 0.0);

    ui.add_space(14.0);
    draw_divider(ui);
    ui.add_space(10.0);

    section_header(ui, "SAVE CUSTOM FILTER");
    ui.add_space(6.0);
    ui.horizontal(|ui| {
        let input_w = (ui.available_width() - 56.0).max(80.0);
        ui.add(
            egui::TextEdit::singleline(state.filter_name_draft)
                .desired_width(input_w)
                .hint_text("Filter name"),
        );
        if accent_save_btn(ui, "Save").clicked() {
            actions.save_color_preset = true;
        }
    });

    if let Some(custom_path) = state.active_custom_path {
        ui.add_space(6.0);
        if small_action_btn(ui, "Delete Selected Preset").clicked() {
            actions.delete_color_preset = Some(custom_path.clone());
        }
    }
}

fn show_overlay_tab(ui: &mut Ui, state: &mut StudioState<'_>, actions: &mut StudioActions) {
    section_header(ui, "BUILT-IN");
    ui.add_space(6.0);

    let avail_w = ui.available_width();
    let chip_w = (avail_w - 6.0) * 0.5;
    egui::Grid::new("jcam_builtin_overlays")
        .num_columns(2)
        .spacing(Vec2::new(6.0, 6.0))
        .show(ui, |ui| {
            let is_none = state.overlay_config.source == OverlaySource::None;
            if preset_tile(ui, "None", chip_w, is_none).clicked() {
                actions.select_overlay_source = Some(OverlaySource::None);
            }
            let is_cinema =
                state.overlay_config.source == OverlaySource::Builtin(BuiltinOverlay::CinemaFrame);
            if preset_tile(ui, BuiltinOverlay::CinemaFrame.label(), chip_w, is_cinema).clicked() {
                actions.select_overlay_source =
                    Some(OverlaySource::Builtin(BuiltinOverlay::CinemaFrame));
            }
            ui.end_row();

            let is_instant = state.overlay_config.source
                == OverlaySource::Builtin(BuiltinOverlay::InstantBorder);
            if preset_tile(
                ui,
                BuiltinOverlay::InstantBorder.label(),
                chip_w,
                is_instant,
            )
            .clicked()
            {
                actions.select_overlay_source =
                    Some(OverlaySource::Builtin(BuiltinOverlay::InstantBorder));
            }
        });

    ui.add_space(14.0);
    ui.horizontal(|ui| {
        section_header(ui, "CUSTOM PNG / PRESETS");
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if widgets::refresh_icon_button(ui).clicked() {
                actions.rescan_overlays = true;
            }
            if widgets::folder_icon_button(ui).clicked() {
                actions.open_overlays_dir = true;
            }
        });
    });
    ui.add_space(6.0);

    if state.overlay_assets.is_empty() {
        ui.label(
            egui::RichText::new("Drop transparent .png files in overlays/")
                .font(FontId::proportional(11.5))
                .color(theme::TEXT_DIM),
        );
    } else {
        for asset in state.overlay_assets {
            let selected = match &state.overlay_config.source {
                OverlaySource::Png(p) => p == &asset.path,
                _ => false,
            };
            let suffix = if asset.is_preset_json {
                " (preset)"
            } else {
                ""
            };
            let label = format!("{}{suffix}", asset.name);
            if preset_tile(ui, &label, avail_w, selected).clicked() {
                actions.load_overlay_asset = Some(asset.path.clone());
            }
            ui.add_space(4.0);
        }
    }

    if state.overlay_config.source != OverlaySource::None {
        ui.add_space(14.0);
        draw_divider(ui);
        ui.add_space(10.0);

        section_header(ui, "TRANSFORM");
        ui.add_space(6.0);
        grade_slider(
            ui,
            "Opacity",
            &mut state.overlay_config.opacity,
            0.0..=1.0,
            1.0,
        );

        if matches!(state.overlay_config.source, OverlaySource::Png(_)) {
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                let half = (avail_w - 6.0) * 0.5;
                if preset_tile(
                    ui,
                    "Full Frame",
                    half,
                    state.overlay_config.fit == OverlayFit::Stretch,
                )
                .clicked()
                {
                    state.overlay_config.fit = OverlayFit::Stretch;
                }
                if preset_tile(
                    ui,
                    "Sticker",
                    half,
                    state.overlay_config.fit == OverlayFit::Sticker,
                )
                .clicked()
                {
                    state.overlay_config.fit = OverlayFit::Sticker;
                }
            });

            if state.overlay_config.fit == OverlayFit::Sticker {
                ui.add_space(6.0);
                grade_slider(
                    ui,
                    "Scale",
                    &mut state.overlay_config.scale,
                    0.12..=1.4,
                    0.38,
                );
                grade_slider(
                    ui,
                    "Pos X",
                    &mut state.overlay_config.offset_x,
                    -1.0..=1.0,
                    0.0,
                );
                grade_slider(
                    ui,
                    "Pos Y",
                    &mut state.overlay_config.offset_y,
                    -1.0..=1.0,
                    0.0,
                );
            }
        }

        ui.add_space(12.0);
        section_header(ui, "SAVE OVERLAY PRESET");
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            let input_w = (ui.available_width() - 56.0).max(80.0);
            ui.add(
                egui::TextEdit::singleline(state.overlay_name_draft)
                    .desired_width(input_w)
                    .hint_text("Overlay name"),
            );
            if accent_save_btn(ui, "Save").clicked() {
                actions.save_overlay_preset = true;
            }
        });
    }
}

fn section_header(ui: &mut Ui, title: &str) {
    ui.label(
        egui::RichText::new(title)
            .font(FontId::monospace(10.0))
            .color(theme::TEXT_DIM),
    );
}

fn draw_divider(ui: &mut Ui) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 1.0), Sense::hover());
    ui.painter().line_segment(
        [
            Pos2::new(rect.left(), rect.center().y),
            Pos2::new(rect.right(), rect.center().y),
        ],
        Stroke::new(1.0, theme::HAIRLINE),
    );
}

fn preset_tile(ui: &mut Ui, label: &str, width: f32, selected: bool) -> egui::Response {
    let (rect, resp) = ui.allocate_exact_size(Vec2::new(width, 28.0), Sense::click());
    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let bg = if selected {
            Color32::from_rgba_unmultiplied(245, 166, 35, 22)
        } else if resp.hovered() {
            theme::CONTROL_HOVER
        } else {
            Color32::from_rgb(20, 22, 27)
        };
        painter.rect_filled(rect, CornerRadius::same(6), bg);
        if selected {
            painter.rect_stroke(
                rect,
                CornerRadius::same(6),
                Stroke::new(1.0, theme::ACCENT_AMBER),
                StrokeKind::Inside,
            );
        }
        let fg = if selected {
            theme::ACCENT_AMBER
        } else if resp.hovered() {
            theme::TEXT_PRIMARY
        } else {
            theme::TEXT_MUTED
        };
        painter.text(
            rect.center(),
            egui::Align2::CENTER_CENTER,
            label,
            FontId::proportional(11.5),
            fg,
        );
    }
    resp.on_hover_cursor(egui::CursorIcon::PointingHand)
}

fn grade_slider(
    ui: &mut Ui,
    label: &str,
    value: &mut f32,
    range: std::ops::RangeInclusive<f32>,
    default_val: f32,
) {
    let is_modified = (*value - default_val).abs() > 1e-3;
    ui.horizontal(|ui| {
        ui.label(
            egui::RichText::new(label)
                .font(FontId::proportional(11.5))
                .color(if is_modified {
                    theme::TEXT_PRIMARY
                } else {
                    theme::TEXT_MUTED
                }),
        );
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let text = if *range.start() < 0.0 {
                format!("{value:+.2}")
            } else {
                format!("{:.0}%", *value * 100.0)
            };
            ui.label(
                egui::RichText::new(text)
                    .font(FontId::monospace(10.5))
                    .color(if is_modified {
                        theme::ACCENT_AMBER
                    } else {
                        theme::TEXT_DIM
                    }),
            );
        });
    });
    widgets::precision_slider(ui, value, range, default_val);
    ui.add_space(4.0);
}

fn small_action_btn(ui: &mut Ui, label: &str) -> egui::Response {
    ui.add(
        egui::Button::new(
            egui::RichText::new(label)
                .font(FontId::proportional(11.0))
                .color(theme::TEXT_MUTED),
        )
        .fill(Color32::TRANSPARENT)
        .stroke(Stroke::NONE),
    )
    .on_hover_cursor(egui::CursorIcon::PointingHand)
}

fn accent_save_btn(ui: &mut Ui, label: &str) -> egui::Response {
    ui.add(
        egui::Button::new(
            egui::RichText::new(label)
                .font(FontId::proportional(11.5))
                .color(theme::ACCENT_AMBER),
        )
        .fill(Color32::from_rgba_unmultiplied(245, 166, 35, 22))
        .stroke(Stroke::new(1.0, theme::ACCENT_AMBER))
        .corner_radius(CornerRadius::same(6)),
    )
    .on_hover_cursor(egui::CursorIcon::PointingHand)
}
