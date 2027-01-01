use std::f32::consts::{FRAC_PI_4, TAU};

use eframe::egui::{
    self, Color32, CornerRadius, FontId, Pos2, Rect, Response, Sense, Stroke, StrokeKind, Ui, Vec2,
};
use jcam_core::AspectRatio;

use super::theme;
use super::{CaptureMode, GuideOverlay};

/// Tactile circular camera shutter release with subtle mechanical depression.
pub fn shutter_button(
    ui: &mut Ui,
    mode: CaptureMode,
    is_recording: bool,
    enabled: bool,
) -> Response {
    let diameter = 52.0;
    let (rect, response) = ui.allocate_exact_size(Vec2::splat(diameter), Sense::click());

    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let center = rect.center();
        let outer_radius = diameter * 0.5 - 1.5;

        let ring_color = if !enabled {
            theme::TEXT_DIM
        } else if response.hovered() {
            Color32::WHITE
        } else {
            theme::SHUTTER_RING
        };

        painter.circle_stroke(center, outer_radius, Stroke::new(2.2, ring_color));

        let scale = if enabled && response.is_pointer_button_down_on() {
            0.89
        } else if enabled && response.hovered() {
            1.02
        } else {
            1.0
        };

        match (mode, is_recording) {
            (CaptureMode::Photo, _) => {
                let fill = if enabled {
                    theme::SHUTTER_CORE
                } else {
                    theme::CONTROL_HOVER
                };
                painter.circle_filled(center, 19.0 * scale, fill);
            }
            (CaptureMode::Video, false) => {
                let fill = if enabled {
                    theme::TALLY_RED
                } else {
                    theme::TALLY_RED_DARK
                };
                painter.circle_filled(center, 19.0 * scale, fill);
            }
            (CaptureMode::Video, true) => {
                let side = 18.0 * scale;
                let stop_rect = Rect::from_center_size(center, Vec2::splat(side));
                painter.rect_filled(stop_rect, CornerRadius::same(4), theme::TALLY_RED);
            }
        }
    }

    let hint = match (mode, is_recording) {
        (CaptureMode::Photo, _) => "Capture photo (Space)",
        (CaptureMode::Video, false) => "Start recording (Space)",
        (CaptureMode::Video, true) => "Stop recording (Space)",
    };

    if enabled {
        response
            .on_hover_cursor(egui::CursorIcon::PointingHand)
            .on_hover_text(hint)
    } else {
        response
    }
}

/// Minimal borderless PHOTO / VIDEO selector with a hairline active indicator.
pub fn mode_switcher(ui: &mut Ui, mode: &mut CaptureMode, locked: bool) {
    let total_size = Vec2::new(116.0, 20.0);
    ui.allocate_ui_with_layout(
        total_size,
        egui::Layout::left_to_right(egui::Align::Center),
        |ui| {
            ui.spacing_mut().item_spacing.x = 12.0;
            for (candidate, label) in [(CaptureMode::Photo, "PHOTO"), (CaptureMode::Video, "VIDEO")]
            {
                let selected = *mode == candidate;
                let (rect, resp) = ui.allocate_exact_size(
                    Vec2::new(52.0, 20.0),
                    if locked && !selected {
                        Sense::hover()
                    } else {
                        Sense::click()
                    },
                );

                if ui.is_rect_visible(rect) {
                    let color = if selected {
                        match candidate {
                            CaptureMode::Photo => theme::ACCENT_AMBER,
                            CaptureMode::Video => theme::TALLY_RED,
                        }
                    } else if locked {
                        theme::TEXT_DIM
                    } else if resp.hovered() {
                        theme::TEXT_PRIMARY
                    } else {
                        theme::TEXT_MUTED
                    };

                    let painter = ui.painter();
                    painter.text(
                        Pos2::new(rect.center().x, rect.center().y - 1.5),
                        egui::Align2::CENTER_CENTER,
                        label,
                        FontId::proportional(10.5),
                        color,
                    );

                    if selected {
                        let y = rect.bottom() - 1.0;
                        painter.line_segment(
                            [
                                Pos2::new(rect.center().x - 10.0, y),
                                Pos2::new(rect.center().x + 10.0, y),
                            ],
                            Stroke::new(1.5, color),
                        );
                    }
                }

                let resp = if !locked || selected {
                    resp.on_hover_cursor(egui::CursorIcon::PointingHand)
                } else {
                    resp
                };
                if resp.clicked() && !locked {
                    *mode = candidate;
                }
            }
        },
    );
}

/// Live hardware tally badge shown strictly while recording.
pub fn recording_tally(ui: &mut Ui, timecode: &str) {
    egui::Frame::new()
        .fill(theme::TALLY_RED_DARK)
        .stroke(Stroke::new(
            1.0,
            Color32::from_rgba_unmultiplied(229, 57, 53, 150),
        ))
        .corner_radius(CornerRadius::same(4))
        .inner_margin(egui::Margin::symmetric(8, 2))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 6.0;
                let (dot_rect, _) = ui.allocate_exact_size(Vec2::splat(7.0), Sense::hover());
                ui.painter()
                    .circle_filled(dot_rect.center(), 3.0, theme::TALLY_RED);

                ui.label(
                    egui::RichText::new(timecode)
                        .font(FontId::monospace(11.5))
                        .strong()
                        .color(Color32::WHITE),
                );
            });
        });
}

/// Draws four crisp corner framing brackets inside `rect`.
pub fn draw_corner_brackets(painter: &egui::Painter, rect: Rect, arm: f32, stroke: Stroke) {
    let corners = [
        (rect.left_top(), Vec2::new(arm, 0.0), Vec2::new(0.0, arm)),
        (rect.right_top(), Vec2::new(-arm, 0.0), Vec2::new(0.0, arm)),
        (
            rect.left_bottom(),
            Vec2::new(arm, 0.0),
            Vec2::new(0.0, -arm),
        ),
        (
            rect.right_bottom(),
            Vec2::new(-arm, 0.0),
            Vec2::new(0.0, -arm),
        ),
    ];
    for (origin, dx, dy) in corners {
        painter.line_segment([origin, origin + dx], stroke);
        painter.line_segment([origin, origin + dy], stroke);
    }
}

/// Square film-frame thumbnail of the latest capture. Click opens the captures folder.
pub fn last_capture_thumb(
    ui: &mut Ui,
    thumb: Option<&egui::TextureHandle>,
    capture_count: usize,
) -> Response {
    let size = Vec2::splat(44.0);
    let (rect, response) = ui.allocate_exact_size(size, Sense::click());

    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let bg = if response.hovered() {
            theme::CONTROL_HOVER
        } else {
            theme::VIEWPORT_VOID
        };
        painter.rect_filled(rect, CornerRadius::same(7), bg);

        if let Some(tex) = thumb {
            let inner = rect.shrink(2.0);
            let uv = square_crop_uv(tex.resolution_vec2());
            painter.image(tex.id(), inner, uv, Color32::WHITE);
        } else {
            draw_corner_brackets(
                painter,
                rect.shrink(12.0),
                5.5,
                Stroke::new(1.2, theme::TEXT_DIM),
            );
        }

        let border = if response.hovered() {
            Stroke::new(1.0, theme::TEXT_MUTED)
        } else {
            Stroke::new(1.0, theme::HAIRLINE)
        };
        painter.rect_stroke(rect, CornerRadius::same(7), border, StrokeKind::Inside);

        if capture_count > 0 {
            let pill = Rect::from_min_size(
                Pos2::new(rect.right() - 16.0, rect.bottom() - 14.0),
                Vec2::new(14.0, 12.0),
            );
            painter.rect_filled(
                pill,
                CornerRadius::same(3),
                Color32::from_rgba_unmultiplied(10, 11, 13, 210),
            );
            painter.text(
                pill.center(),
                egui::Align2::CENTER_CENTER,
                format!("{capture_count}"),
                FontId::monospace(9.5),
                theme::TEXT_PRIMARY,
            );
        }
    }

    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text("Gallery")
}

/// Computes center-cropped square UVs so rectangular photos fill square thumbnails without distortion.
pub fn square_crop_uv(tex_size: Vec2) -> Rect {
    if tex_size.x <= 0.0 || tex_size.y <= 0.0 {
        return Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0));
    }
    let aspect = tex_size.x / tex_size.y;
    if aspect > 1.0 {
        let inset = (1.0 - 1.0 / aspect) * 0.5;
        Rect::from_min_max(Pos2::new(inset, 0.0), Pos2::new(1.0 - inset, 1.0))
    } else if aspect < 1.0 {
        let inset = (1.0 - aspect) * 0.5;
        Rect::from_min_max(Pos2::new(0.0, inset), Pos2::new(1.0, 1.0 - inset))
    } else {
        Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0))
    }
}

/// Ghost icon button helper — borderless at rest, subtle matte hover, amber glyph when active.
fn icon_button(
    ui: &mut Ui,
    size: f32,
    active: bool,
    tooltip: &str,
    draw: impl FnOnce(&egui::Painter, Rect, Color32),
) -> Response {
    let (rect, response) = ui.allocate_exact_size(Vec2::splat(size), Sense::click());

    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let bg = if response.is_pointer_button_down_on() {
            theme::CONTROL_ACTIVE
        } else if response.hovered() {
            theme::CONTROL_HOVER
        } else if active {
            Color32::from_rgba_unmultiplied(245, 166, 35, 18)
        } else {
            Color32::TRANSPARENT
        };

        if bg != Color32::TRANSPARENT {
            painter.rect_filled(rect, CornerRadius::same(8), bg);
        }

        let fg = if active {
            theme::ACCENT_AMBER
        } else if response.hovered() {
            theme::TEXT_PRIMARY
        } else {
            theme::TEXT_MUTED
        };

        draw(painter, rect, fg);
    }

    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(tooltip)
}

/// Circular refresh icon button (camera rescan).
pub fn refresh_icon_button(ui: &mut Ui) -> Response {
    icon_button(ui, 26.0, false, "Rescan cameras", |painter, rect, fg| {
        let c = rect.center();
        let r = 5.8;
        let steps = 14;
        let start = -FRAC_PI_4;
        let sweep = TAU * 0.78;
        let mut pts = Vec::with_capacity(steps + 1);
        for i in 0..=steps {
            let a = start + sweep * (i as f32 / steps as f32);
            pts.push(Pos2::new(c.x + r * a.cos(), c.y + r * a.sin()));
        }
        painter.add(egui::Shape::line(pts, Stroke::new(1.4, fg)));

        // Minimal arrowhead at arc start
        let tip = Pos2::new(c.x + r * start.cos(), c.y + r * start.sin());
        painter.line_segment(
            [tip, Pos2::new(tip.x - 3.2, tip.y - 0.8)],
            Stroke::new(1.4, fg),
        );
        painter.line_segment(
            [tip, Pos2::new(tip.x + 0.6, tip.y - 3.4)],
            Stroke::new(1.4, fg),
        );
    })
}

/// Horizontal mirror icon button (two mirrored triangles across a center axis).
pub fn mirror_icon_button(ui: &mut Ui, active: bool) -> Response {
    icon_button(
        ui,
        36.0,
        active,
        "Mirror preview (F)",
        |painter, rect, fg| {
            let c = rect.center();
            let s = Stroke::new(1.3, fg);
            // Center mirror axis
            painter.line_segment(
                [Pos2::new(c.x, c.y - 7.5), Pos2::new(c.x, c.y + 7.5)],
                Stroke::new(1.1, fg),
            );
            // Left solid triangle
            painter.add(egui::Shape::convex_polygon(
                vec![
                    Pos2::new(c.x - 3.0, c.y - 5.0),
                    Pos2::new(c.x - 8.0, c.y + 5.0),
                    Pos2::new(c.x - 3.0, c.y + 5.0),
                ],
                fg,
                Stroke::NONE,
            ));
            // Right outlined triangle
            painter.add(egui::Shape::closed_line(
                vec![
                    Pos2::new(c.x + 3.0, c.y - 5.0),
                    Pos2::new(c.x + 8.0, c.y + 5.0),
                    Pos2::new(c.x + 3.0, c.y + 5.0),
                ],
                s,
            ));
        },
    )
}

/// Viewfinder guide icon button — icon reflects the active guide pattern.
pub fn guide_icon_button(ui: &mut Ui, guide: GuideOverlay) -> Response {
    let tooltip = match guide {
        GuideOverlay::Off => "Composition guide: Off (G)",
        GuideOverlay::RuleOfThirds => "Composition guide: Rule of Thirds (G)",
        GuideOverlay::Crosshair => "Composition guide: Crosshair (G)",
        GuideOverlay::BroadcastSafe => "Composition guide: Safe Frame (G)",
    };

    icon_button(
        ui,
        36.0,
        guide != GuideOverlay::Off,
        tooltip,
        |painter, rect, fg| {
            let inner = Rect::from_center_size(rect.center(), Vec2::splat(15.0));
            let s = Stroke::new(1.25, fg);
            match guide {
                GuideOverlay::Off | GuideOverlay::RuleOfThirds => {
                    painter.rect_stroke(inner, CornerRadius::same(2), s, StrokeKind::Inside);
                    let x1 = inner.left() + inner.width() / 3.0;
                    let x2 = inner.left() + inner.width() * 2.0 / 3.0;
                    let y1 = inner.top() + inner.height() / 3.0;
                    let y2 = inner.top() + inner.height() * 2.0 / 3.0;
                    painter.line_segment(
                        [Pos2::new(x1, inner.top()), Pos2::new(x1, inner.bottom())],
                        s,
                    );
                    painter.line_segment(
                        [Pos2::new(x2, inner.top()), Pos2::new(x2, inner.bottom())],
                        s,
                    );
                    painter.line_segment(
                        [Pos2::new(inner.left(), y1), Pos2::new(inner.right(), y1)],
                        s,
                    );
                    painter.line_segment(
                        [Pos2::new(inner.left(), y2), Pos2::new(inner.right(), y2)],
                        s,
                    );
                }
                GuideOverlay::Crosshair => {
                    draw_corner_brackets(painter, inner, 4.0, s);
                    let c = inner.center();
                    painter.line_segment([Pos2::new(c.x - 4.0, c.y), Pos2::new(c.x + 4.0, c.y)], s);
                    painter.line_segment([Pos2::new(c.x, c.y - 4.0), Pos2::new(c.x, c.y + 4.0)], s);
                }
                GuideOverlay::BroadcastSafe => {
                    painter.rect_stroke(inner, CornerRadius::same(2), s, StrokeKind::Inside);
                    painter.rect_stroke(
                        inner.shrink(3.5),
                        CornerRadius::ZERO,
                        s,
                        StrokeKind::Inside,
                    );
                }
            }
        },
    )
}

/// Clean viewfinder toggle icon (four corner framing brackets).
pub fn clean_hud_icon_button(ui: &mut Ui) -> Response {
    icon_button(
        ui,
        36.0,
        false,
        "Clean viewfinder (H)",
        |painter, rect, fg| {
            let inner = Rect::from_center_size(rect.center(), Vec2::splat(15.0));
            draw_corner_brackets(painter, inner, 4.5, Stroke::new(1.35, fg));
        },
    )
}

/// Interlocking circles optical filter/studio icon button.
pub fn studio_icon_button(ui: &mut Ui, active: bool) -> Response {
    icon_button(
        ui,
        36.0,
        active,
        "Filter & Overlay Studio (E)",
        |painter, rect, fg| {
            let c = rect.center();
            let s = Stroke::new(1.3, fg);
            painter.circle_stroke(Pos2::new(c.x - 3.4, c.y + 1.8), 4.6, s);
            painter.circle_stroke(Pos2::new(c.x + 3.4, c.y + 1.8), 4.6, s);
            painter.circle_stroke(Pos2::new(c.x, c.y - 3.4), 4.6, s);
        },
    )
}

/// Minimal close `x` icon button.
pub fn close_icon_button(ui: &mut Ui) -> Response {
    icon_button(ui, 26.0, false, "Close", |painter, rect, fg| {
        let c = rect.center();
        let d = 4.5;
        let s = Stroke::new(1.5, fg);
        painter.line_segment(
            [Pos2::new(c.x - d, c.y - d), Pos2::new(c.x + d, c.y + d)],
            s,
        );
        painter.line_segment(
            [Pos2::new(c.x + d, c.y - d), Pos2::new(c.x - d, c.y + d)],
            s,
        );
    })
}

/// Icon tab for Filter Studio (interlocking optical rings + active amber underline).
pub fn filter_tab_icon(ui: &mut Ui, active: bool) -> Response {
    studio_tab_icon(ui, active, "Filters", |painter, c, fg| {
        let s = Stroke::new(1.3, fg);
        painter.circle_stroke(Pos2::new(c.x - 3.2, c.y + 1.6), 4.2, s);
        painter.circle_stroke(Pos2::new(c.x + 3.2, c.y + 1.6), 4.2, s);
        painter.circle_stroke(Pos2::new(c.x, c.y - 3.0), 4.2, s);
    })
}

/// Icon tab for Overlay Studio (stacked optical layers + active amber underline).
pub fn overlay_tab_icon(ui: &mut Ui, active: bool) -> Response {
    studio_tab_icon(ui, active, "Overlays", |painter, c, fg| {
        let s = Stroke::new(1.3, fg);
        // Top diamond layer
        painter.add(egui::Shape::closed_line(
            vec![
                Pos2::new(c.x, c.y - 6.5),
                Pos2::new(c.x + 7.5, c.y - 2.2),
                Pos2::new(c.x, c.y + 2.0),
                Pos2::new(c.x - 7.5, c.y - 2.2),
            ],
            s,
        ));
        // Bottom stacked chevron
        painter.add(egui::Shape::line(
            vec![
                Pos2::new(c.x - 7.5, c.y + 2.2),
                Pos2::new(c.x, c.y + 6.4),
                Pos2::new(c.x + 7.5, c.y + 2.2),
            ],
            s,
        ));
    })
}

fn studio_tab_icon(
    ui: &mut Ui,
    active: bool,
    tooltip: &str,
    draw: impl FnOnce(&egui::Painter, Pos2, Color32),
) -> Response {
    let (rect, resp) = ui.allocate_exact_size(Vec2::new(40.0, 28.0), Sense::click());
    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        if resp.hovered() && !active {
            painter.rect_filled(rect, CornerRadius::same(6), theme::CONTROL_HOVER);
        }
        let fg = if active {
            theme::ACCENT_AMBER
        } else if resp.hovered() {
            theme::TEXT_PRIMARY
        } else {
            theme::TEXT_MUTED
        };
        draw(
            painter,
            Pos2::new(rect.center().x, rect.center().y - 1.5),
            fg,
        );

        if active {
            let y = rect.bottom() - 1.0;
            painter.line_segment(
                [
                    Pos2::new(rect.center().x - 10.0, y),
                    Pos2::new(rect.center().x + 10.0, y),
                ],
                Stroke::new(1.6, theme::ACCENT_AMBER),
            );
        }
    }
    resp.on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(tooltip)
}

/// Tactile precision slider inspired by Lightroom / DaVinci Resolve:
/// thin recessed track, center-zero fill for bipolar ranges, double-click resets to `default_val`.
pub fn precision_slider(
    ui: &mut Ui,
    value: &mut f32,
    range: std::ops::RangeInclusive<f32>,
    default_val: f32,
) -> Response {
    let min = *range.start();
    let max = *range.end();
    let span = (max - min).max(1e-6);

    let width = ui.available_width();
    let (rect, mut response) =
        ui.allocate_exact_size(Vec2::new(width, 18.0), Sense::click_and_drag());

    let pad_x = 6.0;
    let track_left = rect.left() + pad_x;
    let track_right = (rect.right() - pad_x).max(track_left + 1.0);
    let track_w = track_right - track_left;

    if response.double_clicked() {
        *value = default_val;
        response.mark_changed();
    } else if (response.dragged() || response.clicked())
        && let Some(pos) = response.interact_pointer_pos()
    {
        let t = ((pos.x - track_left) / track_w).clamp(0.0, 1.0);
        let next = min + t * span;
        // Subtle magnetic snap around zero on bipolar sliders.
        let snapped = if min < 0.0 && max > 0.0 && next.abs() < span * 0.015 {
            0.0
        } else {
            next
        };
        if (*value - snapped).abs() > 1e-5 {
            *value = snapped;
            response.mark_changed();
        }
    }

    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let cy = rect.center().y;
        let t = ((*value - min) / span).clamp(0.0, 1.0);
        let thumb_x = track_left + t * track_w;

        // Recessed track
        let track_rect = Rect::from_min_max(
            Pos2::new(track_left, cy - 1.25),
            Pos2::new(track_right, cy + 1.25),
        );
        painter.rect_filled(
            track_rect,
            CornerRadius::same(2),
            Color32::from_rgb(34, 38, 46),
        );

        // Center zero notch for bipolar ranges
        let origin_x = if min < 0.0 && max > 0.0 {
            let zero_t = (0.0 - min) / span;
            let zx = track_left + zero_t * track_w;
            painter.line_segment(
                [Pos2::new(zx, cy - 4.0), Pos2::new(zx, cy + 4.0)],
                Stroke::new(1.0, theme::TEXT_DIM),
            );
            zx
        } else {
            track_left
        };

        // Active fill bar
        let fill_min = origin_x.min(thumb_x);
        let fill_max = origin_x.max(thumb_x);
        if (fill_max - fill_min) > 0.5 {
            let fill_rect =
                Rect::from_min_max(Pos2::new(fill_min, cy - 1.5), Pos2::new(fill_max, cy + 1.5));
            painter.rect_filled(fill_rect, CornerRadius::same(2), theme::ACCENT_AMBER);
        }

        // Machined circular thumb
        let active = response.dragged() || response.hovered();
        let thumb_r = if response.dragged() {
            5.8
        } else if active {
            5.4
        } else {
            4.5
        };
        let thumb_fill = if active {
            Color32::WHITE
        } else {
            theme::SHUTTER_RING
        };
        painter.circle_filled(Pos2::new(thumb_x, cy), thumb_r, thumb_fill);
        painter.circle_stroke(
            Pos2::new(thumb_x, cy),
            thumb_r,
            Stroke::new(1.0, theme::VIEWPORT_VOID),
        );
    }

    response.on_hover_cursor(egui::CursorIcon::PointingHand)
}

/// Compact optical aspect-ratio selector chip (cycles FULL / 4:3 / 1:1 / 3:4 / 9:16 / 21:9 / 16:9).
pub fn aspect_ratio_button(ui: &mut Ui, ratio: AspectRatio, locked: bool) -> Response {
    let sense = if locked {
        Sense::hover()
    } else {
        Sense::click()
    };
    let (rect, response) = ui.allocate_exact_size(Vec2::new(46.0, 36.0), sense);

    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let active = ratio != AspectRatio::Full;
        let bg = if locked {
            Color32::TRANSPARENT
        } else if response.is_pointer_button_down_on() {
            theme::CONTROL_ACTIVE
        } else if response.hovered() {
            theme::CONTROL_HOVER
        } else if active {
            Color32::from_rgba_unmultiplied(245, 166, 35, 18)
        } else {
            Color32::TRANSPARENT
        };

        if bg != Color32::TRANSPARENT {
            painter.rect_filled(rect, CornerRadius::same(8), bg);
        }

        let fg = if locked {
            theme::TEXT_DIM
        } else if active {
            theme::ACCENT_AMBER
        } else if response.hovered() {
            theme::TEXT_PRIMARY
        } else {
            theme::TEXT_MUTED
        };

        painter.text(
            rect.center(),
            egui::Align2::CENTER_CENTER,
            ratio.label(),
            FontId::monospace(11.0),
            fg,
        );
    }

    let tooltip = if locked {
        "Aspect ratio locked while recording"
    } else {
        "Aspect ratio (R)"
    };

    if locked {
        response.on_hover_text(tooltip)
    } else {
        response
            .on_hover_cursor(egui::CursorIcon::PointingHand)
            .on_hover_text(tooltip)
    }
}

/// Back chevron icon button (returns from gallery to live viewfinder).
pub fn back_icon_button(ui: &mut Ui) -> Response {
    icon_button(
        ui,
        28.0,
        false,
        "Back to camera (Esc)",
        |painter, rect, fg| {
            let c = rect.center();
            let s = Stroke::new(1.6, fg);
            painter.line_segment(
                [Pos2::new(c.x + 2.5, c.y - 5.5), Pos2::new(c.x - 3.0, c.y)],
                s,
            );
            painter.line_segment(
                [Pos2::new(c.x - 3.0, c.y), Pos2::new(c.x + 2.5, c.y + 5.5)],
                s,
            );
        },
    )
}

/// Minimal folder outline icon button.
pub fn folder_icon_button(ui: &mut Ui) -> Response {
    icon_button(
        ui,
        28.0,
        false,
        "Open captures folder",
        |painter, rect, fg| {
            let c = rect.center();
            let s = Stroke::new(1.3, fg);
            let body = Rect::from_min_max(
                Pos2::new(c.x - 7.0, c.y - 3.5),
                Pos2::new(c.x + 7.0, c.y + 5.5),
            );
            painter.rect_stroke(body, CornerRadius::same(1), s, StrokeKind::Inside);
            painter.add(egui::Shape::line(
                vec![
                    Pos2::new(c.x - 7.0, c.y - 3.5),
                    Pos2::new(c.x - 7.0, c.y - 5.8),
                    Pos2::new(c.x - 2.0, c.y - 5.8),
                    Pos2::new(c.x - 0.5, c.y - 3.5),
                ],
                s,
            ));
        },
    )
}

/// Minimal trash outline icon button.
pub fn trash_icon_button(ui: &mut Ui) -> Response {
    icon_button(
        ui,
        28.0,
        false,
        "Delete photo (Del)",
        |painter, rect, fg| {
            let c = rect.center();
            let s = Stroke::new(1.3, fg);
            painter.line_segment(
                [
                    Pos2::new(c.x - 6.0, c.y - 4.5),
                    Pos2::new(c.x + 6.0, c.y - 4.5),
                ],
                s,
            );
            painter.line_segment(
                [
                    Pos2::new(c.x - 2.5, c.y - 6.5),
                    Pos2::new(c.x + 2.5, c.y - 6.5),
                ],
                s,
            );
            let bin = Rect::from_min_max(
                Pos2::new(c.x - 4.5, c.y - 4.5),
                Pos2::new(c.x + 4.5, c.y + 6.0),
            );
            painter.rect_stroke(bin, CornerRadius::same(1), s, StrokeKind::Inside);
        },
    )
}

/// Translucent floating left/right navigation arrow for gallery stage.
pub fn nav_arrow_button(ui: &mut Ui, left: bool) -> Response {
    let tooltip = if left {
        "Previous (Left)"
    } else {
        "Next (Right)"
    };
    let (rect, response) = ui.allocate_exact_size(Vec2::splat(36.0), Sense::click());
    if ui.is_rect_visible(rect) {
        let painter = ui.painter();
        let bg_alpha = if response.hovered() { 215 } else { 150 };
        painter.circle_filled(
            rect.center(),
            17.0,
            Color32::from_rgba_unmultiplied(18, 20, 24, bg_alpha),
        );
        let fg = if response.hovered() {
            theme::TEXT_PRIMARY
        } else {
            theme::TEXT_MUTED
        };
        let c = rect.center();
        let dir = if left { -1.0 } else { 1.0 };
        let s = Stroke::new(1.7, fg);
        painter.line_segment(
            [
                Pos2::new(c.x - dir * 3.0, c.y - 6.0),
                Pos2::new(c.x + dir * 3.0, c.y),
            ],
            s,
        );
        painter.line_segment(
            [
                Pos2::new(c.x + dir * 3.0, c.y),
                Pos2::new(c.x - dir * 3.0, c.y + 6.0),
            ],
            s,
        );
    }
    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(tooltip)
}
