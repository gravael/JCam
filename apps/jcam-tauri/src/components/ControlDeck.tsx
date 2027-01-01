import {
  ApertureIcon,
  CornersOutIcon,
  CrosshairIcon,
  FlipHorizontalIcon,
  FrameCornersIcon,
  GridFourIcon,
  ImagesIcon,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import type { AspectRatioLabel, CaptureMode, GuideOverlay, PhotoDto } from "../lib/types";
import { Tip } from "./Tip";

interface ControlDeckProps {
  mode: CaptureMode;
  isRecording: boolean;
  hasFrame: boolean;
  aspectRatio: AspectRatioLabel;
  mirror: boolean;
  guide: GuideOverlay;
  studioActive: boolean;
  photos: PhotoDto[];
  onChangeMode: (mode: CaptureMode) => void;
  onShutter: () => void;
  onCycleRatio: () => void;
  onToggleMirror: () => void;
  onCycleGuide: () => void;
  onToggleStudio: () => void;
  onEnterCleanHud: () => void;
  onOpenGallery: () => void;
}

export function ControlDeck({
  mode,
  isRecording,
  hasFrame,
  aspectRatio,
  mirror,
  guide,
  studioActive,
  photos,
  onChangeMode,
  onShutter,
  onCycleRatio,
  onToggleMirror,
  onCycleGuide,
  onToggleStudio,
  onEnterCleanHud,
  onOpenGallery,
}: ControlDeckProps) {
  const latestPhoto = photos[0] ?? null;
  const shutterEnabled = hasFrame || isRecording;

  return (
    <motion.footer
      initial={{ y: 96, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 88, opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
      className="h-[106px] shrink-0 px-5 py-2 bg-[#0f1115] border-t border-[#1c1f27] grid grid-cols-[1fr_auto_1fr] items-center"
    >
      {/* Left: mobile-style latest capture gallery thumbnail */}
      <div className="flex items-center">
        <Tip label="Gallery" side="top">
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.94 }}
            transition={{ type: "spring", stiffness: 520, damping: 32 }}
            onClick={onOpenGallery}
            className="relative w-12 h-12 rounded-xl bg-[#08090c] border border-[#242934] hover:border-[#596070] overflow-hidden flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] cursor-pointer"
          >
            {latestPhoto ? (
              <motion.img
                key={latestPhoto.fileName}
                initial={{ opacity: 0, scale: 1.08 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                src={latestPhoto.url}
                alt="Latest capture"
                className="w-full h-full object-cover"
              />
            ) : (
              <ImagesIcon size={18} className="text-[#4a505e]" />
            )}
            {photos.length > 0 && (
              <span className="absolute right-1 bottom-1 px-1 rounded bg-[#07080a]/85 font-telemetry text-[9.5px] leading-tight text-[#eceef2]">
                {photos.length}
              </span>
            )}
          </motion.button>
        </Tip>
      </div>

      {/* Center: sliding mode underline + spring-morphed tactile shutter */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-6">
          {(["photo", "video"] as const).map((candidate) => {
            const active = mode === candidate;
            const disabled = isRecording && !active;
            const activeColor = candidate === "photo" ? "text-[#f5a623]" : "text-[#e53935]";
            const barColor = candidate === "photo" ? "bg-[#f5a623]" : "bg-[#e53935]";
            return (
              <button
                key={candidate}
                type="button"
                disabled={disabled}
                onClick={() => onChangeMode(candidate)}
                className={`relative pb-1 text-[10.5px] font-semibold tracking-[0.12em] uppercase transition-colors ${
                  active
                    ? activeColor
                    : disabled
                      ? "text-[#3f4552] cursor-default"
                      : "text-[#7d8494] hover:text-[#eceef2] cursor-pointer"
                }`}
              >
                {candidate}
                {active && (
                  <motion.span
                    layoutId="jcamModeBar"
                    transition={{ type: "spring", stiffness: 520, damping: 36 }}
                    className={`absolute left-1/2 -translate-x-1/2 bottom-0 w-5 h-[1.8px] rounded-full ${barColor}`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <Tip
          label={
            mode === "photo"
              ? "Capture photo"
              : isRecording
                ? "Stop recording"
                : "Start recording"
          }
          shortcut="Space"
        >
          <motion.button
            type="button"
            disabled={!shutterEnabled}
            whileHover={shutterEnabled ? { scale: 1.04 } : undefined}
            whileTap={shutterEnabled ? { scale: 0.91 } : undefined}
            transition={{ type: "spring", stiffness: 560, damping: 30 }}
            onClick={onShutter}
            className={`w-[54px] h-[54px] rounded-full border-[2.2px] flex items-center justify-center transition-colors ${
              shutterEnabled
                ? "border-[#e2e5ea] hover:border-white cursor-pointer"
                : "border-[#383d48] cursor-not-allowed"
            }`}
          >
            <motion.span
              animate={{
                width: mode === "video" && isRecording ? 19 : 39,
                height: mode === "video" && isRecording ? 19 : 39,
                borderRadius: mode === "video" && isRecording ? 5 : 999,
                backgroundColor:
                  mode === "photo"
                    ? shutterEnabled
                      ? "#f6f7f9"
                      : "#1f232b"
                    : shutterEnabled
                      ? "#e53935"
                      : "#381111",
              }}
              transition={{ type: "spring", stiffness: 480, damping: 32 }}
              className="block"
            />
          </motion.button>
        </Tip>
      </div>

      {/* Right: borderless Phosphor optical tools */}
      <div className="flex items-center justify-end gap-1.5">
        <DeckIconButton
          active={studioActive}
          label="Filter & Overlay Studio"
          shortcut="E"
          onClick={onToggleStudio}
        >
          <ApertureIcon size={18} weight={studioActive ? "duotone" : "regular"} />
        </DeckIconButton>

        <Tip
          label={isRecording ? "Aspect ratio locked while recording" : "Aspect ratio"}
          shortcut={isRecording ? undefined : "R"}
        >
          <motion.button
            type="button"
            disabled={isRecording}
            whileTap={!isRecording ? { scale: 0.94 } : undefined}
            onClick={onCycleRatio}
            className={`h-9 min-w-[46px] px-2.5 rounded-lg font-telemetry text-[11px] font-medium transition-colors ${
              isRecording
                ? "text-[#4a505e] cursor-not-allowed"
                : aspectRatio !== "FULL"
                  ? "text-[#f5a623] bg-[#f5a623]/12 hover:bg-[#f5a623]/18 cursor-pointer"
                  : "text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] cursor-pointer"
            }`}
          >
            {aspectRatio}
          </motion.button>
        </Tip>

        <DeckIconButton active={mirror} label="Mirror preview" shortcut="F" onClick={onToggleMirror}>
          <FlipHorizontalIcon size={18} weight={mirror ? "duotone" : "regular"} />
        </DeckIconButton>

        <DeckIconButton
          active={guide !== "off"}
          label={`Composition guide (${guide})`}
          shortcut="G"
          onClick={onCycleGuide}
        >
          {guide === "cross" ? (
            <CrosshairIcon size={18} weight="duotone" />
          ) : guide === "safe" ? (
            <FrameCornersIcon size={18} weight="duotone" />
          ) : (
            <GridFourIcon size={18} weight={guide === "thirds" ? "duotone" : "regular"} />
          )}
        </DeckIconButton>

        <DeckIconButton active={false} label="Clean viewfinder" shortcut="H" onClick={onEnterCleanHud}>
          <CornersOutIcon size={18} />
        </DeckIconButton>
      </div>
    </motion.footer>
  );
}

function DeckIconButton({
  active,
  label,
  shortcut,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  shortcut?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tip label={label} shortcut={shortcut}>
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={{ duration: 0.1 }}
        onClick={onClick}
        className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          active
            ? "text-[#f5a623] bg-[#f5a623]/12 hover:bg-[#f5a623]/18"
            : "text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25]"
        }`}
      >
        {children}
      </motion.button>
    </Tip>
  );
}
