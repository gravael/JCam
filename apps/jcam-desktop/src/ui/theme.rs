use eframe::egui::{self, Color32, CornerRadius, Stroke, Style, Visuals};

// Optical matte palette: deep black viewfinder, subtle obsidian deck, warm amber active state, hardware tally red.
pub const VIEWPORT_VOID: Color32 = Color32::from_rgb(7, 8, 10);
pub const CHASSIS_SURFACE: Color32 = Color32::from_rgb(13, 14, 17);
pub const CONTROL_HOVER: Color32 = Color32::from_rgb(27, 30, 36);
pub const CONTROL_ACTIVE: Color32 = Color32::from_rgb(36, 40, 48);
pub const HAIRLINE: Color32 = Color32::from_rgb(30, 33, 40);

pub const TEXT_PRIMARY: Color32 = Color32::from_rgb(235, 237, 240);
pub const TEXT_MUTED: Color32 = Color32::from_rgb(132, 138, 150);
pub const TEXT_DIM: Color32 = Color32::from_rgb(78, 84, 96);

pub const ACCENT_AMBER: Color32 = Color32::from_rgb(245, 166, 35);
pub const TALLY_RED: Color32 = Color32::from_rgb(229, 57, 53);
pub const TALLY_RED_DARK: Color32 = Color32::from_rgb(56, 17, 17);
pub const SHUTTER_RING: Color32 = Color32::from_rgb(226, 229, 234);
pub const SHUTTER_CORE: Color32 = Color32::from_rgb(246, 247, 249);

pub const RADIUS_SM: u8 = 6;
pub const RADIUS_MD: u8 = 8;

/// Applies JCam's low-glare optical instrument theme once at startup.
pub fn apply_cinema_theme(ctx: &egui::Context) {
    let mut visuals = Visuals::dark();

    visuals.panel_fill = CHASSIS_SURFACE;
    visuals.window_fill = Color32::from_rgb(18, 20, 24);
    visuals.faint_bg_color = CONTROL_HOVER;
    visuals.extreme_bg_color = VIEWPORT_VOID;
    visuals.override_text_color = Some(TEXT_PRIMARY);
    visuals.window_stroke = Stroke::new(1.0, HAIRLINE);
    visuals.window_corner_radius = CornerRadius::same(RADIUS_MD);

    visuals.widgets.noninteractive.bg_fill = CHASSIS_SURFACE;
    visuals.widgets.noninteractive.weak_bg_fill = CHASSIS_SURFACE;
    visuals.widgets.noninteractive.bg_stroke = Stroke::NONE;
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT_MUTED);
    visuals.widgets.noninteractive.corner_radius = CornerRadius::same(RADIUS_SM);

    // Borderless ghost chrome at rest; surfaces reveal softly on hover.
    visuals.widgets.inactive.bg_fill = Color32::TRANSPARENT;
    visuals.widgets.inactive.weak_bg_fill = Color32::TRANSPARENT;
    visuals.widgets.inactive.bg_stroke = Stroke::NONE;
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.inactive.corner_radius = CornerRadius::same(RADIUS_SM);

    visuals.widgets.hovered.bg_fill = CONTROL_HOVER;
    visuals.widgets.hovered.weak_bg_fill = CONTROL_HOVER;
    visuals.widgets.hovered.bg_stroke = Stroke::NONE;
    visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.hovered.corner_radius = CornerRadius::same(RADIUS_SM);
    visuals.widgets.hovered.expansion = 0.0;

    visuals.widgets.active.bg_fill = CONTROL_ACTIVE;
    visuals.widgets.active.weak_bg_fill = CONTROL_ACTIVE;
    visuals.widgets.active.bg_stroke = Stroke::NONE;
    visuals.widgets.active.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.active.corner_radius = CornerRadius::same(RADIUS_SM);
    visuals.widgets.active.expansion = 0.0;

    visuals.selection.bg_fill = Color32::from_rgba_unmultiplied(245, 166, 35, 32);
    visuals.selection.stroke = Stroke::new(1.0, ACCENT_AMBER);

    let mut style = Style {
        visuals,
        ..Default::default()
    };
    style.spacing.item_spacing = egui::vec2(8.0, 6.0);
    style.spacing.button_padding = egui::vec2(8.0, 4.0);
    style.interaction.tooltip_delay = 0.3;

    ctx.set_global_style(style);
}
