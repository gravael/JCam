pub mod color;
pub mod error;
pub mod overlay;
pub mod preset;

pub use color::{ColorParams, ColorPreset, builtin_color_presets};
pub use error::EffectsError;
pub use overlay::{
    BuiltinOverlay, OverlayConfig, OverlayFit, OverlayLayer, OverlaySource, load_overlay_rgba,
};
pub use preset::{
    OverlayAsset, delete_color_preset, list_color_presets, list_overlay_assets,
    load_overlay_preset, save_color_preset, save_overlay_preset,
};
