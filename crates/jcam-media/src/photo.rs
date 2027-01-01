use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use image::RgbaImage;
use jcam_core::Frame;

use crate::MediaError;

/// Builds a collision-resistant output path like `<dir>/photo_<unix_ms>.png`.
pub fn capture_path(dir: &Path, prefix: &str, ext: &str) -> PathBuf {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    dir.join(format!("{prefix}_{millis}.{ext}"))
}

/// Saves a single RGBA frame as an image (format inferred from file extension, e.g. `.png` or `.jpg`).
pub fn save_photo(frame: &Frame, path: &Path) -> Result<(), MediaError> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)?;
    }

    let img = RgbaImage::from_raw(frame.width(), frame.height(), frame.rgba().to_vec()).ok_or(
        MediaError::InvalidFrameBuffer {
            width: frame.width(),
            height: frame.height(),
        },
    )?;

    img.save(path)?;
    Ok(())
}

/// Lists saved photos (`.png`, `.jpg`, `.jpeg`) in `dir`, newest first.
pub fn list_photos(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut items: Vec<(SystemTime, PathBuf)> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && is_photo_ext(path))
        .map(|path| {
            let modified = fs::metadata(&path)
                .and_then(|m| m.modified())
                .unwrap_or(UNIX_EPOCH);
            (modified, path)
        })
        .collect();

    // Sort newest-first; tie-break by filename descending (our unix_ms suffix is monotonic).
    items.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    items.into_iter().map(|(_, path)| path).collect()
}

/// Loads a photo from disk as a validated RGBA `Frame`.
pub fn load_photo(path: &Path) -> Result<Frame, MediaError> {
    let rgba = image::open(path)?.to_rgba8();
    let (w, h) = rgba.dimensions();
    Frame::new(w, h, rgba.into_raw()).map_err(|_| MediaError::InvalidFrameBuffer {
        width: w,
        height: h,
    })
}

/// Loads a downscaled thumbnail (preserving aspect ratio, longest side <= `max_dim`).
pub fn load_thumbnail(path: &Path, max_dim: u32) -> Result<Frame, MediaError> {
    let thumb = image::open(path)?.thumbnail(max_dim.max(1), max_dim.max(1));
    let rgba = thumb.to_rgba8();
    let (w, h) = rgba.dimensions();
    Frame::new(w, h, rgba.into_raw()).map_err(|_| MediaError::InvalidFrameBuffer {
        width: w,
        height: h,
    })
}

/// Downscales an in-memory RGBA `Frame` to a thumbnail without hitting disk.
pub fn frame_thumbnail(frame: &Frame, max_dim: u32) -> Result<Frame, MediaError> {
    let img = RgbaImage::from_raw(frame.width(), frame.height(), frame.rgba().to_vec()).ok_or(
        MediaError::InvalidFrameBuffer {
            width: frame.width(),
            height: frame.height(),
        },
    )?;
    let thumb = image::DynamicImage::ImageRgba8(img)
        .thumbnail(max_dim.max(1), max_dim.max(1))
        .to_rgba8();
    let (w, h) = thumb.dimensions();
    Frame::new(w, h, thumb.into_raw()).map_err(|_| MediaError::InvalidFrameBuffer {
        width: w,
        height: h,
    })
}

fn is_photo_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            ext.eq_ignore_ascii_case("png")
                || ext.eq_ignore_ascii_case("jpg")
                || ext.eq_ignore_ascii_case("jpeg")
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_lists_and_thumbnails_photos() {
        let dir = std::env::temp_dir().join("jcam-media-gallery-test");
        let _ = fs::remove_dir_all(&dir);

        let p1 = dir.join("photo_1000.png");
        let p2 = dir.join("photo_2000.png");
        let ignored = dir.join("video_3000.mp4");

        let frame = Frame::new(8, 4, vec![200; 8 * 4 * 4]).unwrap_or_else(|e| panic!("{e}"));
        save_photo(&frame, &p1).unwrap_or_else(|e| panic!("{e}"));
        save_photo(&frame, &p2).unwrap_or_else(|e| panic!("{e}"));
        fs::write(&ignored, b"not-a-photo").unwrap_or_else(|e| panic!("{e}"));

        let listed = list_photos(&dir);
        assert_eq!(listed.len(), 2);
        assert!(listed.contains(&p1));
        assert!(listed.contains(&p2));

        let loaded = load_photo(&p1).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!((loaded.width(), loaded.height()), (8, 4));

        let thumb = load_thumbnail(&p1, 4).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!((thumb.width(), thumb.height()), (4, 2));

        let mem_thumb = frame_thumbnail(&frame, 4).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!((mem_thumb.width(), mem_thumb.height()), (4, 2));

        let _ = fs::remove_dir_all(&dir);
    }
}
