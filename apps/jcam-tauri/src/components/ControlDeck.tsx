import type { AspectRatioLabel, CaptureMode, GuideOverlay, PhotoDto } from "../lib/types";
import { CleanFrameIcon, FilterRingsIcon, GridIcon, MirrorIcon } from "./Icons";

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
    <footer className="h-[96px] shrink-0 px-5 bg-[#0d0e11] border-t border-[#1c1f26] grid grid-cols-[1fr_auto_1fr] items-center">
      {/* Left: mobile-style latest photo gallery thumbnail */}
      <div className="flex items-center">
        <button
          type="button"
          title="Gallery"
          onClick={onOpenGallery}
          className="relative w-11 h-11 rounded-[7px] bg-[#07080a] border border-[#22262f] hover:border-[#6a7180] overflow-hidden flex items-center justify-center transition-colors cursor-pointer"
        >
          {latestPhoto ? (
            <img
              src={latestPhoto.url}
              alt="Latest capture"
              className="w-full h-full object-cover"
            />
          ) : (
            <svg
              className="w-5 h-5 text-[#3e4450]"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            >
              <path d="M3 7V3h4M17 7V3h-4M3 13v4h4M17 13v4h-4" />
            </svg>
          )}
          {photos.length > 0 && (
            <span className="absolute right-0.5 bottom-0.5 px-1 rounded-[3px] bg-[#07080a]/85 font-telemetry text-[9.5px] leading-tight text-[#ebedf0]">
              {photos.length}
            </span>
          )}
        </button>
      </div>

      {/* Center: borderless mode switch + tactile shutter release */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-5">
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
                className={`relative pb-1 text-[10.5px] font-semibold tracking-wider uppercase transition-colors ${
                  active
                    ? activeColor
                    : disabled
                      ? "text-[#3f4552] cursor-default"
                      : "text-[#848a96] hover:text-[#ebedf0] cursor-pointer"
                }`}
              >
                {candidate}
                {active && (
                  <span
                    className={`absolute left-1/2 -translate-x-1/2 bottom-0 w-5 h-[1.5px] rounded-full ${barColor}`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!shutterEnabled}
          onClick={onShutter}
          title={
            mode === "photo"
              ? "Capture photo (Space)"
              : isRecording
                ? "Stop recording (Space)"
                : "Start recording (Space)"
          }
          className={`w-[52px] h-[52px] rounded-full border-[2.2px] flex items-center justify-center transition-colors ${
            shutterEnabled
              ? "border-[#e2e5ea] hover:border-white cursor-pointer active:scale-95"
              : "border-[#383d48] cursor-not-allowed"
          }`}
        >
          <span
            className={`block transition-all duration-150 ${
              mode === "photo"
                ? shutterEnabled
                  ? "w-[38px] h-[38px] rounded-full bg-[#f6f7f9]"
                  : "w-[38px] h-[38px] rounded-full bg-[#1f232b]"
                : isRecording
                  ? "w-[18px] h-[18px] rounded-[4px] bg-[#e53935]"
                  : shutterEnabled
                    ? "w-[38px] h-[38px] rounded-full bg-[#e53935]"
                    : "w-[38px] h-[38px] rounded-full bg-[#381111]"
            }`}
          />
        </button>
      </div>

      {/* Right: clean borderless optical tools */}
      <div className="flex items-center justify-end gap-1.5">
        <ToolButton
          active={studioActive}
          title="Filter & Overlay Studio (E)"
          onClick={onToggleStudio}
        >
          <FilterRingsIcon />
        </ToolButton>

        <button
          type="button"
          disabled={isRecording}
          title={isRecording ? "Aspect ratio locked while recording" : "Aspect ratio (R)"}
          onClick={onCycleRatio}
          className={`h-9 px-2.5 rounded-lg font-telemetry text-[11px] transition-colors ${
            isRecording
              ? "text-[#4e5460] cursor-not-allowed"
              : aspectRatio !== "FULL"
                ? "text-[#f5a623] bg-[#f5a623]/10 hover:bg-[#f5a623]/15 cursor-pointer"
                : "text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] cursor-pointer"
          }`}
        >
          {aspectRatio}
        </button>

        <ToolButton active={mirror} title="Mirror preview (F)" onClick={onToggleMirror}>
          <MirrorIcon />
        </ToolButton>

        <ToolButton
          active={guide !== "off"}
          title={`Composition guide: ${guide} (G)`}
          onClick={onCycleGuide}
        >
          <GridIcon guide={guide} />
        </ToolButton>

        <ToolButton active={false} title="Clean viewfinder (H)" onClick={onEnterCleanHud}>
          <CleanFrameIcon />
        </ToolButton>
      </div>
    </footer>
  );
}

function ToolButton({
  active,
  title,
  onClick,
  children,
}: {
  active: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
        active
          ? "text-[#f5a623] bg-[#f5a623]/10 hover:bg-[#f5a623]/15"
          : "text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24]"
      }`}
    >
      {children}
    </button>
  );
}
