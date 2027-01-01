use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};

use jcam_core::Frame;

use crate::MediaError;

/// Streams raw RGBA frames into `ffmpeg` to encode an MP4 (H.264) file.
// shortcut: fixed nominal FPS input; switch to wall-clock PTS or audio muxing when mic capture is added.
pub struct VideoRecorder {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    width: u32,
    height: u32,
    output_path: PathBuf,
    frame_count: u64,
}

impl VideoRecorder {
    pub fn start(
        output_path: PathBuf,
        width: u32,
        height: u32,
        fps: u32,
    ) -> Result<Self, MediaError> {
        if let Some(parent) = output_path.parent()
            && !parent.as_os_str().is_empty()
        {
            fs::create_dir_all(parent)?;
        }

        let size_arg = format!("{width}x{height}");
        let fps_arg = fps.max(1).to_string();

        let mut child = Command::new("ffmpeg")
            .args([
                "-y",
                "-loglevel",
                "error",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "-s",
                &size_arg,
                "-r",
                &fps_arg,
                "-i",
                "pipe:0",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-preset",
                "ultrafast",
            ])
            .arg(&output_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|err| {
                if err.kind() == std::io::ErrorKind::NotFound {
                    MediaError::FfmpegNotFound
                } else {
                    MediaError::Io(err)
                }
            })?;

        let stdin = child.stdin.take();

        Ok(Self {
            child: Some(child),
            stdin,
            width,
            height,
            output_path,
            frame_count: 0,
        })
    }

    pub fn write_frame(&mut self, frame: &Frame) -> Result<(), MediaError> {
        if frame.width() != self.width || frame.height() != self.height {
            return Err(MediaError::DimensionMismatch {
                expected_w: self.width,
                expected_h: self.height,
                actual_w: frame.width(),
                actual_h: frame.height(),
            });
        }

        if let Some(stdin) = self.stdin.as_mut() {
            stdin.write_all(frame.rgba())?;
            self.frame_count += 1;
        }
        Ok(())
    }

    pub fn frame_count(&self) -> u64 {
        self.frame_count
    }

    pub fn output_path(&self) -> &Path {
        &self.output_path
    }

    /// Closes the ffmpeg pipe and waits for encoding to finalize cleanly.
    pub fn finish(mut self) -> Result<PathBuf, MediaError> {
        // Close stdin first so ffmpeg sees EOF and writes the MP4 moov atom.
        drop(self.stdin.take());

        if let Some(child) = self.child.take() {
            let output = child.wait_with_output()?;
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
                let detail = if stderr.is_empty() {
                    output.status.to_string()
                } else {
                    stderr
                };
                return Err(MediaError::FfmpegFailed(detail));
            }
        }

        Ok(self.output_path.clone())
    }
}

impl Drop for VideoRecorder {
    fn drop(&mut self) {
        drop(self.stdin.take());
        if let Some(mut child) = self.child.take() {
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capture_path;

    #[test]
    fn records_short_mp4_and_rejects_mismatched_dimensions() {
        let dir = std::env::temp_dir().join("jcam-video-test");
        let path = capture_path(&dir, "test_video", "mp4");

        let mut recorder = match VideoRecorder::start(path.clone(), 16, 16, 10) {
            Ok(rec) => rec,
            Err(MediaError::FfmpegNotFound) => return,
            Err(err) => panic!("unexpected start error: {err}"),
        };

        let wrong_size = Frame::new(8, 8, vec![0; 8 * 8 * 4]).unwrap_or_else(|e| panic!("{e}"));
        assert!(matches!(
            recorder.write_frame(&wrong_size),
            Err(MediaError::DimensionMismatch { .. })
        ));

        let valid = Frame::new(16, 16, vec![128; 16 * 16 * 4]).unwrap_or_else(|e| panic!("{e}"));
        recorder
            .write_frame(&valid)
            .unwrap_or_else(|e| panic!("{e}"));
        recorder
            .write_frame(&valid)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(recorder.frame_count(), 2);

        let saved = recorder.finish().unwrap_or_else(|e| panic!("{e}"));
        let meta = fs::metadata(&saved).unwrap_or_else(|e| panic!("{e}"));
        assert!(meta.len() > 0);

        let _ = fs::remove_file(&saved);
        let _ = fs::remove_dir(&dir);
    }
}
