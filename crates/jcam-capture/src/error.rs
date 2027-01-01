use jcam_core::CoreError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CaptureError {
    #[error("camera backend error: {0}")]
    Backend(#[from] nokhwa::NokhwaError),

    #[error("invalid decoded frame: {0}")]
    Frame(#[from] CoreError),

    #[error("failed to spawn capture thread: {0}")]
    ThreadSpawn(#[from] std::io::Error),

    #[error("capture worker exited during initialization")]
    InitAborted,
}
