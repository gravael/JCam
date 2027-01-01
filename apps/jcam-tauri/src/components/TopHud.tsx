import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArrowsClockwiseIcon, CaretDownIcon, CheckIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { formatTimecode, type DeviceDto } from "../lib/types";
import { CameraTypeIcon, cameraKindLabel, classifyCamera } from "./CameraIcon";
import { Tip } from "./Tip";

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
  const [spinCount, setSpinCount] = useState(0);

  const activeDevice =
    selectedDevice !== null ? (devices.find((d) => d.idx === selectedDevice) ?? null) : null;
  const activeKind = classifyCamera(activeDevice?.name);

  return (
    <motion.header
      initial={{ y: -40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: -36, opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      className="h-11 shrink-0 px-3.5 bg-[#0f1115] border-b border-[#1c1f27] grid grid-cols-[1fr_auto_1fr] items-center"
    >
      {/* Left: icon-first camera chooser dropdown + animated rescan */}
      <div className="flex items-center gap-1 min-w-0">
        <DropdownMenu.Root>
          <Tip label={activeDevice ? `${activeDevice.name} · ${cameraKindLabel(activeKind)}` : "No camera"} side="bottom">
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="h-8 max-w-[270px] px-2.5 rounded-lg flex items-center gap-2 text-[12.5px] font-medium text-[#eceef2] hover:bg-[#191d25] data-[state=open]:bg-[#1c2029] transition-colors outline-none cursor-pointer"
              >
                <CameraTypeIcon
                  name={activeDevice?.name}
                  size={16}
                  active={activeDevice !== null}
                  className={activeDevice ? "text-[#f5a623] shrink-0" : "text-[#5a6170] shrink-0"}
                />
                <span className="truncate">
                  {activeDevice ? activeDevice.name : "No camera"}
                </span>
                {devices.length > 0 && (
                  <CaretDownIcon size={12} className="shrink-0 text-[#7d8494]" />
                )}
              </button>
            </DropdownMenu.Trigger>
          </Tip>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="start"
              sideOffset={6}
              className="z-50 min-w-[268px] p-1.5 rounded-xl bg-[#14171d] border border-[#252a35] shadow-[0_16px_40px_rgba(0,0,0,0.55)]"
            >
              <div className="px-2.5 py-1 font-telemetry text-[10px] tracking-wider text-[#5a6170]">
                CAMERAS
              </div>
              {devices.length === 0 ? (
                <div className="px-2.5 py-2 text-[12px] text-[#6d7484]">
                  No capture devices found
                </div>
              ) : (
                devices.map((dev) => {
                  const isSelected = dev.idx === selectedDevice;
                  const kind = classifyCamera(dev.name);
                  return (
                    <DropdownMenu.Item
                      key={dev.idx}
                      onSelect={() => {
                        if (!isSelected) onSelectDevice(dev.idx);
                      }}
                      className={`px-2.5 py-2 rounded-lg flex items-center gap-2.5 outline-none cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-[#f5a623]/12 text-[#eceef2]"
                          : "text-[#b6bcc8] hover:bg-[#1c2029] hover:text-white focus:bg-[#1c2029]"
                      }`}
                    >
                      <CameraTypeIcon
                        name={dev.name}
                        size={17}
                        active={isSelected}
                        className={isSelected ? "text-[#f5a623] shrink-0" : "text-[#7d8494] shrink-0"}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-medium truncate">{dev.name}</div>
                        <div className="font-telemetry text-[10px] text-[#6a7180]">
                          {cameraKindLabel(kind)} · #{dev.idx}
                        </div>
                      </div>
                      {isSelected && (
                        <CheckIcon size={14} weight="bold" className="text-[#f5a623] shrink-0" />
                      )}
                    </DropdownMenu.Item>
                  );
                })
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <Tip label="Rescan cameras" side="bottom">
          <button
            type="button"
            onClick={() => {
              setSpinCount((c) => c + 1);
              onRescan();
            }}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
          >
            <motion.span
              animate={{ rotate: spinCount * 360 }}
              transition={{ duration: 0.45, ease: [0.2, 0, 0, 1] }}
              className="flex items-center justify-center"
            >
              <ArrowsClockwiseIcon size={15} />
            </motion.span>
          </button>
        </Tip>
      </div>

      {/* Center: hardware tally indicator strictly while recording */}
      <div className="flex items-center justify-center">
        <AnimatePresence>
          {recordingSeconds !== null && (
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
              className="px-2.5 py-0.5 rounded-md bg-[#381111] border border-[#e53935]/60 flex items-center gap-2"
            >
              <span className="w-2 h-2 rounded-full bg-[#e53935]" />
              <span className="font-telemetry text-[11.5px] font-semibold text-white">
                {formatTimecode(recordingSeconds)}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right: tabular optical telemetry */}
      <div className="flex items-center justify-end gap-3 font-telemetry text-[11.5px]">
        <AnimatePresence>
          {effectsCount > 0 && (
            <motion.span
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="px-1.5 py-0.5 rounded bg-[#f5a623]/12 text-[#f5a623] text-[10.5px] font-medium"
            >
              FX {effectsCount}
            </motion.span>
          )}
        </AnimatePresence>
        {outputDims && (
          <>
            <span className="text-[#7d8494]">
              {outputDims[0]}x{outputDims[1]}
            </span>
            <span className="text-[#eceef2] font-medium">{measuredFps.toFixed(1)} FPS</span>
          </>
        )}
      </div>
    </motion.header>
  );
}
