use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use eframe::egui;
use jcam_capture::{CameraDevice, CaptureStream, list_devices};
use jcam_core::{AspectRatio, Frame, FramePipeline};
use jcam_media::{
    VideoRecorder, capture_path, frame_thumbnail, list_photos, load_photo, load_thumbnail,
    save_photo,
};

use crate::ui::control_deck::{self, ControlDeckState};
use crate::ui::gallery::{self, GalleryEntry, GalleryState};
use crate::ui::top_bar::{self, TopBarState};
use crate::ui::viewfinder::{self, ViewfinderState};
use crate::ui::{CaptureMode, GuideOverlay, Toast, theme};

const THUMB_MAX_DIM: u32 = 160;
const THUMBS_PER_FRAME: usize = 4;

struct LoadedPreview {
    path: PathBuf,
    texture: egui::TextureHandle,
    dims: (u32, u32),
}

pub struct JCamApp {
    ctx: egui::Context,
    devices: Vec<CameraDevice>,
    selected_device: Option<usize>,
    stream: Option<CaptureStream>,
    pipeline: FramePipeline,
    latest_frame: Option<Frame>,
    texture: Option<egui::TextureHandle>,
    gallery_open: bool,
    gallery_items: Vec<GalleryEntry>,
    selected_photo: usize,
    preview_photo: Option<LoadedPreview>,
    recorder: Option<VideoRecorder>,
    recording_started_at: Option<Instant>,
    output_dir: PathBuf,
    mode: CaptureMode,
    aspect_ratio: AspectRatio,
    guide: GuideOverlay,
    mirror_preview: bool,
    clean_hud: bool,
    empty_message: String,
    shutter_flash_at: Option<Instant>,
    toast: Option<Toast>,
    fps_window_start: Instant,
    fps_frame_count: u32,
    measured_fps: f32,
}

impl JCamApp {
    pub fn new(ctx: &egui::Context) -> Self {
        theme::apply_cinema_theme(ctx);

        let mut app = Self {
            ctx: ctx.clone(),
            devices: Vec::new(),
            selected_device: None,
            stream: None,
            pipeline: FramePipeline::new(),
            latest_frame: None,
            texture: None,
            gallery_open: false,
            gallery_items: Vec::new(),
            selected_photo: 0,
            preview_photo: None,
            recorder: None,
            recording_started_at: None,
            output_dir: PathBuf::from("captures"),
            mode: CaptureMode::Photo,
            aspect_ratio: AspectRatio::Full,
            guide: GuideOverlay::Off,
            mirror_preview: false,
            clean_hud: false,
            empty_message: "Scanning for camera devices...".to_owned(),
            shutter_flash_at: None,
            toast: None,
            fps_window_start: Instant::now(),
            fps_frame_count: 0,
            measured_fps: 0.0,
        };
        app.scan_gallery();
        app.refresh_devices();
        app
    }

    fn scan_gallery(&mut self) {
        let paths = list_photos(&self.output_dir);
        self.gallery_items = paths
            .into_iter()
            .map(|path| GalleryEntry {
                path,
                thumb: None,
                thumb_failed: false,
            })
            .collect();
        self.selected_photo = 0;
        self.preview_photo = None;

        // Preload newest thumbnail so the bottom-left button shows the latest shot on launch.
        if let Some(first) = self.gallery_items.first_mut() {
            load_entry_thumb(&self.ctx, first);
        }
    }

    fn open_gallery(&mut self) {
        // Pick up any photos added or removed outside the app while keeping cached textures.
        let disk_paths = list_photos(&self.output_dir);
        let mut old_items = std::mem::take(&mut self.gallery_items);
        self.gallery_items = disk_paths
            .into_iter()
            .map(|path| {
                if let Some(pos) = old_items.iter().position(|item| item.path == path) {
                    old_items.swap_remove(pos)
                } else {
                    GalleryEntry {
                        path,
                        thumb: None,
                        thumb_failed: false,
                    }
                }
            })
            .collect();

        self.selected_photo = 0;
        self.preview_photo = None;
        self.gallery_open = true;
        self.ensure_preview_loaded();
    }

    fn load_pending_thumbs(&mut self) {
        let mut loaded = 0;
        let mut has_more = false;
        for entry in &mut self.gallery_items {
            if entry.thumb.is_none() && !entry.thumb_failed {
                if loaded < THUMBS_PER_FRAME {
                    load_entry_thumb(&self.ctx, entry);
                    loaded += 1;
                } else {
                    has_more = true;
                    break;
                }
            }
        }
        if has_more {
            self.ctx.request_repaint();
        }
    }

    fn ensure_preview_loaded(&mut self) {
        let Some(entry) = self.gallery_items.get(self.selected_photo) else {
            self.preview_photo = None;
            return;
        };

        if self
            .preview_photo
            .as_ref()
            .is_some_and(|loaded| loaded.path == entry.path)
        {
            return;
        }

        match load_photo(&entry.path) {
            Ok(frame) => {
                let dims = (frame.width(), frame.height());
                let tex = self.ctx.load_texture(
                    "jcam-gallery-preview",
                    frame_to_color_image(&frame),
                    egui::TextureOptions::LINEAR,
                );
                self.preview_photo = Some(LoadedPreview {
                    path: entry.path.clone(),
                    texture: tex,
                    dims,
                });
            }
            Err(err) => {
                self.preview_photo = None;
                self.toast = Some(Toast::error(format!("Load failed: {err}")));
            }
        }
    }

    fn delete_selected_photo(&mut self) {
        if self.selected_photo >= self.gallery_items.len() {
            return;
        }
        let path = self.gallery_items[self.selected_photo].path.clone();
        match fs::remove_file(&path) {
            Ok(()) => {
                self.gallery_items.remove(self.selected_photo);
                if self.selected_photo >= self.gallery_items.len() && !self.gallery_items.is_empty()
                {
                    self.selected_photo = self.gallery_items.len() - 1;
                }
                self.preview_photo = None;
                self.ensure_preview_loaded();
                self.toast = Some(Toast::info(format!("Deleted {}", file_name_display(&path))));
            }
            Err(err) => {
                self.toast = Some(Toast::error(format!("Delete failed: {err}")));
            }
        }
    }

    fn refresh_devices(&mut self) {
        self.stop_recording();
        self.stream = None;
        self.latest_frame = None;
        self.texture = None;

        match list_devices() {
            Ok(devices) if devices.is_empty() => {
                self.devices.clear();
                self.selected_device = None;
                self.empty_message = "No cameras found. Connect a webcam and rescan.".to_owned();
            }
            Ok(devices) => {
                self.devices = devices;
                self.open_device(0);
            }
            Err(err) => {
                self.devices.clear();
                self.selected_device = None;
                self.empty_message = format!("Device scan failed: {err}");
                self.toast = Some(Toast::error(format!("Scan failed: {err}")));
            }
        }
    }

    fn open_device(&mut self, idx: usize) {
        self.stop_recording();
        self.stream = None;
        self.latest_frame = None;
        self.texture = None;
        self.selected_device = Some(idx);
        self.measured_fps = 0.0;
        self.fps_frame_count = 0;
        self.fps_window_start = Instant::now();

        let Some(device) = self.devices.get(idx) else {
            return;
        };

        let label = device.label();
        let repaint_ctx = self.ctx.clone();
        match CaptureStream::start(device.index.clone(), move || {
            repaint_ctx.request_repaint();
        }) {
            Ok(stream) => {
                self.empty_message = format!("Waiting for frames from {label}...");
                self.stream = Some(stream);
            }
            Err(err) => {
                self.empty_message = format!("Could not open {label}: {err}");
                self.toast = Some(Toast::error(format!("Camera open failed: {err}")));
            }
        }
    }

    fn poll_camera(&mut self) {
        let Some(stream) = self.stream.as_mut() else {
            return;
        };

        if let Some(frame) = stream.poll_frame() {
            let mut frame = frame.crop_aspect(self.aspect_ratio);
            self.pipeline.process(&mut frame);

            self.fps_frame_count += 1;
            let elapsed = self.fps_window_start.elapsed().as_secs_f32();
            if elapsed >= 1.0 {
                self.measured_fps = self.fps_frame_count as f32 / elapsed;
                self.fps_frame_count = 0;
                self.fps_window_start = Instant::now();
            }

            if let Some(recorder) = self.recorder.as_mut()
                && let Err(err) = recorder.write_frame(&frame)
            {
                self.toast = Some(Toast::error(format!("Recording error: {err}")));
                self.recorder = None;
                self.recording_started_at = None;
            }

            let image = frame_to_color_image(&frame);
            match self.texture.as_mut() {
                Some(tex) => tex.set(image, egui::TextureOptions::LINEAR),
                None => {
                    self.texture = Some(self.ctx.load_texture(
                        "jcam-viewfinder",
                        image,
                        egui::TextureOptions::LINEAR,
                    ));
                }
            }

            self.latest_frame = Some(frame);
        } else if let Some(err) = stream.last_error() {
            self.empty_message = format!("Capture error: {err}");
        }
    }

    fn handle_shortcuts(&mut self) {
        if self.ctx.egui_wants_keyboard_input() {
            return;
        }

        if self.gallery_open {
            let (esc, left, right, del) = self.ctx.input(|i| {
                (
                    i.key_pressed(egui::Key::Escape),
                    i.key_pressed(egui::Key::ArrowLeft),
                    i.key_pressed(egui::Key::ArrowRight),
                    i.key_pressed(egui::Key::Delete) || i.key_pressed(egui::Key::Backspace),
                )
            });

            if esc {
                self.gallery_open = false;
            } else if left && self.selected_photo > 0 {
                self.selected_photo -= 1;
                self.ensure_preview_loaded();
            } else if right && self.selected_photo + 1 < self.gallery_items.len() {
                self.selected_photo += 1;
                self.ensure_preview_loaded();
            } else if del {
                self.delete_selected_photo();
            }
            return;
        }

        let (space, m_key, r_key, g_key, f_key, h_key, esc_key) = self.ctx.input(|i| {
            (
                i.key_pressed(egui::Key::Space),
                i.key_pressed(egui::Key::M),
                i.key_pressed(egui::Key::R),
                i.key_pressed(egui::Key::G),
                i.key_pressed(egui::Key::F),
                i.key_pressed(egui::Key::H),
                i.key_pressed(egui::Key::Escape),
            )
        });

        if space {
            self.trigger_shutter();
        }
        if m_key && self.recorder.is_none() {
            self.mode = match self.mode {
                CaptureMode::Photo => CaptureMode::Video,
                CaptureMode::Video => CaptureMode::Photo,
            };
        }
        if r_key && self.recorder.is_none() {
            self.aspect_ratio = self.aspect_ratio.next();
        }
        if g_key {
            self.guide = self.guide.next();
        }
        if f_key {
            self.mirror_preview = !self.mirror_preview;
        }
        if h_key {
            self.clean_hud = !self.clean_hud;
        } else if esc_key && self.clean_hud {
            self.clean_hud = false;
        }
    }

    fn trigger_shutter(&mut self) {
        match self.mode {
            CaptureMode::Photo => self.take_photo(),
            CaptureMode::Video => self.toggle_recording(),
        }
    }

    fn take_photo(&mut self) {
        let Some(frame) = self.latest_frame.as_ref() else {
            self.toast = Some(Toast::error("No camera frame available yet"));
            return;
        };

        let path = capture_path(&self.output_dir, "photo", "png");
        match save_photo(frame, &path) {
            Ok(()) => {
                self.shutter_flash_at = Some(Instant::now());
                let thumb = frame_thumbnail(frame, THUMB_MAX_DIM).ok().map(|t| {
                    self.ctx.load_texture(
                        format!("jcam-thumb-{}", path.display()),
                        frame_to_color_image(&t),
                        egui::TextureOptions::LINEAR,
                    )
                });
                self.gallery_items.insert(
                    0,
                    GalleryEntry {
                        path: path.clone(),
                        thumb,
                        thumb_failed: false,
                    },
                );
                self.toast = Some(Toast::info(format!("Saved {}", file_name_display(&path))));
            }
            Err(err) => {
                self.toast = Some(Toast::error(format!("Photo failed: {err}")));
            }
        }
    }

    fn toggle_recording(&mut self) {
        if self.recorder.is_some() {
            self.stop_recording();
            return;
        }

        let Some(frame) = self.latest_frame.as_ref() else {
            self.toast = Some(Toast::error("No camera frame available yet"));
            return;
        };

        let fps = self.stream.as_ref().map_or(30, CaptureStream::nominal_fps);
        let path = capture_path(&self.output_dir, "video", "mp4");

        match VideoRecorder::start(path.clone(), frame.width(), frame.height(), fps) {
            Ok(recorder) => {
                self.recorder = Some(recorder);
                self.recording_started_at = Some(Instant::now());
                self.toast = Some(Toast::info(format!(
                    "Recording {}",
                    file_name_display(&path)
                )));
            }
            Err(err) => {
                self.toast = Some(Toast::error(format!("Record start failed: {err}")));
            }
        }
    }

    fn stop_recording(&mut self) {
        self.recording_started_at = None;
        if let Some(recorder) = self.recorder.take() {
            let frames = recorder.frame_count();
            match recorder.finish() {
                Ok(path) => {
                    self.toast = Some(Toast::info(format!(
                        "Saved {} ({frames}f)",
                        file_name_display(&path)
                    )));
                }
                Err(err) => {
                    self.toast = Some(Toast::error(format!("Video finalize failed: {err}")));
                }
            }
        }
    }

    fn open_captures_dir(&mut self) {
        if let Err(err) = fs::create_dir_all(&self.output_dir) {
            self.toast = Some(Toast::error(format!("Cannot create folder: {err}")));
            return;
        }

        let opener = if cfg!(target_os = "macos") {
            "open"
        } else if cfg!(target_os = "windows") {
            "explorer"
        } else {
            "xdg-open"
        };

        if let Err(err) = Command::new(opener).arg(&self.output_dir).spawn() {
            self.toast = Some(Toast::error(format!("Could not open folder: {err}")));
        }
    }
}

impl eframe::App for JCamApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        self.poll_camera();
        self.handle_shortcuts();

        if self.recording_started_at.is_some() {
            ui.ctx().request_repaint_after(Duration::from_millis(250));
        }

        if self.gallery_open {
            self.load_pending_thumbs();
            self.ensure_preview_loaded();

            let actions = gallery::show(
                ui,
                &GalleryState {
                    items: &self.gallery_items,
                    selected: self.selected_photo,
                    preview: self.preview_photo.as_ref().map(|p| &p.texture),
                    preview_dims: self.preview_photo.as_ref().map(|p| p.dims),
                },
            );
            if actions.close {
                self.gallery_open = false;
            }
            if let Some(idx) = actions.select {
                self.selected_photo = idx.min(self.gallery_items.len().saturating_sub(1));
                self.ensure_preview_loaded();
            }
            if actions.prev && self.selected_photo > 0 {
                self.selected_photo -= 1;
                self.ensure_preview_loaded();
            }
            if actions.next && self.selected_photo + 1 < self.gallery_items.len() {
                self.selected_photo += 1;
                self.ensure_preview_loaded();
            }
            if actions.delete_selected {
                self.delete_selected_photo();
            }
            if actions.open_folder {
                self.open_captures_dir();
            }
            return;
        }

        let resolution = self.latest_frame.as_ref().map(|f| (f.width(), f.height()));
        let recording_elapsed = self.recording_started_at.map(|t| t.elapsed());

        if !self.clean_hud {
            let top_actions = top_bar::show(
                ui,
                &TopBarState {
                    devices: &self.devices,
                    selected_device: self.selected_device,
                    resolution,
                    measured_fps: self.measured_fps,
                    recording_elapsed,
                    effects_count: self.pipeline.len(),
                },
            );
            if let Some(idx) = top_actions.switch_device {
                self.open_device(idx);
            }
            if top_actions.refresh_devices {
                self.refresh_devices();
            }

            let latest_thumb = self.gallery_items.first().and_then(|e| e.thumb.as_ref());
            let deck_actions = control_deck::show(
                ui,
                &ControlDeckState {
                    mode: self.mode,
                    is_recording: self.recorder.is_some(),
                    has_frame: self.latest_frame.is_some(),
                    aspect_ratio: self.aspect_ratio,
                    mirror_preview: self.mirror_preview,
                    guide: self.guide,
                    last_thumb: latest_thumb,
                    capture_count: self.gallery_items.len(),
                },
            );
            if let Some(mode) = deck_actions.new_mode
                && self.recorder.is_none()
            {
                self.mode = mode;
            }
            if deck_actions.cycle_aspect_ratio && self.recorder.is_none() {
                self.aspect_ratio = self.aspect_ratio.next();
            }
            if deck_actions.trigger_shutter {
                self.trigger_shutter();
            }
            if deck_actions.toggle_mirror {
                self.mirror_preview = !self.mirror_preview;
            }
            if deck_actions.cycle_guide {
                self.guide = self.guide.next();
            }
            if deck_actions.enter_clean_hud {
                self.clean_hud = true;
            }
            if deck_actions.open_gallery {
                self.open_gallery();
            }
        }

        let vf_actions = viewfinder::show(
            ui,
            &ViewfinderState {
                texture: self.texture.as_ref(),
                mirror_preview: self.mirror_preview,
                guide: self.guide,
                clean_hud: self.clean_hud,
                is_recording: self.recorder.is_some(),
                empty_message: &self.empty_message,
                shutter_flash_at: self.shutter_flash_at,
                toast: self.toast.as_ref(),
            },
        );
        if vf_actions.rescan_clicked {
            self.refresh_devices();
        }
        if vf_actions.exit_clean_hud {
            self.clean_hud = false;
        }
    }

    fn on_exit(&mut self) {
        self.stop_recording();
        self.stream = None;
    }
}

fn load_entry_thumb(ctx: &egui::Context, entry: &mut GalleryEntry) {
    match load_thumbnail(&entry.path, THUMB_MAX_DIM) {
        Ok(frame) => {
            entry.thumb = Some(ctx.load_texture(
                format!("jcam-thumb-{}", entry.path.display()),
                frame_to_color_image(&frame),
                egui::TextureOptions::LINEAR,
            ));
        }
        Err(_) => {
            entry.thumb_failed = true;
        }
    }
}

fn frame_to_color_image(frame: &Frame) -> egui::ColorImage {
    egui::ColorImage::from_rgba_unmultiplied(
        [frame.width() as usize, frame.height() as usize],
        frame.rgba(),
    )
}

fn file_name_display(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string())
}
