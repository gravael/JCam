import { useState } from "react";
import type {
  ColorParams,
  ColorPresetDto,
  OverlayAssetDto,
  OverlayState,
} from "../lib/types";
import {
  CloseIcon,
  FilterRingsIcon,
  FolderIcon,
  OverlayLayersIcon,
  RefreshIcon,
} from "./Icons";
import { PrecisionSlider } from "./PrecisionSlider";

type StudioTab = "filter" | "overlay";

interface StudioDrawerProps {
  colorPresets: ColorPresetDto[];
  activeColorName: string;
  activeCustomFile: string | null;
  colorParams: ColorParams;
  overlayState: OverlayState;
  overlayAssets: OverlayAssetDto[];
  onClose: () => void;
  onSelectColorPreset: (preset: ColorPresetDto) => void;
  onChangeColorParams: (params: ColorParams) => void;
  onResetColor: () => void;
  onSaveColorPreset: (name: string) => void;
  onDeleteColorPreset: (fileName: string) => void;
  onChangeOverlayState: (next: OverlayState) => void;
  onLoadOverlayAsset: (fileName: string) => void;
  onSaveOverlayPreset: (name: string) => void;
  onRescanOverlays: () => void;
  onOpenOverlaysFolder: () => void;
}

export function StudioDrawer({
  colorPresets,
  activeColorName,
  activeCustomFile,
  colorParams,
  overlayState,
  overlayAssets,
  onClose,
  onSelectColorPreset,
  onChangeColorParams,
  onResetColor,
  onSaveColorPreset,
  onDeleteColorPreset,
  onChangeOverlayState,
  onLoadOverlayAsset,
  onSaveOverlayPreset,
  onRescanOverlays,
  onOpenOverlaysFolder,
}: StudioDrawerProps) {
  const [tab, setTab] = useState<StudioTab>("filter");
  const [filterDraft, setFilterDraft] = useState("");
  const [overlayDraft, setOverlayDraft] = useState("");

  const patchColor = <K extends keyof ColorParams>(key: K, val: number) => {
    onChangeColorParams({ ...colorParams, [key]: val });
  };

  return (
    <aside className="w-[288px] shrink-0 bg-[#0d0e11] border-l border-[#1c1f26] flex flex-col min-h-0">
      {/* Header: icon tabs (Filter | Overlay) + close */}
      <div className="h-11 px-3.5 border-b border-[#1c1f26] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1">
          <TabIconButton
            active={tab === "filter"}
            title="Filters"
            onClick={() => setTab("filter")}
          >
            <FilterRingsIcon />
          </TabIconButton>
          <TabIconButton
            active={tab === "overlay"}
            title="Overlays"
            onClick={() => setTab("overlay")}
          >
            <OverlayLayersIcon />
          </TabIconButton>
        </div>

        <button
          type="button"
          title="Close studio (Esc)"
          onClick={onClose}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll p-3.5 space-y-5">
        {tab === "filter" ? (
          <>
            <section className="space-y-2">
              <div className="font-telemetry text-[10px] tracking-wider text-[#4e5460]">
                PRESETS
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {colorPresets.map((preset) => {
                  const selected = preset.name === activeColorName;
                  return (
                    <button
                      key={`${preset.name}-${preset.fileName ?? "builtin"}`}
                      type="button"
                      onClick={() => onSelectColorPreset(preset)}
                      className={`h-8 px-2 rounded-md text-[11.5px] truncate transition-colors cursor-pointer ${
                        selected
                          ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                          : "bg-[#15171c] text-[#9aa0ac] border border-transparent hover:bg-[#1d2028] hover:text-[#ebedf0]"
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-telemetry text-[10px] tracking-wider text-[#4e5460]">
                  GRADE
                </span>
                <button
                  type="button"
                  onClick={onResetColor}
                  className="text-[11px] text-[#848a96] hover:text-[#ebedf0] transition-colors cursor-pointer"
                >
                  Reset
                </button>
              </div>

              <div className="space-y-2.5">
                <PrecisionSlider
                  label="Exposure"
                  value={colorParams.exposure}
                  min={-1}
                  max={1}
                  defaultValue={0}
                  onChange={(v) => patchColor("exposure", v)}
                />
                <PrecisionSlider
                  label="Contrast"
                  value={colorParams.contrast}
                  min={-0.7}
                  max={1}
                  defaultValue={0}
                  onChange={(v) => patchColor("contrast", v)}
                />
                <PrecisionSlider
                  label="Saturation"
                  value={colorParams.saturation}
                  min={-1}
                  max={1}
                  defaultValue={0}
                  onChange={(v) => patchColor("saturation", v)}
                />
                <PrecisionSlider
                  label="Warmth"
                  value={colorParams.temperature}
                  min={-1}
                  max={1}
                  defaultValue={0}
                  onChange={(v) => patchColor("temperature", v)}
                />
                <PrecisionSlider
                  label="Tint"
                  value={colorParams.tint}
                  min={-1}
                  max={1}
                  defaultValue={0}
                  onChange={(v) => patchColor("tint", v)}
                />
                <PrecisionSlider
                  label="Fade"
                  value={colorParams.fade}
                  min={0}
                  max={1}
                  defaultValue={0}
                  format="percent"
                  onChange={(v) => patchColor("fade", v)}
                />
                <PrecisionSlider
                  label="Vignette"
                  value={colorParams.vignette}
                  min={0}
                  max={1}
                  defaultValue={0}
                  format="percent"
                  onChange={(v) => patchColor("vignette", v)}
                />
                <PrecisionSlider
                  label="Grain"
                  value={colorParams.grain}
                  min={0}
                  max={1}
                  defaultValue={0}
                  format="percent"
                  onChange={(v) => patchColor("grain", v)}
                />
              </div>
            </section>

            <section className="pt-3 border-t border-[#1c1f26] space-y-2">
              <div className="font-telemetry text-[10px] tracking-wider text-[#4e5460]">
                SAVE FILTER
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = filterDraft.trim();
                  if (!trimmed) return;
                  onSaveColorPreset(trimmed);
                  setFilterDraft("");
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={filterDraft}
                  onChange={(e) => setFilterDraft(e.target.value)}
                  placeholder="Preset name"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-[#14161b] border border-[#242832] focus:border-[#f5a623]/70 outline-none text-[12px] text-[#ebedf0] placeholder:text-[#4e5460]"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-md bg-[#f5a623]/15 hover:bg-[#f5a623]/25 border border-[#f5a623]/70 text-[11.5px] font-medium text-[#f5a623] transition-colors cursor-pointer"
                >
                  Save
                </button>
              </form>

              {activeCustomFile && (
                <button
                  type="button"
                  onClick={() => onDeleteColorPreset(activeCustomFile)}
                  className="text-[11px] text-[#848a96] hover:text-[#e53935] transition-colors cursor-pointer"
                >
                  Delete selected preset
                </button>
              )}
            </section>
          </>
        ) : (
          <>
            <section className="space-y-2">
              <div className="font-telemetry text-[10px] tracking-wider text-[#4e5460]">
                BUILT-IN
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["none", "None"],
                    ["cinema", "Cinema Frame"],
                    ["instant", "Instant Border"],
                  ] as const
                ).map(([kind, label]) => {
                  const selected = overlayState.kind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() =>
                        onChangeOverlayState({ ...overlayState, kind, value: null })
                      }
                      className={`h-8 px-2 rounded-md text-[11.5px] truncate transition-colors cursor-pointer ${
                        selected
                          ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                          : "bg-[#15171c] text-[#9aa0ac] border border-transparent hover:bg-[#1d2028] hover:text-[#ebedf0]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-telemetry text-[10px] tracking-wider text-[#4e5460]">
                  CUSTOM PNG / PRESETS
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    title="Open overlays folder"
                    onClick={onOpenOverlaysFolder}
                    className="w-6 h-6 rounded flex items-center justify-center text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
                  >
                    <FolderIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Rescan overlays"
                    onClick={onRescanOverlays}
                    className="w-6 h-6 rounded flex items-center justify-center text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
                  >
                    <RefreshIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {overlayAssets.length === 0 ? (
                <p className="text-[11.5px] text-[#4e5460]">
                  Drop transparent .png files in overlays/
                </p>
              ) : (
                <div className="space-y-1.5">
                  {overlayAssets.map((asset) => {
                    const selected =
                      overlayState.kind === "png" && overlayState.value === asset.fileName;
                    return (
                      <button
                        key={asset.fileName}
                        type="button"
                        onClick={() => onLoadOverlayAsset(asset.fileName)}
                        className={`w-full h-8 px-2.5 rounded-md text-left text-[11.5px] truncate transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                            : "bg-[#15171c] text-[#9aa0ac] border border-transparent hover:bg-[#1d2028] hover:text-[#ebedf0]"
                        }`}
                      >
                        {asset.name}
                        {asset.isPresetJson ? " (preset)" : ""}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {overlayState.kind !== "none" && (
              <section className="pt-3 border-t border-[#1c1f26] space-y-3">
                <div className="font-telemetry text-[10px] tracking-wider text-[#4e5460]">
                  TRANSFORM
                </div>

                <PrecisionSlider
                  label="Opacity"
                  value={overlayState.opacity}
                  min={0}
                  max={1}
                  defaultValue={1}
                  format="percent"
                  onChange={(v) => onChangeOverlayState({ ...overlayState, opacity: v })}
                />

                {overlayState.kind === "png" && (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ["stretch", "Full Frame"],
                          ["sticker", "Sticker"],
                        ] as const
                      ).map(([fit, label]) => {
                        const selected = overlayState.fit === fit;
                        return (
                          <button
                            key={fit}
                            type="button"
                            onClick={() => onChangeOverlayState({ ...overlayState, fit })}
                            className={`h-7 rounded-md text-[11.5px] transition-colors cursor-pointer ${
                              selected
                                ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                                : "bg-[#15171c] text-[#9aa0ac] border border-transparent hover:bg-[#1d2028]"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {overlayState.fit === "sticker" && (
                      <div className="space-y-2.5">
                        <PrecisionSlider
                          label="Scale"
                          value={overlayState.scale}
                          min={0.12}
                          max={1.4}
                          defaultValue={0.38}
                          format="percent"
                          onChange={(v) => onChangeOverlayState({ ...overlayState, scale: v })}
                        />
                        <PrecisionSlider
                          label="Pos X"
                          value={overlayState.offsetX}
                          min={-1}
                          max={1}
                          defaultValue={0}
                          onChange={(v) => onChangeOverlayState({ ...overlayState, offsetX: v })}
                        />
                        <PrecisionSlider
                          label="Pos Y"
                          value={overlayState.offsetY}
                          min={-1}
                          max={1}
                          defaultValue={0}
                          onChange={(v) => onChangeOverlayState({ ...overlayState, offsetY: v })}
                        />
                      </div>
                    )}
                  </>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = overlayDraft.trim();
                    if (!trimmed) return;
                    onSaveOverlayPreset(trimmed);
                    setOverlayDraft("");
                  }}
                  className="pt-2 flex gap-1.5"
                >
                  <input
                    type="text"
                    value={overlayDraft}
                    onChange={(e) => setOverlayDraft(e.target.value)}
                    placeholder="Overlay preset name"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-[#14161b] border border-[#242832] focus:border-[#f5a623]/70 outline-none text-[12px] text-[#ebedf0] placeholder:text-[#4e5460]"
                  />
                  <button
                    type="submit"
                    className="h-8 px-3 rounded-md bg-[#f5a623]/15 hover:bg-[#f5a623]/25 border border-[#f5a623]/70 text-[11.5px] font-medium text-[#f5a623] transition-colors cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </section>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function TabIconButton({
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
      className={`relative w-10 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
        active
          ? "text-[#f5a623]"
          : "text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24]"
      }`}
    >
      {children}
      {active && (
        <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-5 h-[1.6px] rounded-full bg-[#f5a623]" />
      )}
    </button>
  );
}
