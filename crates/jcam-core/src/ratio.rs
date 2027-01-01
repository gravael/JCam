/// Target frame aspect ratio applied uniformly to viewfinder, photo, and video capture.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum AspectRatio {
    #[default]
    Full,
    Ratio16x9,
    Ratio4x3,
    Ratio1x1,
    Ratio3x4,
    Ratio9x16,
    Ratio21x9,
}

impl AspectRatio {
    pub fn next(self) -> Self {
        match self {
            Self::Full => Self::Ratio4x3,
            Self::Ratio4x3 => Self::Ratio1x1,
            Self::Ratio1x1 => Self::Ratio3x4,
            Self::Ratio3x4 => Self::Ratio9x16,
            Self::Ratio9x16 => Self::Ratio21x9,
            Self::Ratio21x9 => Self::Ratio16x9,
            Self::Ratio16x9 => Self::Full,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Full => "FULL",
            Self::Ratio16x9 => "16:9",
            Self::Ratio4x3 => "4:3",
            Self::Ratio1x1 => "1:1",
            Self::Ratio3x4 => "3:4",
            Self::Ratio9x16 => "9:16",
            Self::Ratio21x9 => "21:9",
        }
    }

    /// Computes even-aligned center-crop dimensions `(width, height)` within `src_w x src_h`.
    pub fn crop_dimensions(self, src_w: u32, src_h: u32) -> (u32, u32) {
        let Some((num, den)) = self.fraction() else {
            return (src_w, src_h);
        };
        if src_w == 0 || src_h == 0 {
            return (src_w, src_h);
        }

        let (raw_w, raw_h) =
            if u64::from(src_w) * u64::from(den) > u64::from(src_h) * u64::from(num) {
                let w = (u64::from(src_h) * u64::from(num) / u64::from(den)) as u32;
                (w.min(src_w), src_h)
            } else {
                let h = (u64::from(src_w) * u64::from(den) / u64::from(num)) as u32;
                (src_w, h.min(src_h))
            };

        // Keep even dimensions when possible so yuv420p H.264 video encoding always succeeds.
        let dst_w = if src_w >= 2 {
            (raw_w & !1).max(2)
        } else {
            raw_w.max(1)
        };
        let dst_h = if src_h >= 2 {
            (raw_h & !1).max(2)
        } else {
            raw_h.max(1)
        };
        (dst_w, dst_h)
    }

    fn fraction(self) -> Option<(u32, u32)> {
        match self {
            Self::Full => None,
            Self::Ratio16x9 => Some((16, 9)),
            Self::Ratio4x3 => Some((4, 3)),
            Self::Ratio1x1 => Some((1, 1)),
            Self::Ratio3x4 => Some((3, 4)),
            Self::Ratio9x16 => Some((9, 16)),
            Self::Ratio21x9 => Some((21, 9)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Frame;

    #[test]
    fn computes_even_crop_dimensions_for_1080p() {
        assert_eq!(AspectRatio::Full.crop_dimensions(1920, 1080), (1920, 1080));
        assert_eq!(
            AspectRatio::Ratio16x9.crop_dimensions(1920, 1080),
            (1920, 1080)
        );
        assert_eq!(
            AspectRatio::Ratio4x3.crop_dimensions(1920, 1080),
            (1440, 1080)
        );
        assert_eq!(
            AspectRatio::Ratio1x1.crop_dimensions(1920, 1080),
            (1080, 1080)
        );
        assert_eq!(
            AspectRatio::Ratio3x4.crop_dimensions(1920, 1080),
            (810, 1080)
        );
        assert_eq!(
            AspectRatio::Ratio9x16.crop_dimensions(1920, 1080),
            (606, 1080)
        );
        assert_eq!(
            AspectRatio::Ratio21x9.crop_dimensions(1920, 1080),
            (1920, 822)
        );
    }

    #[test]
    fn center_crop_extracts_middle_pixels() {
        // 4x2 frame where middle 2x2 columns hold distinct values [10, 20]
        let mut rgba = Vec::new();
        for y in 0u8..2 {
            for x in 0u8..4 {
                rgba.extend_from_slice(&[x * 10, y * 10, 0, 255]);
            }
        }
        let frame = Frame::new(4, 2, rgba).unwrap_or_else(|e| panic!("{e}"));
        let cropped = frame.crop_aspect(AspectRatio::Ratio1x1);

        assert_eq!((cropped.width(), cropped.height()), (2, 2));
        // Row 0: x=1 (10), x=2 (20); Row 1: x=1 (10,10), x=2 (20,10)
        assert_eq!(
            cropped.rgba(),
            &[10, 0, 0, 255, 20, 0, 0, 255, 10, 10, 0, 255, 20, 10, 0, 255]
        );
    }
}
