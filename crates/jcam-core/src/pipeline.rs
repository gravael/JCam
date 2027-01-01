use crate::Frame;

/// Extension point for real-time filters, color LUTs, and pixel overlays.
pub trait Effect: Send {
    fn name(&self) -> &str;
    fn apply(&mut self, frame: &mut Frame);
}

/// Ordered chain of frame effects applied before display and recording.
#[derive(Default)]
pub struct FramePipeline {
    effects: Vec<Box<dyn Effect>>,
}

impl FramePipeline {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, effect: Box<dyn Effect>) {
        self.effects.push(effect);
    }

    pub fn process(&mut self, frame: &mut Frame) {
        for effect in &mut self.effects {
            effect.apply(frame);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.effects.is_empty()
    }

    pub fn len(&self) -> usize {
        self.effects.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::CoreError;

    struct InvertRgb;

    impl Effect for InvertRgb {
        fn name(&self) -> &str {
            "invert"
        }

        fn apply(&mut self, frame: &mut Frame) {
            for px in frame.rgba_mut().as_chunks_mut::<4>().0 {
                px[0] = 255 - px[0];
                px[1] = 255 - px[1];
                px[2] = 255 - px[2];
            }
        }
    }

    #[test]
    fn frame_rejects_invalid_dimensions_and_length() {
        assert_eq!(
            Frame::new(0, 10, vec![]),
            Err(CoreError::InvalidDimensions {
                width: 0,
                height: 10
            })
        );
        assert_eq!(
            Frame::new(2, 2, vec![0; 8]),
            Err(CoreError::BufferLengthMismatch {
                expected: 16,
                actual: 8
            })
        );
    }

    #[test]
    fn pipeline_applies_effects_in_order() {
        let mut frame = Frame::new(1, 1, vec![10, 20, 30, 255]).unwrap_or_else(|e| panic!("{e}"));
        let mut pipeline = FramePipeline::new();
        pipeline.push(Box::new(InvertRgb));
        pipeline.process(&mut frame);

        assert_eq!(frame.rgba(), &[245, 235, 225, 255]);
    }
}
