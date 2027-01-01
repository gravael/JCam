use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, mpsc};
use std::thread::{self, JoinHandle};

use jcam_core::Frame;
use nokhwa::Camera;
use nokhwa::buffer::Buffer;
use nokhwa::pixel_format::RgbAFormat;
use nokhwa::utils::{CameraIndex, FrameFormat, RequestedFormat, RequestedFormatType};

use crate::CaptureError;

/// Latest compressed MJPEG frame plus raw nokhwa buffer for zero-copy live streaming
/// and on-demand RGBA decoding (photo snaps / video recording).
#[derive(Clone)]
pub struct PacketSnapshot {
    pub seq: u64,
    pub width: u32,
    pub height: u32,
    pub mjpeg: Option<Arc<[u8]>>,
    raw: Buffer,
}

impl PacketSnapshot {
    /// Decodes this raw camera packet into a validated RGBA `Frame`.
    pub fn decode_rgba(&self) -> Result<Frame, CaptureError> {
        let res = self.raw.resolution();
        let needed = (res.width_x as usize)
            .saturating_mul(res.height_y as usize)
            .saturating_mul(4);
        let mut rgba = vec![0u8; needed];
        self.raw.decode_image_to_buffer::<RgbAFormat>(&mut rgba)?;
        Ok(Frame::new(res.width_x, res.height_y, rgba)?)
    }
}

#[derive(Default)]
struct RawSlot {
    latest: Option<PacketSnapshot>,
    error: Option<String>,
    closed: bool,
}

/// Background camera stream that keeps raw packets (zero-copy MJPEG when supported)
/// and wakes waiting stream consumers via a condvar.
pub struct RawCaptureStream {
    stop: Arc<AtomicBool>,
    shared: Arc<(Mutex<RawSlot>, Condvar)>,
    fps: u32,
    resolution: (u32, u32),
    worker: Option<JoinHandle<()>>,
}

impl RawCaptureStream {
    pub fn start(
        index: CameraIndex,
        on_frame: impl Fn(&PacketSnapshot) + Send + 'static,
    ) -> Result<Self, CaptureError> {
        let stop = Arc::new(AtomicBool::new(false));
        let shared = Arc::new((Mutex::new(RawSlot::default()), Condvar::new()));
        let (init_tx, init_rx) = mpsc::sync_channel::<Result<(u32, (u32, u32)), CaptureError>>(1);

        let worker_stop = Arc::clone(&stop);
        let worker_shared = Arc::clone(&shared);

        let worker = thread::Builder::new()
            .name("jcam-raw-capture".to_owned())
            .spawn(move || {
                disable_dynamic_framerate(&index);

                let format = RequestedFormat::new::<RgbAFormat>(
                    RequestedFormatType::AbsoluteHighestFrameRate,
                );
                let mut camera = match Camera::new(index, format) {
                    Ok(cam) => cam,
                    Err(err) => {
                        let _ = init_tx.send(Err(err.into()));
                        return;
                    }
                };
                if let Err(err) = camera.open_stream() {
                    let _ = init_tx.send(Err(err.into()));
                    return;
                }

                let fmt = camera.camera_format();
                let fps = fmt.frame_rate().max(1);
                let res = fmt.resolution();
                let _ = init_tx.send(Ok((fps, (res.width_x, res.height_y))));

                let mut seq = 0u64;
                while !worker_stop.load(Ordering::Relaxed) {
                    match camera.frame() {
                        Ok(buffer) => {
                            seq = seq.wrapping_add(1);
                            let r = buffer.resolution();
                            let mjpeg = if buffer.source_frame_format() == FrameFormat::MJPEG {
                                Some(Arc::<[u8]>::from(buffer.buffer()))
                            } else {
                                None
                            };
                            let snap = PacketSnapshot {
                                seq,
                                width: r.width_x,
                                height: r.height_y,
                                mjpeg,
                                raw: buffer,
                            };
                            on_frame(&snap);

                            let (lock, cvar) = &*worker_shared;
                            if let Ok(mut guard) = lock.lock() {
                                guard.latest = Some(snap);
                                guard.error = None;
                                cvar.notify_all();
                            }
                        }
                        Err(err) => {
                            let (lock, cvar) = &*worker_shared;
                            if let Ok(mut guard) = lock.lock() {
                                guard.error = Some(err.to_string());
                                cvar.notify_all();
                            }
                            thread::sleep(std::time::Duration::from_millis(50));
                        }
                    }
                }

                let _ = camera.stop_stream();
                let (lock, cvar) = &*worker_shared;
                if let Ok(mut guard) = lock.lock() {
                    guard.closed = true;
                    cvar.notify_all();
                }
            })?;

        let (fps, resolution) = match init_rx.recv() {
            Ok(Ok(info)) => info,
            Ok(Err(err)) => {
                let _ = worker.join();
                return Err(err);
            }
            Err(_) => {
                let _ = worker.join();
                return Err(CaptureError::InitAborted);
            }
        };

        Ok(Self {
            stop,
            shared,
            fps,
            resolution,
            worker: Some(worker),
        })
    }

    pub fn nominal_fps(&self) -> u32 {
        self.fps
    }

    pub fn resolution(&self) -> (u32, u32) {
        self.resolution
    }

    /// Returns a clone of the most recent packet snapshot without blocking.
    pub fn latest(&self) -> Option<PacketSnapshot> {
        let (lock, _) = &*self.shared;
        lock.lock().ok().and_then(|g| g.latest.clone())
    }

    /// Returns a handle suitable for streaming consumers waiting for new frames.
    pub fn subscriber(&self) -> RawStreamSubscriber {
        RawStreamSubscriber {
            shared: Arc::clone(&self.shared),
            last_seq: 0,
        }
    }
}

impl Drop for RawCaptureStream {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let (lock, cvar) = &*self.shared;
        if let Ok(mut guard) = lock.lock() {
            guard.closed = true;
            cvar.notify_all();
        }
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

/// Blocking subscriber that wakes immediately on each new raw camera packet.
#[derive(Clone)]
pub struct RawStreamSubscriber {
    shared: Arc<(Mutex<RawSlot>, Condvar)>,
    last_seq: u64,
}

impl RawStreamSubscriber {
    /// Waits for the next packet newer than the previous one, or returns `None` when closed.
    pub fn next_packet(&mut self) -> Option<PacketSnapshot> {
        let snap = self.next_after(self.last_seq)?;
        self.last_seq = snap.seq;
        Some(snap)
    }

    /// Waits until a packet with `seq > after_seq` arrives (or returns `None` when closed).
    pub fn next_after(&self, after_seq: u64) -> Option<PacketSnapshot> {
        let (lock, cvar) = &*self.shared;
        let mut guard = lock.lock().ok()?;
        loop {
            if let Some(snap) = guard.latest.as_ref()
                && snap.seq > after_seq
            {
                return Some(snap.clone());
            }
            if guard.closed {
                return None;
            }
            let (next_guard, _) = cvar
                .wait_timeout(guard, std::time::Duration::from_millis(500))
                .ok()?;
            guard = next_guard;
        }
    }
}

#[derive(Default)]
struct FrameSlot {
    seq: u64,
    frame: Option<Frame>,
    spare: Option<Vec<u8>>,
    error: Option<String>,
}

/// Owns a background camera capture thread and exposes the latest decoded RGBA frame.
pub struct CaptureStream {
    stop: Arc<AtomicBool>,
    slot: Arc<Mutex<FrameSlot>>,
    last_seq: u64,
    fps: u32,
    worker: Option<JoinHandle<()>>,
}

impl CaptureStream {
    /// Opens the given camera on a dedicated thread and invokes `on_frame` whenever a frame arrives.
    pub fn start(
        index: CameraIndex,
        on_frame: impl Fn() + Send + 'static,
    ) -> Result<Self, CaptureError> {
        let stop = Arc::new(AtomicBool::new(false));
        let slot = Arc::new(Mutex::new(FrameSlot::default()));
        let (init_tx, init_rx) = mpsc::sync_channel::<Result<u32, CaptureError>>(1);

        let worker_stop = Arc::clone(&stop);
        let worker_slot = Arc::clone(&slot);

        let worker = thread::Builder::new()
            .name("jcam-capture".to_owned())
            .spawn(move || {
                disable_dynamic_framerate(&index);

                let format = RequestedFormat::new::<RgbAFormat>(
                    RequestedFormatType::AbsoluteHighestFrameRate,
                );

                let mut camera = match Camera::new(index, format) {
                    Ok(cam) => cam,
                    Err(err) => {
                        let _ = init_tx.send(Err(err.into()));
                        return;
                    }
                };

                if let Err(err) = camera.open_stream() {
                    let _ = init_tx.send(Err(err.into()));
                    return;
                }

                let fps = camera.camera_format().frame_rate().max(1);
                let _ = init_tx.send(Ok(fps));

                let mut work_buf = Vec::new();
                while !worker_stop.load(Ordering::Relaxed) {
                    match capture_once(&mut camera, &mut work_buf) {
                        Ok(frame) => {
                            if let Ok(mut guard) = worker_slot.lock() {
                                guard.seq = guard.seq.wrapping_add(1);
                                // Reclaim either an unconsumed frame buffer or a UI-recycled spare.
                                if let Some(prev) = guard.frame.replace(frame) {
                                    work_buf = prev.into_rgba();
                                } else if let Some(spare) = guard.spare.take() {
                                    work_buf = spare;
                                }
                                guard.error = None;
                            }
                            on_frame();
                        }
                        Err(err) => {
                            if let Ok(mut guard) = worker_slot.lock() {
                                guard.error = Some(err.to_string());
                            }
                            on_frame();
                            thread::sleep(std::time::Duration::from_millis(50));
                        }
                    }
                }

                let _ = camera.stop_stream();
            })?;

        let fps = match init_rx.recv() {
            Ok(Ok(fps)) => fps,
            Ok(Err(err)) => {
                let _ = worker.join();
                return Err(err);
            }
            Err(_) => {
                let _ = worker.join();
                return Err(CaptureError::InitAborted);
            }
        };

        Ok(Self {
            stop,
            slot,
            last_seq: 0,
            fps,
            worker: Some(worker),
        })
    }

    /// Returns the newest frame only if a fresh frame arrived since the previous call.
    pub fn poll_frame(&mut self) -> Option<Frame> {
        let mut guard = self.slot.lock().ok()?;
        if guard.seq == self.last_seq {
            return None;
        }
        self.last_seq = guard.seq;
        guard.frame.take()
    }

    /// Returns a consumed frame's buffer to the capture worker to avoid per-frame allocations.
    pub fn recycle_frame(&self, frame: Frame) {
        if let Ok(mut guard) = self.slot.lock() {
            guard.spare = Some(frame.into_rgba());
        }
    }

    pub fn last_error(&self) -> Option<String> {
        self.slot.lock().ok().and_then(|guard| guard.error.clone())
    }

    pub fn nominal_fps(&self) -> u32 {
        self.fps
    }
}

impl Drop for CaptureStream {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

fn capture_once(camera: &mut Camera, work_buf: &mut Vec<u8>) -> Result<Frame, CaptureError> {
    let buffer = camera.frame()?;
    let res = buffer.resolution();
    let needed = (res.width_x as usize)
        .saturating_mul(res.height_y as usize)
        .saturating_mul(4);
    work_buf.resize(needed, 0);
    buffer.decode_image_to_buffer::<RgbAFormat>(work_buf)?;
    let rgba = std::mem::take(work_buf);
    Ok(Frame::new(res.width_x, res.height_y, rgba)?)
}

/// Disables V4L2 `exposure_dynamic_framerate` directly via ioctl (avoiding nokhwa's full
/// control enumeration) so indoor auto-exposure does not throttle the sensor to ~8-10 FPS.
#[cfg(target_os = "linux")]
fn disable_dynamic_framerate(index: &CameraIndex) {
    const V4L2_CID_EXPOSURE_AUTO_PRIORITY: u32 = 0x009a_0903;

    if let CameraIndex::Index(idx) = index
        && let Ok(dev) = v4l::Device::new(*idx as usize)
    {
        let _ = dev.set_control(v4l::control::Control {
            id: V4L2_CID_EXPOSURE_AUTO_PRIORITY,
            value: v4l::control::Value::Boolean(false),
        });
    }
}

#[cfg(not(target_os = "linux"))]
fn disable_dynamic_framerate(_index: &CameraIndex) {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::list_devices;
    use std::time::{Duration, Instant};

    /// Manual hardware smoke test: `cargo test -p jcam-capture -- --ignored --nocapture`
    #[test]
    #[ignore = "requires physical camera hardware"]
    fn live_camera_lists_capture_devices_and_streams_frames() {
        let devices = list_devices().unwrap_or_else(|e| panic!("{e}"));
        println!("devices: {devices:?}");
        assert!(!devices.is_empty(), "expected at least one capture device");

        let mut stream =
            CaptureStream::start(devices[0].index.clone(), || {}).unwrap_or_else(|e| panic!("{e}"));

        // Warm up first frame
        let warm_deadline = Instant::now() + Duration::from_secs(3);
        while stream.poll_frame().is_none() && Instant::now() < warm_deadline {
            thread::sleep(Duration::from_millis(5));
        }

        let start = Instant::now();
        let mut count = 0u32;
        while start.elapsed() < Duration::from_secs(2) {
            if stream.poll_frame().is_some() {
                count += 1;
            } else {
                thread::sleep(Duration::from_millis(2));
            }
        }
        let fps = count as f32 / start.elapsed().as_secs_f32();
        println!("measured live capture FPS: {fps:.1} ({count} frames)");
        assert!(count >= 20, "expected active frames, got {count}");
    }
}
