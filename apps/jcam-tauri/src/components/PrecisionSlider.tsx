import { useRef, useState } from "react";

interface PrecisionSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  format?: "signed" | "percent";
  onChange: (next: number) => void;
}

export function PrecisionSlider({
  label,
  value,
  min,
  max,
  defaultValue,
  format = "signed",
  onChange,
}: PrecisionSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const span = Math.max(1e-6, max - min);
  const bipolar = min < 0 && max > 0;
  const isModified = Math.abs(value - defaultValue) > 1e-3;
  const norm = Math.max(0, Math.min(1, (value - min) / span));
  const zeroNorm = bipolar ? (0 - min) / span : 0;

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    let next = min + t * span;
    if (bipolar && Math.abs(next) < span * 0.018) {
      next = 0;
    }
    onChange(Math.round(next * 100) / 100);
  };

  const display =
    format === "percent"
      ? `${Math.round(value * 100)}%`
      : `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;

  const fillLeft = Math.min(zeroNorm, norm) * 100;
  const fillWidth = Math.abs(norm - zeroNorm) * 100;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11.5px]">
        <span className={isModified ? "text-[#ebedf0]" : "text-[#848a96]"}>{label}</span>
        <span
          className={`font-telemetry text-[10.5px] ${
            isModified ? "text-[#f5a623]" : "text-[#4e5460]"
          }`}
        >
          {display}
        </span>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onDoubleClick={() => onChange(defaultValue)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging) updateFromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (dragging) {
            e.currentTarget.releasePointerCapture(e.pointerId);
            setDragging(false);
          }
        }}
        onKeyDown={(e) => {
          const step = span * 0.02;
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(Math.max(min, Math.round((value - step) * 100) / 100));
          } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onChange(Math.min(max, Math.round((value + step) * 100) / 100));
          } else if (e.key === "0") {
            e.preventDefault();
            onChange(defaultValue);
          }
        }}
        className="group relative h-5 flex items-center cursor-pointer touch-none outline-none"
      >
        <div className="relative w-full h-[2.5px] rounded-full bg-[#22262f]">
          {bipolar && (
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[1px] h-2 bg-[#4e5460]"
              style={{ left: `${zeroNorm * 100}%` }}
            />
          )}
          <div
            className="absolute top-0 bottom-0 rounded-full bg-[#f5a623]"
            style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
          />
        </div>

        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full border border-[#07080a] transition-transform duration-100 ${
            dragging
              ? "w-3.5 h-3.5 bg-white scale-105"
              : "w-2.5 h-2.5 bg-[#e2e5ea] group-hover:w-3 group-hover:h-3 group-hover:bg-white"
          }`}
          style={{ left: `${norm * 100}%` }}
        />
      </div>
    </div>
  );
}
