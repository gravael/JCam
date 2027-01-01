use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{ColorParams, ColorPreset, EffectsError, OverlayConfig, OverlaySource};

#[derive(Clone, Debug)]
pub struct OverlayAsset {
    pub name: String,
    pub path: PathBuf,
    pub is_preset_json: bool,
}

#[derive(Serialize, Deserialize)]
struct SavedOverlayPreset {
    name: String,
    config: OverlayConfig,
}

/// Saves a custom color filter preset as JSON under `<dir>/<slug>.json`.
pub fn save_color_preset(
    dir: &Path,
    name: &str,
    params: &ColorParams,
) -> Result<PathBuf, EffectsError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(EffectsError::EmptyName);
    }
    fs::create_dir_all(dir)?;
    let slug = sanitize_slug(trimmed);
    let path = dir.join(format!("{slug}.json"));
    let preset = ColorPreset {
        name: trimmed.to_owned(),
        params: params.clone(),
        path: None,
    };
    let json = serde_json::to_string_pretty(&preset)?;
    fs::write(&path, json)?;
    Ok(path)
}

/// Loads all valid custom JSON color presets from `dir`, sorted by name.
pub fn list_color_presets(dir: &Path) -> Vec<ColorPreset> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut presets = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if !path.is_file() || !has_ext(&path, "json") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        if let Ok(mut preset) = serde_json::from_str::<ColorPreset>(&raw) {
            preset.path = Some(path);
            presets.push(preset);
        }
    }
    presets.sort_by_key(|a| a.name.to_lowercase());
    presets
}

pub fn delete_color_preset(path: &Path) -> Result<(), EffectsError> {
    fs::remove_file(path)?;
    Ok(())
}

/// Saves a custom overlay configuration (source + transform + opacity) to `<dir>/<slug>.json`.
pub fn save_overlay_preset(
    dir: &Path,
    name: &str,
    config: &OverlayConfig,
) -> Result<PathBuf, EffectsError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(EffectsError::EmptyName);
    }
    fs::create_dir_all(dir)?;
    let slug = sanitize_slug(trimmed);
    let path = dir.join(format!("{slug}.json"));
    let payload = SavedOverlayPreset {
        name: trimmed.to_owned(),
        config: config.clone(),
    };
    let json = serde_json::to_string_pretty(&payload)?;
    fs::write(&path, json)?;
    Ok(path)
}

/// Loads a saved `.json` overlay preset, or wraps a `.png` file directly as a default overlay config.
pub fn load_overlay_preset(path: &Path) -> Result<OverlayConfig, EffectsError> {
    if has_ext(path, "json") {
        let raw = fs::read_to_string(path)?;
        let saved: SavedOverlayPreset = serde_json::from_str(&raw)?;
        Ok(saved.config)
    } else {
        Ok(OverlayConfig {
            source: OverlaySource::Png(path.to_path_buf()),
            ..Default::default()
        })
    }
}

/// Lists user `.png` overlays and `.json` saved overlay presets in `dir`.
pub fn list_overlay_assets(dir: &Path) -> Vec<OverlayAsset> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut assets = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if has_ext(&path, "json") {
            if let Ok(raw) = fs::read_to_string(&path)
                && let Ok(saved) = serde_json::from_str::<SavedOverlayPreset>(&raw)
            {
                assets.push(OverlayAsset {
                    name: saved.name,
                    path,
                    is_preset_json: true,
                });
            }
        } else if has_ext(&path, "png") {
            let name = path
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Overlay".to_owned());
            assets.push(OverlayAsset {
                name,
                path,
                is_preset_json: false,
            });
        }
    }
    assets.sort_by_key(|a| a.name.to_lowercase());
    assets
}

fn has_ext(path: &Path, expected: &str) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(expected))
}

/// Produces a safe single-segment filename slug so user preset names cannot traverse directories.
fn sanitize_slug(name: &str) -> String {
    let slug: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = slug.trim_matches('_');
    if trimmed.is_empty() {
        "custom".to_owned()
    } else {
        trimmed.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::BuiltinOverlay;

    #[test]
    fn saves_lists_and_deletes_custom_color_preset() {
        let dir = std::env::temp_dir().join("jcam-effects-preset-test");
        let _ = fs::remove_dir_all(&dir);

        let params = ColorParams {
            contrast: 0.4,
            temperature: 0.25,
            ..Default::default()
        };
        let path =
            save_color_preset(&dir, "../My Warm Look!", &params).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(path.parent(), Some(dir.as_path()));

        let listed = list_color_presets(&dir);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "../My Warm Look!");
        assert_eq!(listed[0].params, params);

        delete_color_preset(&path).unwrap_or_else(|e| panic!("{e}"));
        assert!(list_color_presets(&dir).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saves_and_reloads_overlay_preset() {
        let dir = std::env::temp_dir().join("jcam-effects-overlay-test");
        let _ = fs::remove_dir_all(&dir);

        let cfg = OverlayConfig {
            source: OverlaySource::Builtin(BuiltinOverlay::InstantBorder),
            opacity: 0.85,
            ..Default::default()
        };
        let path =
            save_overlay_preset(&dir, "Polaroid Soft", &cfg).unwrap_or_else(|e| panic!("{e}"));
        let assets = list_overlay_assets(&dir);
        assert_eq!(assets.len(), 1);
        assert!(assets[0].is_preset_json);

        let reloaded = load_overlay_preset(&path).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(reloaded, cfg);

        let _ = fs::remove_dir_all(&dir);
    }
}
