mod mjpeg_server;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};

use jcam_capture::{CameraDevice, PacketSnapshot, RawCaptureStream, list_devices};
use jcam_core::AspectRatio;
use jcam_effects::{
    BuiltinOverlay, ColorParams, ColorPreset, OverlayConfig, OverlayFit, OverlayLayer,
    OverlaySource, builtin_color_presets, delete_color_preset, delete_lens_preset,
    list_color_presets, list_lens_presets, list_overlay_assets, load_overlay_preset,
    save_color_preset, save_lens_preset, save_overlay_preset, update_lens_icon,
};
use jcam_media::{VideoRecorder, capture_path, list_photos, save_photo};
use mjpeg_server::{LocalMediaServer, is_safe_filename};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDto {
    pub idx: usize,
    pub label: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorPresetDto {
    pub name: String,
    pub params: ColorParams,
    pub file_name: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayAssetDto {
    pub name: String,
    pub file_name: String,
    pub is_preset_json: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LensPresetDto {
    pub name: String,
    pub script: String,
    pub icon: Option<String>,
    pub file_name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoDto {
    pub file_name: String,
    pub url: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayStateDto {
    pub kind: String,
    pub value: Option<String>,
    pub fit: String,
    pub opacity: f32,
    pub scale: f32,
    pub offset_x: f32,
    pub offset_y: f32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapDto {
    pub base_url: String,
    pub devices: Vec<DeviceDto>,
    pub selected_device: Option<usize>,
    pub resolution: Option<(u32, u32)>,
    pub nominal_fps: u32,
    pub aspect_ratio: String,
    pub color_presets: Vec<ColorPresetDto>,
    pub overlay_assets: Vec<OverlayAssetDto>,
    pub lens_presets: Vec<LensPresetDto>,
    pub photos: Vec<PhotoDto>,
    pub is_recording: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraOpenDto {
    pub selected_device: usize,
    pub resolution: (u32, u32),
    pub nominal_fps: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordStopDto {
    pub file_name: String,
    pub frame_count: u64,
}

struct SharedCapturePipeline {
    aspect_ratio: AspectRatio,
    color_params: ColorParams,
    overlay_layer: OverlayLayer,
    record_tx: Option<mpsc::SyncSender<PacketSnapshot>>,
    frame_seed: u32,
}

impl Default for SharedCapturePipeline {
    fn default() -> Self {
        Self {
            aspect_ratio: AspectRatio::Full,
            color_params: ColorParams::default(),
            overlay_layer: OverlayLayer::default(),
            record_tx: None,
            frame_seed: 0,
        }
    }
}

struct ActiveRecording {
    worker: JoinHandle<Result<RecordStopDto, String>>,
}

struct BackendState {
    server: LocalMediaServer,
    captures_dir: PathBuf,
    filters_dir: PathBuf,
    overlays_dir: PathBuf,
    lenses_dir: PathBuf,
    devices: Vec<CameraDevice>,
    selected_device: Option<usize>,
    stream: Option<RawCaptureStream>,
    pipeline: Arc<Mutex<SharedCapturePipeline>>,
    recording: Option<ActiveRecording>,
}

impl BackendState {
    fn new() -> Result<Self, String> {
        let root = resolve_data_root();
        let captures_dir = root.join("captures");
        let filters_dir = root.join("filters");
        let overlays_dir = root.join("overlays");
        let lenses_dir = root.join("lenses");
        let server = LocalMediaServer::start(captures_dir.clone(), overlays_dir.clone())
            .map_err(|e| format!("failed to start local media server: {e}"))?;

        let mut state = Self {
            server,
            captures_dir,
            filters_dir,
            overlays_dir,
            lenses_dir,
            devices: Vec::new(),
            selected_device: None,
            stream: None,
            pipeline: Arc::new(Mutex::new(SharedCapturePipeline::default())),
            recording: None,
        };
        let _ = state.scan_and_open_first();
        Ok(state)
    }

    fn scan_and_open_first(&mut self) -> Result<(), String> {
        self.stop_recording_inner();
        self.server.set_subscriber(None);
        self.stream = None;
        self.selected_device = None;

        self.devices = list_devices().map_err(|e| e.to_string())?;
        if !self.devices.is_empty() {
            let _ = self.open_device_inner(0);
        }
        Ok(())
    }

    fn open_device_inner(&mut self, idx: usize) -> Result<CameraOpenDto, String> {
        self.stop_recording_inner();
        self.server.set_subscriber(None);
        self.stream = None;

        let device = self
            .devices
            .get(idx)
            .ok_or_else(|| "camera index out of range".to_owned())?
            .clone();

        let pipeline_ref = Arc::clone(&self.pipeline);
        let stream = RawCaptureStream::start(device.index, move |packet| {
            // Non-blocking enqueue to dedicated recorder thread so capture never stalls live preview.
            if let Ok(pipe) = pipeline_ref.lock()
                && let Some(tx) = pipe.record_tx.as_ref()
            {
                let _ = tx.try_send(packet.clone());
            }
        })
        .map_err(|e| e.to_string())?;

        let resolution = stream.resolution();
        let nominal_fps = stream.nominal_fps();
        self.server.set_subscriber(Some(stream.subscriber()));
        self.stream = Some(stream);
        self.selected_device = Some(idx);

        Ok(CameraOpenDto {
            selected_device: idx,
            resolution,
            nominal_fps,
        })
    }

    fn stop_recording_inner(&mut self) -> Option<Result<RecordStopDto, String>> {
        if let Ok(mut pipe) = self.pipeline.lock() {
            pipe.record_tx = None;
        }
        let active = self.recording.take()?;
        match active.worker.join() {
            Ok(res) => Some(res),
            Err(_) => Some(Err("recorder thread panicked".to_owned())),
        }
    }

    fn color_preset_dtos(&self) -> Vec<ColorPresetDto> {
        let mut presets: Vec<ColorPreset> = builtin_color_presets();
        presets.extend(list_color_presets(&self.filters_dir));
        presets
            .into_iter()
            .map(|p| ColorPresetDto {
                name: p.name,
                params: p.params,
                file_name: p.path.as_deref().map(file_name_only),
            })
            .collect()
    }

    fn overlay_asset_dtos(&self) -> Vec<OverlayAssetDto> {
        list_overlay_assets(&self.overlays_dir)
            .into_iter()
            .map(|a| OverlayAssetDto {
                name: a.name,
                file_name: file_name_only(&a.path),
                is_preset_json: a.is_preset_json,
            })
            .collect()
    }

    fn lens_preset_dtos(&self) -> Vec<LensPresetDto> {
        list_lens_presets(&self.lenses_dir)
            .into_iter()
            .filter_map(|p| {
                let file_name = file_name_only(p.path.as_deref()?);
                Some(LensPresetDto {
                    name: p.name,
                    script: p.script,
                    icon: p.icon,
                    file_name,
                })
            })
            .collect()
    }

    fn photo_dtos(&self) -> Vec<PhotoDto> {
        let base = self.server.base_url();
        list_photos(&self.captures_dir)
            .into_iter()
            .map(|path| {
                let file_name = file_name_only(&path);
                let url = format!("{base}/photo/{file_name}");
                PhotoDto { file_name, url }
            })
            .collect()
    }

    fn device_dtos(&self) -> Vec<DeviceDto> {
        self.devices
            .iter()
            .enumerate()
            .map(|(idx, d)| DeviceDto {
                idx,
                label: d.label(),
                name: d.name.clone(),
            })
            .collect()
    }
}

struct ManagedBackend(Mutex<BackendState>);

#[tauri::command]
fn get_bootstrap(state: State<'_, ManagedBackend>) -> Result<BootstrapDto, String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    let (resolution, nominal_fps) = match backend.stream.as_ref() {
        Some(s) => (Some(s.resolution()), s.nominal_fps()),
        None => (None, 30),
    };
    Ok(BootstrapDto {
        base_url: backend.server.base_url().to_owned(),
        devices: backend.device_dtos(),
        selected_device: backend.selected_device,
        resolution,
        nominal_fps,
        aspect_ratio: pipe.aspect_ratio.label().to_owned(),
        color_presets: backend.color_preset_dtos(),
        overlay_assets: backend.overlay_asset_dtos(),
        lens_presets: backend.lens_preset_dtos(),
        photos: backend.photo_dtos(),
        is_recording: backend.recording.is_some(),
    })
}

#[tauri::command]
fn rescan_cameras(state: State<'_, ManagedBackend>) -> Result<BootstrapDto, String> {
    {
        let mut backend = state
            .0
            .lock()
            .map_err(|_| "state lock poisoned".to_owned())?;
        backend.scan_and_open_first()?;
    }
    get_bootstrap(state)
}

#[tauri::command]
fn open_camera(state: State<'_, ManagedBackend>, idx: usize) -> Result<CameraOpenDto, String> {
    let mut backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    backend.open_device_inner(idx)
}

#[tauri::command]
fn set_aspect_ratio(state: State<'_, ManagedBackend>, ratio: String) -> Result<String, String> {
    let parsed = parse_aspect_ratio(&ratio);
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let mut pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    if backend.recording.is_some() {
        return Err("cannot change aspect ratio while recording".to_owned());
    }
    pipe.aspect_ratio = parsed;
    Ok(parsed.label().to_owned())
}

#[tauri::command]
fn set_color_params(state: State<'_, ManagedBackend>, params: ColorParams) -> Result<(), String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let mut pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    pipe.color_params = params;
    Ok(())
}

#[tauri::command]
fn set_overlay_state(
    state: State<'_, ManagedBackend>,
    overlay: OverlayStateDto,
) -> Result<(), String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let cfg = dto_to_overlay_config(&overlay, &backend.overlays_dir)?;
    let mut pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    pipe.overlay_layer
        .set_config(cfg)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn take_photo(state: State<'_, ManagedBackend>) -> Result<PhotoDto, String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let stream = backend
        .stream
        .as_ref()
        .ok_or_else(|| "no active camera stream".to_owned())?;
    let packet = stream
        .latest()
        .ok_or_else(|| "waiting for first camera frame".to_owned())?;
    let raw_frame = packet.decode_rgba().map_err(|e| e.to_string())?;

    let mut pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    pipe.frame_seed = pipe.frame_seed.wrapping_add(1);
    let seed = pipe.frame_seed;
    let ratio = pipe.aspect_ratio;
    let color = pipe.color_params.clone();
    let mut frame = raw_frame.crop_aspect(ratio);
    color.apply_with_seed(&mut frame, seed);
    pipe.overlay_layer.composite(&mut frame);
    drop(pipe);

    let path = capture_path(&backend.captures_dir, "photo", "png");
    save_photo(&frame, &path).map_err(|e| e.to_string())?;
    let file_name = file_name_only(&path);
    let url = format!("{}/photo/{file_name}", backend.server.base_url());
    Ok(PhotoDto { file_name, url })
}

/// Saves PNG bytes already rendered by the frontend WebGL2 + Face AR canvas.
#[tauri::command]
fn save_rendered_photo(
    state: State<'_, ManagedBackend>,
    png_bytes: Vec<u8>,
) -> Result<PhotoDto, String> {
    if png_bytes.len() < 8 || &png_bytes[0..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("invalid PNG payload".to_owned());
    }
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    fs::create_dir_all(&backend.captures_dir).map_err(|e| e.to_string())?;
    let path = capture_path(&backend.captures_dir, "photo", "png");
    fs::write(&path, &png_bytes).map_err(|e| e.to_string())?;
    let file_name = file_name_only(&path);
    let url = format!("{}/photo/{file_name}", backend.server.base_url());
    Ok(PhotoDto { file_name, url })
}

const MAX_LENS_ICON_BYTES: usize = 128 * 1024;

fn validate_lens_icon(icon: Option<&str>) -> Result<(), String> {
    if let Some(val) = icon
        && val.len() > MAX_LENS_ICON_BYTES
    {
        return Err("lens icon exceeds 128 KB limit".to_owned());
    }
    Ok(())
}

#[tauri::command]
fn save_lens_preset_cmd(
    state: State<'_, ManagedBackend>,
    name: String,
    script: String,
    icon: Option<String>,
) -> Result<Vec<LensPresetDto>, String> {
    validate_lens_icon(icon.as_deref())?;
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    save_lens_preset(&backend.lenses_dir, &name, &script, icon.as_deref())
        .map_err(|e| e.to_string())?;
    Ok(backend.lens_preset_dtos())
}

#[tauri::command]
fn update_lens_icon_cmd(
    state: State<'_, ManagedBackend>,
    file_name: String,
    icon: Option<String>,
) -> Result<Vec<LensPresetDto>, String> {
    if !is_safe_filename(&file_name) {
        return Err("invalid filename".to_owned());
    }
    validate_lens_icon(icon.as_deref())?;
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let path = backend.lenses_dir.join(&file_name);
    update_lens_icon(&path, icon.as_deref()).map_err(|e| e.to_string())?;
    Ok(backend.lens_preset_dtos())
}

#[tauri::command]
fn delete_lens_preset_cmd(
    state: State<'_, ManagedBackend>,
    file_name: String,
) -> Result<Vec<LensPresetDto>, String> {
    if !is_safe_filename(&file_name) {
        return Err("invalid filename".to_owned());
    }
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let path = backend.lenses_dir.join(&file_name);
    delete_lens_preset(&path).map_err(|e| e.to_string())?;
    Ok(backend.lens_preset_dtos())
}

#[tauri::command]
fn start_recording(state: State<'_, ManagedBackend>) -> Result<String, String> {
    let mut backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    if backend.recording.is_some() {
        return Err("already recording".to_owned());
    }
    let stream = backend
        .stream
        .as_ref()
        .ok_or_else(|| "no active camera stream".to_owned())?;
    let (src_w, src_h) = stream.resolution();
    let fps = stream.nominal_fps();

    let mut pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    let (out_w, out_h) = pipe.aspect_ratio.crop_dimensions(src_w, src_h);
    let path = capture_path(&backend.captures_dir, "video", "mp4");
    let file_name = file_name_only(&path);
    let mut recorder = VideoRecorder::start(path, out_w, out_h, fps).map_err(|e| e.to_string())?;

    let (tx, rx) = mpsc::sync_channel::<PacketSnapshot>(2);
    pipe.record_tx = Some(tx);
    drop(pipe);

    let pipeline_ref = Arc::clone(&backend.pipeline);
    let worker = thread::Builder::new()
        .name("jcam-recorder".to_owned())
        .spawn(move || {
            let mut local_overlay = OverlayLayer::default();
            for packet in rx {
                let Ok(frame) = packet.decode_rgba() else {
                    continue;
                };
                let (ratio, color, overlay_cfg, seed) = {
                    let Ok(mut pipe) = pipeline_ref.lock() else {
                        break;
                    };
                    pipe.frame_seed = pipe.frame_seed.wrapping_add(1);
                    (
                        pipe.aspect_ratio,
                        pipe.color_params.clone(),
                        pipe.overlay_layer.config().clone(),
                        pipe.frame_seed,
                    )
                };
                let _ = local_overlay.set_config(overlay_cfg);
                let mut processed = frame.crop_aspect(ratio);
                color.apply_with_seed(&mut processed, seed);
                local_overlay.composite(&mut processed);
                if let Err(err) = recorder.write_frame(&processed) {
                    return Err(err.to_string());
                }
            }

            let frame_count = recorder.frame_count();
            recorder
                .finish()
                .map(|saved| RecordStopDto {
                    file_name: file_name_only(&saved),
                    frame_count,
                })
                .map_err(|e| e.to_string())
        })
        .map_err(|e| e.to_string())?;

    backend.recording = Some(ActiveRecording { worker });
    Ok(file_name)
}

#[tauri::command]
fn stop_recording(state: State<'_, ManagedBackend>) -> Result<RecordStopDto, String> {
    let mut backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    backend
        .stop_recording_inner()
        .ok_or_else(|| "not recording".to_owned())?
}

#[tauri::command]
fn save_filter_preset(
    state: State<'_, ManagedBackend>,
    name: String,
    params: ColorParams,
) -> Result<Vec<ColorPresetDto>, String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    save_color_preset(&backend.filters_dir, &name, &params).map_err(|e| e.to_string())?;
    Ok(backend.color_preset_dtos())
}

#[tauri::command]
fn delete_filter_preset(
    state: State<'_, ManagedBackend>,
    file_name: String,
) -> Result<Vec<ColorPresetDto>, String> {
    if !is_safe_filename(&file_name) {
        return Err("invalid filename".to_owned());
    }
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let path = backend.filters_dir.join(&file_name);
    delete_color_preset(&path).map_err(|e| e.to_string())?;
    Ok(backend.color_preset_dtos())
}

#[tauri::command]
fn save_overlay_preset_cmd(
    state: State<'_, ManagedBackend>,
    name: String,
    overlay: OverlayStateDto,
) -> Result<Vec<OverlayAssetDto>, String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let cfg = dto_to_overlay_config(&overlay, &backend.overlays_dir)?;
    save_overlay_preset(&backend.overlays_dir, &name, &cfg).map_err(|e| e.to_string())?;
    Ok(backend.overlay_asset_dtos())
}

#[tauri::command]
fn load_overlay_asset_cmd(
    state: State<'_, ManagedBackend>,
    file_name: String,
) -> Result<OverlayStateDto, String> {
    if !is_safe_filename(&file_name) {
        return Err("invalid filename".to_owned());
    }
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let path = backend.overlays_dir.join(&file_name);
    let cfg = load_overlay_preset(&path).map_err(|e| e.to_string())?;
    let mut pipe = backend
        .pipeline
        .lock()
        .map_err(|_| "pipeline lock poisoned".to_owned())?;
    pipe.overlay_layer
        .set_config(cfg.clone())
        .map_err(|e| e.to_string())?;
    Ok(overlay_config_to_dto(&cfg))
}

#[tauri::command]
fn rescan_overlays(state: State<'_, ManagedBackend>) -> Result<Vec<OverlayAssetDto>, String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    Ok(backend.overlay_asset_dtos())
}

#[tauri::command]
fn list_gallery_photos(state: State<'_, ManagedBackend>) -> Result<Vec<PhotoDto>, String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    Ok(backend.photo_dtos())
}

#[tauri::command]
fn delete_gallery_photo(
    state: State<'_, ManagedBackend>,
    file_name: String,
) -> Result<Vec<PhotoDto>, String> {
    if !is_safe_filename(&file_name) {
        return Err("invalid filename".to_owned());
    }
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let path = backend.captures_dir.join(&file_name);
    fs::remove_file(&path).map_err(|e| e.to_string())?;
    Ok(backend.photo_dtos())
}

#[tauri::command]
fn open_folder(state: State<'_, ManagedBackend>, kind: String) -> Result<(), String> {
    let backend = state
        .0
        .lock()
        .map_err(|_| "state lock poisoned".to_owned())?;
    let dir = match kind.as_str() {
        "captures" => &backend.captures_dir,
        "overlays" => &backend.overlays_dir,
        "filters" => &backend.filters_dir,
        "lenses" => &backend.lenses_dir,
        _ => return Err("unknown folder kind".to_owned()),
    };
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(target_os = "windows") {
        "explorer"
    } else {
        "xdg-open"
    };
    Command::new(opener)
        .arg(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn parse_aspect_ratio(label: &str) -> AspectRatio {
    match label {
        "16:9" => AspectRatio::Ratio16x9,
        "4:3" => AspectRatio::Ratio4x3,
        "1:1" => AspectRatio::Ratio1x1,
        "3:4" => AspectRatio::Ratio3x4,
        "9:16" => AspectRatio::Ratio9x16,
        "21:9" => AspectRatio::Ratio21x9,
        _ => AspectRatio::Full,
    }
}

fn dto_to_overlay_config(
    dto: &OverlayStateDto,
    overlays_dir: &Path,
) -> Result<OverlayConfig, String> {
    let source = match dto.kind.as_str() {
        "cinema" => OverlaySource::Builtin(BuiltinOverlay::CinemaFrame),
        "instant" => OverlaySource::Builtin(BuiltinOverlay::InstantBorder),
        "png" => {
            let name = dto
                .value
                .as_deref()
                .ok_or_else(|| "missing PNG filename".to_owned())?;
            if !is_safe_filename(name) {
                return Err("invalid overlay filename".to_owned());
            }
            OverlaySource::Png(overlays_dir.join(name))
        }
        _ => OverlaySource::None,
    };
    let fit = match dto.fit.as_str() {
        "sticker" => OverlayFit::Sticker,
        _ => OverlayFit::Stretch,
    };
    Ok(OverlayConfig {
        source,
        fit,
        opacity: dto.opacity,
        scale: dto.scale,
        offset_x: dto.offset_x,
        offset_y: dto.offset_y,
    })
}

fn overlay_config_to_dto(cfg: &OverlayConfig) -> OverlayStateDto {
    let (kind, value) = match &cfg.source {
        OverlaySource::None => ("none".to_owned(), None),
        OverlaySource::Builtin(BuiltinOverlay::CinemaFrame) => ("cinema".to_owned(), None),
        OverlaySource::Builtin(BuiltinOverlay::InstantBorder) => ("instant".to_owned(), None),
        OverlaySource::Png(path) => ("png".to_owned(), Some(file_name_only(path))),
    };
    let fit = match cfg.fit {
        OverlayFit::Stretch => "stretch",
        OverlayFit::Sticker => "sticker",
    };
    OverlayStateDto {
        kind,
        value,
        fit: fit.to_owned(),
        opacity: cfg.opacity,
        scale: cfg.scale,
        offset_x: cfg.offset_x,
        offset_y: cfg.offset_y,
    }
}

fn file_name_only(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Shares `captures/`, `filters/`, and `overlays/` at the workspace root during `tauri dev`
/// (whose cwd is `apps/jcam-tauri/src-tauri`), falling back to cwd in standalone installs.
fn resolve_data_root() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.file_name().is_some_and(|n| n == "src-tauri")
        && let Some(workspace_root) = cwd.parent().and_then(Path::parent).and_then(Path::parent)
        && workspace_root.join("Cargo.toml").is_file()
    {
        return workspace_root.to_path_buf();
    }
    cwd
}

pub fn run() {
    let backend = BackendState::new().unwrap_or_else(|e| panic!("JCam backend init failed: {e}"));
    let builder = tauri::Builder::default()
        .manage(ManagedBackend(Mutex::new(backend)))
        .invoke_handler(tauri::generate_handler![
            get_bootstrap,
            rescan_cameras,
            open_camera,
            set_aspect_ratio,
            set_color_params,
            set_overlay_state,
            take_photo,
            save_rendered_photo,
            save_lens_preset_cmd,
            update_lens_icon_cmd,
            delete_lens_preset_cmd,
            start_recording,
            stop_recording,
            save_filter_preset,
            delete_filter_preset,
            save_overlay_preset_cmd,
            load_overlay_asset_cmd,
            rescan_overlays,
            list_gallery_photos,
            delete_gallery_photo,
            open_folder,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        eprintln!("JCam Tauri error: {err}");
    }
}
