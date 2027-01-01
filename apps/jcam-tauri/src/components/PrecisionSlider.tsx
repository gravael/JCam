import * as Slider from "@radix-ui/react-slider";
import { useState } from "react";

export type SliderTone = "amber" | "warmth" | "tint";

interface PrecisionSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  format?: "signed" | "percent";
  tone?: SliderTone;
  onChange: (next: number) => void;
}

export function PrecisionSlider({
  label,
  value,
  min,
  max,
  defaultValue,
  step = 0.01,
  format = "signed",
  tone = "amber",
  onChange,
}: PrecisionSliderProps) {
  const [scrubbing, setScrubbing] = useState(false);

  const span = Math.max(1e-6, max - min);
  const bipolar = min < 0 && max > 0;
  const isModified = Math.abs(value - defaultValue) > 1e-3;
  const norm = Math.max(0, Math.min(1, (value - min) / span));
  const zeroNorm = bipolar ? (0 - min) / span : 0;

  const fillLeft = Math.min(zeroNorm, norm) * 100;
  const fillWidth = Math.abs(norm - zeroNorm) * 100;

  const display =
    format === "percent"
      ? `${Math.round(value * 100)}%`
      : `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;

  const trackBg =
    tone === "warmth"
      ? "linear-gradient(90deg, rgba(84,148,235,0.48) 0%, rgba(44,48,58,0.85) 50%, rgba(245,166,35,0.58) 100%)"
      : tone === "tint"
        ? "linear-gradient(90deg, rgba(72,196,132,0.45) 0%, rgba(44,48,58,0.85) 50%, rgba(218,92,172,0.52) 100%)"
        : "#20242d";

  const activeFillColor =
    tone === "warmth"
      ? value < 0
        ? "#67a6f8"
        : "#f5a623"
      : tone === "tint"
        ? value < 0
          ? "#55cb8f"
          : "#df6ab3"
        : "#f5a623";

  return (
    <div className="space-y-1">
      <div
        onDoubleClick={() => onChange(defaultValue)}
        title="Double-click to reset"
        className="flex items-center justify-between text-[11.5px] cursor-default"
      >
        <span
          className={`transition-colors duration-150 ${
            scrubbing || isModified ? "text-[#eceef2] font-medium" : "text-[#8a909e]"
          }`}
        >
          {label}
        </span>
        <span
          className={`font-telemetry text-[10.5px] transition-colors duration-150 ${
            scrubbing
              ? "text-white"
              : isModified
                ? "text-[#f5a623]"
                : "text-[#4f5563]"
          }`}
        >
          {display}
        </span>
      </div>

      <Slider.Root
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={([raw]) => {
          if (raw === undefined) return;
          const next = bipolar && Math.abs(raw) < span * 0.014 ? 0 : raw;
          onChange(Math.round(next * 100) / 100);
        }}
        onPointerDown={() => setScrubbing(true)}
        onPointerUp={() => setScrubbing(false)}
        onDoubleClick={() => onChange(defaultValue)}
        aria-label={label}
        className="group relative flex h-5 w-full touch-none select-none items-center cursor-pointer"
      >
        <Slider.Track
          className="relative h-[3px] w-full grow rounded-full overflow-visible"
          style={{ background: trackBg }}
        >
          {bipolar && (
            <span
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[1px] h-2.5 bg-[#535a6a]"
              style={{ left: `${zeroNorm * 100}%` }}
            />
          )}
          <span
            className="pointer-events-none absolute top-0 bottom-0 rounded-full transition-[background-color] duration-150"
            style={{
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
              backgroundColor: activeFillColor,
            }}
          />
          <Slider.Range className="hidden" />
        </Slider.Track>

        <Slider.Thumb
          className={`block rounded-full border border-[#07080a] shadow-[0_1px_4px_rgba(0,0,0,0.65)] outline-none focus-visible:ring-2 focus-visible:ring-[#f5a623]/70 transition-[width,height,background-color,transform] duration-150 ${
            scrubbing
              ? "w-3.5 h-3.5 bg-white scale-105"
              : "w-2.5 h-2.5 bg-[#e2e5ea] group-hover:w-3 group-hover:h-3 group-hover:bg-white"
          }`}
        />
      </Slider.Root>
    </div>
  );
}
