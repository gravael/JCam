import { useEffect, useRef, useState } from "react";
import { formatTimecode, type DeviceDto } from "../lib/types";
import { ChevronDownIcon, RefreshIcon } from "./Icons";

interface TopHudProps {
  devices: DeviceDto[];
  selectedDevice: number | null;
  outputDims: [number, number] | null;
  measuredFps: number;
  recordingSeconds: number | null;
  effectsCount: number;
  onSelectDevice: (idx: number) => void;
  onRescan: () => void;
}

export function TopHud({
  devices,
  selectedDevice,
  outputDims,
  measuredFps,
  recordingSeconds,
  effectsCount,
  onSelectDevice,
  onRescan,
}: TopHudProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [menuOpen]);

  const currentLabel =
    selectedDevice !== null
      ? (devices.find((d) => d.idx === selectedDevice)?.label ?? "No camera")
      : "No camera";

  return (
    <header className="h-10 shrink-0 px-3.5 bg-[#0d0e11] border-b border-[#1c1f26] grid grid-cols-[1fr_auto_1fr] items-center">
      {/* Left: borderless camera picker + rescan icon */}
      <div className="flex items-center gap-1 min-w-0">
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => devices.length > 0 && setMenuOpen((o) => !o)}
            className="h-7 max-w-[260px] px-2 rounded-md flex items-center gap-1.5 text-[12.5px] text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
          >
            <span className="truncate">{currentLabel}</span>
            {devices.length > 0 && <ChevronDownIcon className="w-3.5 h-3.5 shrink-0 text-[#848a96]" />}
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-8 z-40 min-w-[240px] py-1 rounded-lg bg-[#14161b] border border-[#242832] shadow-xl">
              {devices.map((dev) => {
                const active = dev.idx === selectedDevice;
                return (
                  <button
                    key={dev.idx}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      if (!active) onSelectDevice(dev.idx);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-[12px] transition-colors cursor-pointer ${
                      active
                        ? "text-[#f5a623] bg-[#f5a623]/10"
                        : "text-[#c8cdd6] hover:bg-[#1e222b] hover:text-white"
                    }`}
                  >
                    {dev.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          title="Rescan cameras"
          onClick={onRescan}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center: live tally timecode strictly while recording */}
      <div className="flex items-center justify-center">
        {recordingSeconds !== null && (
          <div className="px-2.5 py-0.5 rounded bg-[#381111] border border-[#e53935]/60 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#e53935]" />
            <span className="font-telemetry text-[11.5px] font-semibold text-white">
              {formatTimecode(recordingSeconds)}
            </span>
          </div>
        )}
      </div>

      {/* Right: crisp tabular optical telemetry */}
      <div className="flex items-center justify-end gap-3 font-telemetry text-[11.5px]">
        {effectsCount > 0 && (
          <span className="text-[#f5a623] text-[11px]">FX {effectsCount}</span>
        )}
        {outputDims && (
          <>
            <span className="text-[#848a96]">
              {outputDims[0]}x{outputDims[1]}
            </span>
            <span className="text-[#ebedf0]">{measuredFps.toFixed(1)} FPS</span>
          </>
        )}
      </div>
    </header>
  );
}
