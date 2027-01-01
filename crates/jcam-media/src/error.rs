use thiserror::Error;

#[derive(Debug, Error)]
pub enum MediaError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("image encoding error: {0}")]
    Image(#[from] image::ImageError),

    #[error("frame buffer does not match {width}x{height} RGBA layout")]
    InvalidFrameBuffer { width: u32, height: u32 },

    #[error(
        "recorded frame size {actual_w}x{actual_h} does not match stream {expected_w}x{expected_h}"
    )]
    DimensionMismatch {
        expected_w: u32,
        expected_h: u32,
        actual_w: u32,
        actual_h: u32,
    },

    #[error("ffmpeg not found in PATH — install ffmpeg to record video")]
    FfmpegNotFound,

    #[error("ffmpeg exited with status {0}")]
    FfmpegFailed(String),
}
