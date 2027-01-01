use std::time::Instant;

use eframe::egui::{
    self, Align2, Color32, CornerRadius, FontId, Margin, Pos2, Rect, Stroke, StrokeKind, Vec2,
};

use super::theme;
use super::widgets;
use super::{GuideOverlay, Toast};

pub struct ViewfinderState<'a> {
    pub texture: Option<&'a egui::TextureHandle>,
    pub mirror_preview: bool,
    pub guide: GuideOverlay,
    pub clean_hud: bool,
    pub is_recording: bool,
    pub empty_message: &'a str,
    pub shutter_flash_at: Option<Instant>,
    pub toast: Option<&'a Toast>,
}

#[derive(Default)]
pub struct ViewfinderActions {
    pub rescan_clicked: bool,
    pub exit_clean_hud: bool,
}

pub fn show(ui: &mut egui::Ui, state: &ViewfinderState<'_>) -> ViewfinderActions {
    let mut actions = ViewfinderActions::default();

    let pad = if state.clean_hud { 0 } else { 8 };
    let frame = egui::Frame::new()
        .fill(theme::VIEWPORT_VOID)
        .inner_margin(Margin::same(pad));

    egui::CentralPanel::default().frame(frame).show(ui, |ui| {
        let avail_rect = ui.available_rect_before_wrap();

        if let Some(tex) = state.texture {
            let tex_size = tex.resolution_vec2();
            let scale = (avail_rect.width() / tex_size.x)
                .min(avail_rect.height() / tex_size.y)
                .max(0.01);
            let img_size = tex_size * scale;
            let img_rect = Rect::from_center_size(avail_rect.center(), img_size);

            let uv = if state.mirror_preview {
                Rect::from_min_max(Pos2::new(1.0, 0.0), Pos2::new(0.0, 1.0))
            } else {
                Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0))
            };

            let painter = ui.painter();
            painter.image(tex.id(), img_rect, uv, Color32::WHITE);

            draw_guide_overlay(painter, img_rect, state.guide);

            let frame_stroke = if state.is_recording {
                Stroke::new(2.0, theme::TALLY_RED)
            } else {
                Stroke::new(1.0, theme::HAIRLINE)
            };
            painter.rect_stroke(
                img_rect,
                CornerRadius::ZERO,
                frame_stroke,
                StrokeKind::Inside,
            );

            if let Some(flash_at) = state.shutter_flash_at {
                let elapsed = flash_at.elapsed().as_secs_f32();
                if elapsed < 0.14 {
                    let alpha = ((1.0 - elapsed / 0.14) * 210.0) as u8;
                    painter.rect_filled(
                        img_rect,
                        CornerRadius::ZERO,
                        Color32::from_rgba_unmultiplied(255, 255, 255, alpha),
                    );
                    ui.ctx().request_repaint();
                }
            }
        } else {
            draw_empty_viewfinder(ui, avail_rect, state.empty_message, &mut actions);
        }

        if state.clean_hud {
            let chip_pos = Pos2::new(avail_rect.right() - 12.0, avail_rect.top() + 12.0);
            egui::Area::new(egui::Id::unique("jcam_clean_hud_exit"))
                .fixed_pos(chip_pos)
                .pivot(Align2::RIGHT_TOP)
                .show(ui.ctx(), |ui| {
                    egui::Frame::new()
                        .fill(Color32::from_rgba_unmultiplied(13, 14, 17, 190))
                        .corner_radius(CornerRadius::same(theme::RADIUS_MD))
                        .show(ui, |ui| {
                            if widgets::clean_hud_icon_button(ui).clicked() {
                                actions.exit_clean_hud = true;
                            }
                        });
                });
        }

        if let Some(toast) = state.toast {
            let alpha = toast.alpha();
            if alpha > 0.01 {
                draw_toast(ui.ctx(), avail_rect, toast, alpha);
                ui.ctx().request_repaint();
            }
        }
    });

    actions
}

fn draw_guide_overlay(painter: &egui::Painter, rect: Rect, guide: GuideOverlay) {
    let shadow = Stroke::new(2.0, Color32::from_rgba_unmultiplied(0, 0, 0, 90));
    let line = Stroke::new(1.0, Color32::from_rgba_unmultiplied(255, 255, 255, 130));

    match guide {
        GuideOverlay::Off => {}
        GuideOverlay::RuleOfThirds => {
            for i in 1..=2 {
                let t = i as f32 / 3.0;
                let x = rect.left() + rect.width() * t;
                let y = rect.top() + rect.height() * t;
                let v_seg = [Pos2::new(x, rect.top()), Pos2::new(x, rect.bottom())];
                let h_seg = [Pos2::new(rect.left(), y), Pos2::new(rect.right(), y)];
                painter.line_segment(v_seg, shadow);
                painter.line_segment(v_seg, line);
                painter.line_segment(h_seg, shadow);
                painter.line_segment(h_seg, line);
            }
        }
        GuideOverlay::Crosshair => {
            let c = rect.center();
            let arm = 18.0;
            let h_seg = [Pos2::new(c.x - arm, c.y), Pos2::new(c.x + arm, c.y)];
            let v_seg = [Pos2::new(c.x, c.y - arm), Pos2::new(c.x, c.y + arm)];
            painter.line_segment(h_seg, shadow);
            painter.line_segment(v_seg, shadow);
            painter.line_segment(h_seg, line);
            painter.line_segment(v_seg, line);
            widgets::draw_corner_brackets(painter, rect.shrink(18.0), 18.0, line);
        }
        GuideOverlay::BroadcastSafe => {
            let action_safe = Rect::from_center_size(rect.center(), rect.size() * 0.90);
            let title_safe = Rect::from_center_size(rect.center(), rect.size() * 0.80);
            painter.rect_stroke(action_safe, CornerRadius::ZERO, shadow, StrokeKind::Middle);
            painter.rect_stroke(action_safe, CornerRadius::ZERO, line, StrokeKind::Middle);
            painter.rect_stroke(
                title_safe,
                CornerRadius::ZERO,
                Stroke::new(1.0, Color32::from_rgba_unmultiplied(245, 166, 35, 130)),
                StrokeKind::Middle,
            );
        }
    }
}

fn draw_empty_viewfinder(
    ui: &mut egui::Ui,
    avail: Rect,
    message: &str,
    actions: &mut ViewfinderActions,
) {
    let box_size = Vec2::new(avail.width().min(420.0), avail.height().min(220.0));
    let frame_rect = Rect::from_center_size(avail.center(), box_size);
    widgets::draw_corner_brackets(
        ui.painter(),
        frame_rect,
        20.0,
        Stroke::new(1.5, theme::HAIRLINE),
    );

    ui.scope_builder(egui::UiBuilder::new().max_rect(frame_rect), |ui| {
        ui.vertical_centered(|ui| {
            ui.add_space(box_size.y * 0.28);
            ui.label(
                egui::RichText::new("NO VIDEO SIGNAL")
                    .font(FontId::monospace(13.0))
                    .strong()
                    .color(theme::TEXT_MUTED),
            );
            ui.add_space(6.0);
            ui.label(
                egui::RichText::new(message)
                    .font(FontId::proportional(12.5))
                    .color(theme::TEXT_DIM),
            );
            ui.add_space(14.0);
            if ui.button("Scan Cameras").clicked() {
                actions.rescan_clicked = true;
            }
        });
    });
}

fn draw_toast(ctx: &egui::Context, avail: Rect, toast: &Toast, alpha: f32) {
    let bg_alpha = (225.0 * alpha) as u8;
    let fg_alpha = (255.0 * alpha) as u8;
    let border_color = if toast.is_error {
        Color32::from_rgba_unmultiplied(229, 57, 53, fg_alpha)
    } else {
        Color32::from_rgba_unmultiplied(72, 78, 92, fg_alpha)
    };
    let text_color = Color32::from_rgba_unmultiplied(236, 238, 242, fg_alpha);

    egui::Area::new(egui::Id::unique("jcam_toast"))
        .fixed_pos(Pos2::new(avail.center().x, avail.bottom() - 16.0))
        .pivot(Align2::CENTER_BOTTOM)
        .interactable(false)
        .show(ctx, |ui| {
            egui::Frame::new()
                .fill(Color32::from_rgba_unmultiplied(20, 22, 26, bg_alpha))
                .stroke(Stroke::new(1.0, border_color))
                .corner_radius(CornerRadius::same(theme::RADIUS_SM))
                .inner_margin(Margin::symmetric(12, 6))
                .show(ui, |ui| {
                    ui.label(
                        egui::RichText::new(&toast.message)
                            .font(FontId::monospace(11.5))
                            .color(text_color),
                    );
                });
        });
}
