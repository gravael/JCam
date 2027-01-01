use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::EffectsError;

/// A scriptable AR lens saved as JSON under `lenses/<slug>.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensScriptPreset {
    pub name: String,
    pub script: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip)]
    pub path: Option<PathBuf>,
}

/// Saves a custom lens script preset as JSON under `<dir>/<slug>.json`.
pub fn save_lens_preset(
    dir: &Path,
    name: &str,
    script: &str,
    icon: Option<&str>,
) -> Result<PathBuf, EffectsError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(EffectsError::EmptyName);
    }
    fs::create_dir_all(dir)?;
    let slug = sanitize_slug(trimmed);
    let path = dir.join(format!("{slug}.json"));
    let payload = LensScriptPreset {
        name: trimmed.to_owned(),
        script: script.to_owned(),
        icon: normalize_icon(icon),
        path: None,
    };
    fs::write(&path, serde_json::to_string_pretty(&payload)?)?;
    Ok(path)
}

/// Updates only the icon field of an existing saved lens JSON file.
pub fn update_lens_icon(path: &Path, icon: Option<&str>) -> Result<(), EffectsError> {
    let raw = fs::read_to_string(path)?;
    let mut preset: LensScriptPreset = serde_json::from_str(&raw)?;
    preset.icon = normalize_icon(icon);
    fs::write(path, serde_json::to_string_pretty(&preset)?)?;
    Ok(())
}

fn normalize_icon(icon: Option<&str>) -> Option<String> {
    icon.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// Lists all saved custom lens scripts in `dir`, sorted by name.
pub fn list_lens_presets(dir: &Path) -> Vec<LensScriptPreset> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if !path.is_file()
            || !path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("json"))
        {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        if let Ok(mut preset) = serde_json::from_str::<LensScriptPreset>(&raw) {
            preset.path = Some(path);
            out.push(preset);
        }
    }
    out.sort_by_key(|p| p.name.to_lowercase());
    out
}

pub fn delete_lens_preset(path: &Path) -> Result<(), EffectsError> {
    fs::remove_file(path)?;
    Ok(())
}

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
        "custom_lens".to_owned()
    } else {
        trimmed.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_lists_and_deletes_custom_lens_script() {
        let dir = std::env::temp_dir().join("jcam-effects-lens-test");
        let _ = fs::remove_dir_all(&dir);

        let script = r#"lens.part("dog_ears", face.forehead, { width: face.width * 1.4 });"#;
        let path = save_lens_preset(&dir, "../My Dog!", script, Some("dog"))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(path.parent(), Some(dir.as_path()));

        let listed = list_lens_presets(&dir);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "../My Dog!");
        assert_eq!(listed[0].script, script);
        assert_eq!(listed[0].icon.as_deref(), Some("dog"));

        update_lens_icon(&path, Some("crown")).unwrap_or_else(|e| panic!("{e}"));
        let updated = list_lens_presets(&dir);
        assert_eq!(updated[0].icon.as_deref(), Some("crown"));

        // Legacy JSON without an `icon` field must still deserialize cleanly.
        let legacy: LensScriptPreset =
            serde_json::from_str(r#"{"name":"Old","script":"// hi"}"#)
                .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(legacy.icon, None);

        delete_lens_preset(&path).unwrap_or_else(|e| panic!("{e}"));
        assert!(list_lens_presets(&dir).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }
}
