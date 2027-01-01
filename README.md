# JCam

Modular native desktop camera application written in Rust.

## Workspace Layout

```text
JCam/
├── Cargo.toml                 # Virtual workspace manifest, shared deps & lints
├── rustfmt.toml               # Formatting config
├── crates/
│   ├── jcam-core/             # Frame, AspectRatio, Effect trait, FramePipeline (zero I/O or UI deps)
│   ├── jcam-capture/          # Native webcam discovery & background capture thread (nokhwa + V4L2)
│   ├── jcam-effects/          # Real-time color grading, JSON presets, PNG & built-in overlays
│   └── jcam-media/            # Photo (PNG/JPEG), thumbnails, & Video (MP4 via ffmpeg)
└── apps/
    ├── jcam-tauri/            # Primary Tauri v2 + React + WebGL2 + Tailwind desktop app
    │   ├── src/               # Optical UI components, precision sliders, WebGL2 GPU shader
    │   └── src-tauri/         # Rust Tauri backend + local MJPEG/media HTTP server
    └── jcam-desktop/          # Pure-Rust egui/wgpu desktop app
        └── src/
            ├── main.rs        # Window setup and launch
            ├── app.rs         # App state, capture actions, gallery state, shortcuts
            ├── gpu.rs         # Single-pass wgpu crop/grade/overlay pipeline & readback
            ├── shaders/       # WGSL fragment shaders (extensible for custom shader filters)
            └── ui/
                ├── mod.rs          # CaptureMode, GuideOverlay, Toast, timecode & layout tests
                ├── theme.rs        # Optical matte palette & egui Visuals
                ├── top_bar.rs      # Camera picker, live tally timecode, resolution/FPS HUD
                ├── viewfinder.rs   # Aspect-fitted feed, composition guides, shutter flash, toast
                ├── control_deck.rs # Gallery thumb, mode switch, shutter, FX/aspect/mirror/grid/HUD tools
                ├── gallery.rs      # In-app photo preview stage & scrollable filmstrip
                ├── studio.rs       # Right-side Filter & Overlay Creator drawer
                └── widgets.rs      # Custom-painted shutter release, mode switch, optical vector icons
```

Dependency direction is strictly acyclic: `apps/jcam-desktop` -> `jcam-capture`, `jcam-media`, `jcam-core` -> `jcam-core`.

## Shortcuts

- `Space` — Capture photo or start/stop video recording
- `M` — Toggle Photo / Video mode
- `R` — Cycle aspect ratio (`FULL`, `4:3`, `1:1`, `3:4`, `9:16`, `21:9`, `16:9`)
- `G` — Cycle composition guides (`Off`, `3x3`, `Crosshair`, `Broadcast Safe`)
- `E` — Toggle Filter & Overlay Studio drawer
- `F` — Mirror preview horizontally
- `H` / `Esc` — Toggle clean viewfinder HUD
- Gallery: `Left` / `Right` browse photos, `Delete` / `Backspace` remove photo, `Esc` return to camera

## Prerequisites

- Rust toolchain (Edition 2024)
- Linux: `libv4l` + `libclang` (for V4L2 bindings)
- `ffmpeg` in `PATH` (for MP4 video recording)

## Commands

```bash
cd apps/jcam-tauri && npm run tauri:dev   # Launch Tauri v2 + React/WebGL2 desktop app
cargo run                                 # Launch pure-Rust egui desktop app
cargo test --workspace                    # Run all workspace unit tests
cargo clippy --workspace                  # Run workspace lints
```

Captures save into `captures/` in the current working directory.

## Extending with Filters & Overlays

1. Create a new crate under `crates/jcam-effects/` depending only on `jcam-core`.
2. Implement `jcam_core::Effect` (`name` + `apply(&mut self, frame: &mut Frame)`).
3. Push instances into `JCamApp::pipeline` (`FramePipeline`) — every frame runs through the pipeline before preview, photo capture, and video encoding.
4. For non-destructive viewfinder overlays (histograms, focus peaking, custom framelines), add a painter pass in `apps/jcam-desktop/src/ui/viewfinder.rs`.
