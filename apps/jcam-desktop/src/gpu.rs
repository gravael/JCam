use std::path::PathBuf;
use std::sync::mpsc;

use eframe::egui;
use eframe::egui_wgpu;
use eframe::wgpu;
use jcam_core::{AspectRatio, Frame};
use jcam_effects::{
    BuiltinOverlay, ColorParams, EffectsError, OverlayConfig, OverlayFit, OverlaySource,
    load_overlay_rgba,
};

const SHADER_SOURCE: &str = include_str!("shaders/grade_composite.wgsl");
const UNIFORM_BYTES: usize = 96;

struct TextureResource {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
}

struct ReadbackBuffer {
    buffer: wgpu::Buffer,
    width: u32,
    height: u32,
    padded_bytes_per_row: u32,
}

/// GPU-accelerated real-time camera processor sharing eframe's wgpu device.
///
/// Runs aspect crop, color grading, and overlay compositing in one WGSL pass directly into an
/// `egui::TextureId` (zero CPU pixel copies during live preview), with on-demand readback for
/// photo snaps and video recording.
pub struct GpuProcessor {
    render_state: egui_wgpu::RenderState,
    pipeline: wgpu::RenderPipeline,
    bind_group_layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    uniform_buf: wgpu::Buffer,
    src_tex: Option<TextureResource>,
    ovl_tex: TextureResource,
    loaded_ovl_path: Option<PathBuf>,
    out_tex: Option<TextureResource>,
    out_egui_id: Option<egui::TextureId>,
    bind_group: Option<wgpu::BindGroup>,
    readback: Option<ReadbackBuffer>,
}

impl GpuProcessor {
    pub fn new(render_state: egui_wgpu::RenderState) -> Self {
        let device = &render_state.device;
        let queue = &render_state.queue;

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("jcam-grade-composite-shader"),
            source: wgpu::ShaderSource::Wgsl(SHADER_SOURCE.into()),
        });

        let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("jcam-grade-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("jcam-grade-pipeline-layout"),
            bind_group_layouts: &[Some(&bind_group_layout)],
            immediate_size: 0,
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("jcam-grade-pipeline"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba8Unorm,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("jcam-linear-sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("jcam-grade-uniforms"),
            size: UNIFORM_BYTES as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        // 1x1 transparent fallback texture bound when no PNG overlay is active.
        let ovl_tex = create_sampled_texture(device, "jcam-ovl-empty", 1, 1);
        upload_rgba(queue, &ovl_tex.texture, 1, 1, &[0, 0, 0, 0]);

        Self {
            render_state,
            pipeline,
            bind_group_layout,
            sampler,
            uniform_buf,
            src_tex: None,
            ovl_tex,
            loaded_ovl_path: None,
            out_tex: None,
            out_egui_id: None,
            bind_group: None,
            readback: None,
        }
    }

    /// Ensures the GPU overlay texture matches `source`, decoding & uploading only on change.
    pub fn sync_overlay(&mut self, source: &OverlaySource) -> Result<(), EffectsError> {
        match source {
            OverlaySource::Png(path) => {
                if self.loaded_ovl_path.as_deref() == Some(path.as_path()) {
                    return Ok(());
                }
                let frame = load_overlay_rgba(path)?;
                let tex = create_sampled_texture(
                    &self.render_state.device,
                    "jcam-ovl-png",
                    frame.width(),
                    frame.height(),
                );
                upload_rgba(
                    &self.render_state.queue,
                    &tex.texture,
                    frame.width(),
                    frame.height(),
                    frame.rgba(),
                );
                self.ovl_tex = tex;
                self.loaded_ovl_path = Some(path.clone());
                self.bind_group = None;
            }
            OverlaySource::None | OverlaySource::Builtin(_) => {
                if self.loaded_ovl_path.is_some() {
                    let tex =
                        create_sampled_texture(&self.render_state.device, "jcam-ovl-empty", 1, 1);
                    upload_rgba(&self.render_state.queue, &tex.texture, 1, 1, &[0, 0, 0, 0]);
                    self.ovl_tex = tex;
                    self.loaded_ovl_path = None;
                    self.bind_group = None;
                }
            }
        }
        Ok(())
    }

    /// Uploads a new raw camera frame and runs the GPU crop/grade/overlay pass.
    pub fn upload_and_render(
        &mut self,
        frame: &Frame,
        ratio: AspectRatio,
        color: &ColorParams,
        overlay: &OverlayConfig,
        frame_seed: u32,
    ) {
        let src_recreated = self
            .src_tex
            .as_ref()
            .is_none_or(|t| t.width != frame.width() || t.height != frame.height());
        if src_recreated {
            self.src_tex = Some(create_sampled_texture(
                &self.render_state.device,
                "jcam-src-frame",
                frame.width(),
                frame.height(),
            ));
            self.bind_group = None;
        }

        if let Some(src) = self.src_tex.as_ref() {
            upload_rgba(
                &self.render_state.queue,
                &src.texture,
                frame.width(),
                frame.height(),
                frame.rgba(),
            );
        }

        self.render_current(ratio, color, overlay, frame_seed);
    }

    /// Re-runs the GPU pass on the already uploaded camera texture (instant slider feedback).
    pub fn render_current(
        &mut self,
        ratio: AspectRatio,
        color: &ColorParams,
        overlay: &OverlayConfig,
        frame_seed: u32,
    ) {
        let Some(src) = self.src_tex.as_ref() else {
            return;
        };
        let (src_w, src_h) = (src.width, src.height);
        let (out_w, out_h) = ratio.crop_dimensions(src_w, src_h);

        let out_changed = self
            .out_tex
            .as_ref()
            .is_none_or(|t| t.width != out_w || t.height != out_h);
        if out_changed {
            let tex = create_output_texture(&self.render_state.device, out_w, out_h);
            let mut renderer = self.render_state.renderer.write();
            match self.out_egui_id {
                Some(id) => renderer.update_egui_texture_from_wgpu_texture(
                    &self.render_state.device,
                    &tex.view,
                    wgpu::FilterMode::Linear,
                    id,
                ),
                None => {
                    let id = renderer.register_native_texture(
                        &self.render_state.device,
                        &tex.view,
                        wgpu::FilterMode::Linear,
                    );
                    self.out_egui_id = Some(id);
                }
            }
            drop(renderer);
            self.out_tex = Some(tex);
        }

        if self.bind_group.is_none() {
            self.bind_group = Some(self.render_state.device.create_bind_group(
                &wgpu::BindGroupDescriptor {
                    label: Some("jcam-grade-bg"),
                    layout: &self.bind_group_layout,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(&src.view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(&self.ovl_tex.view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::Sampler(&self.sampler),
                        },
                        wgpu::BindGroupEntry {
                            binding: 3,
                            resource: self.uniform_buf.as_entire_binding(),
                        },
                    ],
                },
            ));
        }

        let uniforms = pack_uniforms(
            (src_w, src_h),
            (out_w, out_h),
            color,
            overlay,
            (self.ovl_tex.width, self.ovl_tex.height),
            frame_seed,
        );
        self.render_state
            .queue
            .write_buffer(&self.uniform_buf, 0, &uniforms);

        let (Some(out), Some(bg)) = (self.out_tex.as_ref(), self.bind_group.as_ref()) else {
            return;
        };

        let mut encoder =
            self.render_state
                .device
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("jcam-grade-encoder"),
                });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("jcam-grade-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &out.view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, bg, &[]);
            pass.draw(0..3, 0..1);
        }
        self.render_state.queue.submit([encoder.finish()]);
    }

    /// Returns the rendered GPU viewfinder texture ID and pixel dimensions.
    pub fn output(&self) -> Option<(egui::TextureId, (u32, u32))> {
        let id = self.out_egui_id?;
        let out = self.out_tex.as_ref()?;
        Some((id, (out.width, out.height)))
    }

    /// Clears source texture state (e.g., when switching or disconnecting cameras).
    pub fn clear_frame(&mut self) {
        self.src_tex = None;
        self.bind_group = None;
    }

    /// Reads the rendered GPU output back to CPU RGBA bytes (used only on photo snap & recording).
    pub fn readback_frame(&mut self) -> Option<Frame> {
        let out = self.out_tex.as_ref()?;
        let (w, h) = (out.width, out.height);
        let unpadded = w * 4;
        let padded = align_bytes_per_row(unpadded);

        let needs_buf = self
            .readback
            .as_ref()
            .is_none_or(|rb| rb.width != w || rb.height != h);
        if needs_buf {
            let buffer = self
                .render_state
                .device
                .create_buffer(&wgpu::BufferDescriptor {
                    label: Some("jcam-readback-buf"),
                    size: u64::from(padded) * u64::from(h),
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                });
            self.readback = Some(ReadbackBuffer {
                buffer,
                width: w,
                height: h,
                padded_bytes_per_row: padded,
            });
        }

        let rb = self.readback.as_ref()?;
        let mut encoder =
            self.render_state
                .device
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("jcam-readback-encoder"),
                });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &out.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &rb.buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(rb.padded_bytes_per_row),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        let sub_idx = self.render_state.queue.submit([encoder.finish()]);

        let slice = rb.buffer.slice(..);
        let (tx, rx) = mpsc::sync_channel(1);
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        let _ = self.render_state.device.poll(wgpu::PollType::Wait {
            submission_index: Some(sub_idx),
            timeout: None,
        });

        rx.recv().ok().and_then(Result::ok)?;

        let Ok(mapped) = slice.get_mapped_range() else {
            rb.buffer.unmap();
            return None;
        };
        let mut rgba = Vec::with_capacity((unpadded * h) as usize);
        if rb.padded_bytes_per_row == unpadded {
            rgba.extend_from_slice(&mapped);
        } else {
            let stride = rb.padded_bytes_per_row as usize;
            let row_len = unpadded as usize;
            for row in 0..h as usize {
                let start = row * stride;
                rgba.extend_from_slice(&mapped[start..start + row_len]);
            }
        }
        drop(mapped);
        rb.buffer.unmap();

        Frame::new(w, h, rgba).ok()
    }
}

impl Drop for GpuProcessor {
    fn drop(&mut self) {
        if let Some(id) = self.out_egui_id.take() {
            self.render_state.renderer.write().free_texture(&id);
        }
    }
}

fn create_sampled_texture(
    device: &wgpu::Device,
    label: &str,
    width: u32,
    height: u32,
) -> TextureResource {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    TextureResource {
        texture,
        view,
        width,
        height,
    }
}

fn create_output_texture(device: &wgpu::Device, width: u32, height: u32) -> TextureResource {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("jcam-out-frame"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT
            | wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    TextureResource {
        texture,
        view,
        width,
        height,
    }
}

fn upload_rgba(queue: &wgpu::Queue, texture: &wgpu::Texture, width: u32, height: u32, rgba: &[u8]) {
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        rgba,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(width * 4),
            rows_per_image: Some(height),
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
}

fn align_bytes_per_row(unpadded: u32) -> u32 {
    let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    unpadded.div_ceil(align) * align
}

fn pack_uniforms(
    src_dims: (u32, u32),
    out_dims: (u32, u32),
    color: &ColorParams,
    overlay: &OverlayConfig,
    ovl_dims: (u32, u32),
    frame_seed: u32,
) -> [u8; UNIFORM_BYTES] {
    let (src_w, src_h) = (src_dims.0.max(1) as f32, src_dims.1.max(1) as f32);
    let (out_w, out_h) = (out_dims.0.max(1) as f32, out_dims.1.max(1) as f32);

    let u_size = (out_w / src_w).clamp(0.0, 1.0);
    let v_size = (out_h / src_h).clamp(0.0, 1.0);
    let u_min = (1.0 - u_size) * 0.5;
    let v_min = (1.0 - v_size) * 0.5;

    let ovl_mode: f32 = match &overlay.source {
        OverlaySource::None => 0.0,
        OverlaySource::Png(_) => match overlay.fit {
            OverlayFit::Stretch => 1.0,
            OverlayFit::Sticker => 2.0,
        },
        OverlaySource::Builtin(BuiltinOverlay::CinemaFrame) => 3.0,
        OverlaySource::Builtin(BuiltinOverlay::InstantBorder) => 4.0,
    };
    let png_aspect = ovl_dims.0.max(1) as f32 / ovl_dims.1.max(1) as f32;

    let floats: [f32; 24] = [
        // grade_a
        2.0_f32.powf(color.exposure.clamp(-2.0, 2.0)),
        (1.0 + color.contrast.clamp(-0.9, 1.5)).max(0.1),
        (1.0 + color.saturation.clamp(-1.0, 1.5)).max(0.0),
        color.fade.clamp(0.0, 1.0) * 0.16,
        // grade_b
        1.0 + color.temperature.clamp(-1.0, 1.0) * 0.18,
        1.0 - color.tint.clamp(-1.0, 1.0) * 0.14,
        1.0 - color.temperature.clamp(-1.0, 1.0) * 0.18,
        color.vignette.clamp(0.0, 1.0),
        // grade_c
        color.grain.clamp(0.0, 1.0) * 0.14,
        (frame_seed % 4096) as f32,
        out_w,
        out_h,
        // crop_uv
        u_min,
        v_min,
        u_size,
        v_size,
        // overlay_a
        ovl_mode,
        overlay.opacity.clamp(0.0, 1.0),
        overlay.scale.clamp(0.1, 2.0),
        png_aspect,
        // overlay_b
        overlay.offset_x.clamp(-1.0, 1.0),
        overlay.offset_y.clamp(-1.0, 1.0),
        0.0,
        0.0,
    ];

    let mut out = [0u8; UNIFORM_BYTES];
    for (idx, val) in floats.iter().enumerate() {
        out[idx * 4..(idx + 1) * 4].copy_from_slice(&val.to_ne_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn row_alignment_matches_wgpu_256_byte_requirement() {
        assert_eq!(align_bytes_per_row(1920 * 4), 7680);
        assert_eq!(align_bytes_per_row(606 * 4), 2560);
        assert_eq!(align_bytes_per_row(256), 256);
    }

    #[test]
    fn uniform_buffer_packs_exact_96_bytes_with_centered_crop_uv() {
        let bytes = pack_uniforms(
            (1920, 1080),
            (1080, 1080),
            &ColorParams::default(),
            &OverlayConfig::default(),
            (1, 1),
            0,
        );
        assert_eq!(bytes.len(), 96);
        let u_min = f32::from_ne_bytes([bytes[48], bytes[49], bytes[50], bytes[51]]);
        let u_size = f32::from_ne_bytes([bytes[56], bytes[57], bytes[58], bytes[59]]);
        assert!((u_size - 1080.0 / 1920.0).abs() < 1e-5);
        assert!((u_min - (1.0 - u_size) * 0.5).abs() < 1e-5);
    }
}
