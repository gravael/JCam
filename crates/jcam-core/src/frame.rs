use crate::{AspectRatio, CoreError};

/// Raw RGBA8 video/image frame passed between capture, effects, preview, and recording.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Frame {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

impl Frame {
    /// Creates a validated RGBA8 frame.
    pub fn new(width: u32, height: u32, rgba: Vec<u8>) -> Result<Self, CoreError> {
        if width == 0 || height == 0 {
            return Err(CoreError::InvalidDimensions { width, height });
        }
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|pixels| pixels.checked_mul(4))
            .ok_or(CoreError::InvalidDimensions { width, height })?;

        if rgba.len() != expected {
            return Err(CoreError::BufferLengthMismatch {
                expected,
                actual: rgba.len(),
            });
        }

        Ok(Self {
            width,
            height,
            rgba,
        })
    }

    pub fn width(&self) -> u32 {
        self.width
    }

    pub fn height(&self) -> u32 {
        self.height
    }

    pub fn rgba(&self) -> &[u8] {
        &self.rgba
    }

    pub fn rgba_mut(&mut self) -> &mut [u8] {
        &mut self.rgba
    }

    /// Consumes the frame and returns its backing RGBA buffer for reuse.
    pub fn into_rgba(self) -> Vec<u8> {
        self.rgba
    }

    /// Returns a center-cropped frame matching `ratio` (zero-copy move if dimensions already match).
    pub fn crop_aspect(self, ratio: AspectRatio) -> Self {
        let (dst_w, dst_h) = ratio.crop_dimensions(self.width, self.height);
        if dst_w == self.width && dst_h == self.height {
            return self;
        }

        let x_offset = ((self.width - dst_w) / 2) as usize;
        let y_offset = ((self.height - dst_h) / 2) as usize;
        let src_stride = self.width as usize * 4;
        let dst_stride = dst_w as usize * 4;

        let mut cropped = Vec::with_capacity(dst_stride * dst_h as usize);
        for row in 0..dst_h as usize {
            let start = (y_offset + row) * src_stride + x_offset * 4;
            cropped.extend_from_slice(&self.rgba[start..start + dst_stride]);
        }

        Self {
            width: dst_w,
            height: dst_h,
            rgba: cropped,
        }
    }
}
