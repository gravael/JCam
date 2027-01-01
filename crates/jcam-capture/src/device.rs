use nokhwa::utils::{ApiBackend, CameraIndex};

use crate::CaptureError;

#[derive(Clone, Debug)]
pub struct CameraDevice {
    pub index: CameraIndex,
    pub name: String,
    pub description: String,
}

impl CameraDevice {
    pub fn label(&self) -> String {
        format!("{} ({})", self.name, self.index)
    }
}

/// Lists available native video-capture cameras (excludes non-capture metadata nodes on Linux).
pub fn list_devices() -> Result<Vec<CameraDevice>, CaptureError> {
    let cameras = nokhwa::query(ApiBackend::Auto)?;
    Ok(cameras
        .into_iter()
        .filter(|info| is_video_capture_device(info.index()))
        .map(|info| CameraDevice {
            index: info.index().clone(),
            name: info.human_name(),
            description: info.description().to_owned(),
        })
        .collect())
}

#[cfg(target_os = "linux")]
fn is_video_capture_device(index: &CameraIndex) -> bool {
    let CameraIndex::Index(idx) = index else {
        return true;
    };
    let Ok(dev) = v4l::Device::new(*idx as usize) else {
        return false;
    };
    let Ok(caps) = dev.query_caps() else {
        return false;
    };
    caps.capabilities
        .contains(v4l::capability::Flags::VIDEO_CAPTURE)
        || caps
            .capabilities
            .contains(v4l::capability::Flags::VIDEO_CAPTURE_MPLANE)
}

#[cfg(not(target_os = "linux"))]
fn is_video_capture_device(_index: &CameraIndex) -> bool {
    true
}
