pub mod error;
pub mod photo;
pub mod video;

pub use error::MediaError;
pub use photo::{
    capture_path, frame_thumbnail, list_photos, load_photo, load_thumbnail, save_photo,
};
pub use video::VideoRecorder;
