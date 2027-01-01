use thiserror::Error;

#[derive(Debug, Error)]
pub enum EffectsError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON preset error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("image decode error: {0}")]
    Image(#[from] image::ImageError),

    #[error("preset name cannot be empty")]
    EmptyName,
}
