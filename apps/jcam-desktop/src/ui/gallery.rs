use std::path::PathBuf;

use eframe::egui::{
    self, Align, Color32, CornerRadius, FontId, Layout, Margin, Pos2, Rect, Sense, Stroke,
    StrokeKind, UiBuilder, Vec2,
};

use super::theme;
use super::widgets;

pub const GALLERY_HEADER_HEIGHT: f32 = 38.0;
pub const GALLERY_STRIP_HEIGHT: f32 = 84.0;

pub struct GalleryEntry {
    pub path: PathBuf,
    pub thumb: Option<egui::TextureHandle>,
    pub thumb_failed: bool,
}

pub struct GalleryState<'a> {
    pub items: &'a [GalleryEntry],
    pub selected: usize,
    pub preview: Option<&'a egui::TextureHandle>,
    pub preview_dims: Option<(u32, u32)>,
}

#[derive(Default)]
pub struct GalleryActions {
    pub close: bool,
    pub select: Option<usize>,
    pub prev: bool,
    pub next: bool,
    pub delete_selected: bool,
    pub open_folder: bool,
}

pub fn show(ui: &mut egui::Ui, state: &GalleryState<'_>) -> GalleryActions {
    let mut actions = GalleryActions::default();

    show_header(ui, state, &mut actions);
    show_filmstrip(ui, state, &mut actions);
    show_stage(ui, state, &mut actions);

    actions
}

fn show_header(ui: &mut egui::Ui, state: &GalleryState<'_>, actions: &mut GalleryActions) {
    let header_frame = egui::Frame::new()
        .fill(theme::CHASSIS_SURFACE)
        .inner_margin(Margin::symmetric(14, 0));

    let resp = egui::Panel::top("jcam_gallery_header")
        .exact_size(GALLERY_HEADER_HEIGHT)
        .frame(header_frame)
        .show_separator_line(false)
        .show(ui, |ui| {
            let full = ui.max_rect();
            let center_half = 160.0;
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

            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(left_rect)
                    .layout(Layout::left_to_right(Align::Center)),
                |ui| {
                    if widgets::back_icon_button(ui).clicked() {
                        actions.close = true;
                    }
                    if !state.items.is_empty() {
                        let counter = format!("{} / {}", state.selected + 1, state.items.len());
                        ui.label(
                            egui::RichText::new(counter)
                                .font(FontId::monospace(11.5))
                                .color(theme::TEXT_MUTED),
                        );
                    }
                },
            );

            if let Some(entry) = state.items.get(state.selected) {
                let name = entry
                    .path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let title = match state.preview_dims {
                    Some((w, h)) => format!("{name}   {w}x{h}"),
                    None => name,
                };
                ui.scope_builder(
                    UiBuilder::new()
                        .max_rect(center_rect)
                        .layout(Layout::centered_and_justified(egui::Direction::LeftToRight)),
                    |ui| {
                        ui.label(
                            egui::RichText::new(title)
                                .font(FontId::monospace(11.5))
                                .color(theme::TEXT_PRIMARY),
                        );
                    },
                );
            }

            ui.scope_builder(
                UiBuilder::new()
                    .max_rect(right_rect)
                    .layout(Layout::right_to_left(Align::Center)),
                |ui| {
                    ui.spacing_mut().item_spacing.x = 4.0;
                    if !state.items.is_empty() && widgets::trash_icon_button(ui).clicked() {
                        actions.delete_selected = true;
                    }
                    if widgets::folder_icon_button(ui).clicked() {
                        actions.open_folder = true;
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
}

fn show_filmstrip(ui: &mut egui::Ui, state: &GalleryState<'_>, actions: &mut GalleryActions) {
    let strip_frame = egui::Frame::new()
        .fill(theme::CHASSIS_SURFACE)
        .inner_margin(Margin::symmetric(14, 10));

    let resp = egui::Panel::bottom("jcam_gallery_strip")
        .exact_size(GALLERY_STRIP_HEIGHT)
        .frame(strip_frame)
        .show_separator_line(false)
        .show(ui, |ui| {
            if state.items.is_empty() {
                ui.centered_and_justified(|ui| {
                    ui.label(
                        egui::RichText::new("Captured photos appear here")
                            .font(FontId::proportional(12.0))
                            .color(theme::TEXT_DIM),
                    );
                });
                return;
            }

            egui::ScrollArea::horizontal()
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    ui.horizontal_centered(|ui| {
                        ui.spacing_mut().item_spacing.x = 8.0;
                        for (idx, item) in state.items.iter().enumerate() {
                            let is_selected = idx == state.selected;
                            if filmstrip_thumb(ui, item.thumb.as_ref(), is_selected).clicked() {
                                actions.select = Some(idx);
                            }
                        }
                    });
                });
        });

    let rect = resp.response.rect;
    ui.painter().line_segment(
        [
            Pos2::new(rect.left(), rect.top()),
            Pos2::new(rect.right(), rect.top()),
        ],
        Stroke::new(1.0, theme::HAIRLINE),
    );
}

fn show_stage(ui: &mut egui::Ui, state: &GalleryState<'_>, actions: &mut GalleryActions) {
    let stage_frame = egui::Frame::new()
        .fill(theme::VIEWPORT_VOID)
        .inner_margin(Margin::same(16));

    egui::CentralPanel::default()
        .frame(stage_frame)
        .show(ui, |ui| {
            let avail = ui.available_rect_before_wrap();

            if state.items.is_empty() {
                let box_rect = Rect::from_center_size(avail.center(), Vec2::new(260.0, 140.0));
                widgets::draw_corner_brackets(
                    ui.painter(),
                    box_rect,
                    16.0,
                    Stroke::new(1.2, theme::HAIRLINE),
                );
                ui.scope_builder(egui::UiBuilder::new().max_rect(box_rect), |ui| {
                    ui.centered_and_justified(|ui| {
                        ui.label(
                            egui::RichText::new("No photos yet")
                                .font(FontId::proportional(13.0))
                                .color(theme::TEXT_MUTED),
                        );
                    });
                });
                return;
            }

            if let Some(tex) = state.preview {
                let tex_size = tex.resolution_vec2();
                let scale = (avail.width() / tex_size.x)
                    .min(avail.height() / tex_size.y)
                    .max(0.01);
                let img_rect = Rect::from_center_size(avail.center(), tex_size * scale);
                let uv = Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0));
                let painter = ui.painter();
                painter.image(tex.id(), img_rect, uv, Color32::WHITE);
                painter.rect_stroke(
                    img_rect,
                    CornerRadius::ZERO,
                    Stroke::new(1.0, theme::HAIRLINE),
                    StrokeKind::Inside,
                );
            }

            if state.items.len() > 1 {
                if state.selected > 0 {
                    let left_rect = Rect::from_center_size(
                        Pos2::new(avail.left() + 26.0, avail.center().y),
                        Vec2::splat(36.0),
                    );
                    ui.scope_builder(UiBuilder::new().max_rect(left_rect), |ui| {
                        if widgets::nav_arrow_button(ui, true).clicked() {
                            actions.prev = true;
                        }
                    });
                }
                if state.selected + 1 < state.items.len() {
                    let right_rect = Rect::from_center_size(
                        Pos2::new(avail.right() - 26.0, avail.center().y),
                        Vec2::splat(36.0),
                    );
                    ui.scope_builder(UiBuilder::new().max_rect(right_rect), |ui| {
                        if widgets::nav_arrow_button(ui, false).clicked() {
                            actions.next = true;
                        }
                    });
                }
            }
        });
}

fn filmstrip_thumb(
    ui: &mut egui::Ui,
    tex: Option<&egui::TextureHandle>,
    selected: bool,
) -> egui::Response {
    let size = Vec2::splat(58.0);
    let (rect, response) = ui.allocate_exact_size(size, Sense::click());

    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        painter.rect_filled(rect, CornerRadius::same(6), theme::VIEWPORT_VOID);

        if let Some(tex) = tex {
            let inner = rect.shrink(2.0);
            let uv = widgets::square_crop_uv(tex.resolution_vec2());
            painter.image(tex.id(), inner, uv, Color32::WHITE);
        } else {
            widgets::draw_corner_brackets(
                painter,
                rect.shrink(16.0),
                5.0,
                Stroke::new(1.0, theme::TEXT_DIM),
            );
        }

        let border = if selected {
            Stroke::new(2.0, theme::ACCENT_AMBER)
        } else if response.hovered() {
            Stroke::new(1.2, theme::TEXT_MUTED)
        } else {
            Stroke::new(1.0, theme::HAIRLINE)
        };
        painter.rect_stroke(rect, CornerRadius::same(6), border, StrokeKind::Inside);
    }

    response.on_hover_cursor(egui::CursorIcon::PointingHand)
}
