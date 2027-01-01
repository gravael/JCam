import * as Tabs from "@radix-ui/react-tabs";
import {
  ApertureIcon,
  ArrowCounterClockwiseIcon,
  ArrowsClockwiseIcon,
  FolderOpenIcon,
  StackIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type {
  ColorParams,
  ColorPresetDto,
  OverlayAssetDto,
  OverlayState,
} from "../lib/types";
import { PrecisionSlider } from "./PrecisionSlider";
import { Tip } from "./Tip";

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

/** Computes a subtle 2-stop optical tone swatch from a preset's actual grade parameters. */
function presetSwatchGradient(p: ColorParams): string {
  const mono = p.saturation <= -0.9;
  if (mono) {
    const dark = Math.round(28 + p.fade * 36);
    const light = Math.round(205 + p.contrast * 35);
    return `linear-gradient(135deg, rgb(${dark},${dark},${dark}), rgb(${light},${light},${light}))`;
  }
  const warmR = Math.round(140 + p.temperature * 95 + p.exposure * 40);
  const warmG = Math.round(136 - p.tint * 55 + p.exposure * 35);
  const warmB = Math.round(144 - p.temperature * 90 + p.exposure * 35);
  const shadow = Math.round(28 + p.fade * 46);
  return `linear-gradient(135deg, rgb(${shadow},${shadow + 4},${shadow + 8}), rgb(${clampByte(warmR)},${clampByte(warmG)},${clampByte(warmB)}))`;
}

function clampByte(n: number): number {
  return Math.max(20, Math.min(245, n));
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
  const [rescanSpin, setRescanSpin] = useState(0);

  const patchColor = <K extends keyof ColorParams>(key: K, val: number) => {
    onChangeColorParams({ ...colorParams, [key]: val });
  };

  return (
    <motion.aside
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: 300, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
      className="shrink-0 bg-[#0f1115] border-l border-[#1c1f27] overflow-hidden flex flex-col min-h-0"
    >
      <Tabs.Root
        value={tab}
        onValueChange={(v) => setTab(v as StudioTab)}
        className="w-[300px] h-full flex flex-col min-h-0"
      >
        {/* Header: Radix icon tabs (Filter | Overlay) + Close */}
        <div className="h-11 px-3.5 border-b border-[#1c1f27] flex items-center justify-between shrink-0">
          <Tabs.List className="flex items-center gap-1" aria-label="Studio mode">
            <Tip label="Color Filters" side="bottom">
              <Tabs.Trigger
                value="filter"
                className="relative w-10 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] data-[state=active]:text-[#f5a623] transition-colors outline-none cursor-pointer"
              >
                <ApertureIcon size={18} weight={tab === "filter" ? "duotone" : "regular"} />
                {tab === "filter" && (
                  <motion.span
                    layoutId="jcamStudioTab"
                    transition={{ type: "spring", stiffness: 520, damping: 36 }}
                    className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-5 h-[1.8px] rounded-full bg-[#f5a623]"
                  />
                )}
              </Tabs.Trigger>
            </Tip>

            <Tip label="Overlays & Frames" side="bottom">
              <Tabs.Trigger
                value="overlay"
                className="relative w-10 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] data-[state=active]:text-[#f5a623] transition-colors outline-none cursor-pointer"
              >
                <StackIcon size={18} weight={tab === "overlay" ? "duotone" : "regular"} />
                {tab === "overlay" && (
                  <motion.span
                    layoutId="jcamStudioTab"
                    transition={{ type: "spring", stiffness: 520, damping: 36 }}
                    className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-5 h-[1.8px] rounded-full bg-[#f5a623]"
                  />
                )}
              </Tabs.Trigger>
            </Tip>
          </Tabs.List>

          <Tip label="Close studio" shortcut="Esc" side="bottom">
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
            >
              <XIcon size={15} />
            </button>
          </Tip>
        </div>

        {/* Animated tab body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-4">
          <AnimatePresence mode="wait" initial={false}>
            {tab === "filter" ? (
              <motion.div
                key="filter-pane"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                className="space-y-5"
              >
                {/* Presets with real color-grade swatches */}
                <section className="space-y-2.5">
                  <div className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                    PRESETS
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {colorPresets.map((preset) => {
                      const selected = preset.name === activeColorName;
                      return (
                        <motion.button
                          key={`${preset.name}-${preset.fileName ?? "builtin"}`}
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onClick={() => onSelectColorPreset(preset)}
                          className={`relative h-9 px-2.5 rounded-lg flex items-center gap-2 text-left transition-colors cursor-pointer ${
                            selected
                              ? "bg-[#191d25] text-[#eceef2]"
                              : "bg-[#14171d] text-[#9aa0ac] hover:bg-[#191d25] hover:text-[#eceef2]"
                          } shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]`}
                        >
                          {selected && (
                            <motion.span
                              layoutId="jcamActiveFilterPreset"
                              transition={{ type: "spring", stiffness: 520, damping: 36 }}
                              className="pointer-events-none absolute inset-0 rounded-lg border border-[#f5a623]/75"
                            />
                          )}
                          <span
                            className="w-3 h-3 rounded-full shrink-0 ring-1 ring-white/15"
                            style={{ background: presetSwatchGradient(preset.params) }}
                          />
                          <span className="text-[11.5px] font-medium truncate">{preset.name}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </section>

                {/* Photomator / Darkroom precision sliders */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                      GRADE
                    </span>
                    <Tip label="Reset all sliders" side="left">
                      <button
                        type="button"
                        onClick={onResetColor}
                        className="h-6 px-1.5 rounded flex items-center gap-1 text-[11px] text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
                      >
                        <ArrowCounterClockwiseIcon size={12} />
                        <span>Reset</span>
                      </button>
                    </Tip>
                  </div>

                  <div className="space-y-2.5 p-3 rounded-xl bg-[#13161c] border border-[#1d212b] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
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
                      tone="warmth"
                      onChange={(v) => patchColor("temperature", v)}
                    />
                    <PrecisionSlider
                      label="Tint"
                      value={colorParams.tint}
                      min={-1}
                      max={1}
                      defaultValue={0}
                      tone="tint"
                      onChange={(v) => patchColor("tint", v)}
                    />
                    <div className="pt-1.5 border-t border-[#1d212b] space-y-2.5">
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
                  </div>
                </section>

                {/* Save / Delete custom JSON filter */}
                <section className="space-y-2">
                  <div className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                    SAVE PRESET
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
                      placeholder="Filter name"
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#13161c] border border-[#222732] focus:border-[#f5a623]/75 outline-none text-[12px] text-[#eceef2] placeholder:text-[#4d5361] transition-colors"
                    />
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.95 }}
                      className="h-8 px-3 rounded-lg bg-[#f5a623]/15 hover:bg-[#f5a623]/25 border border-[#f5a623]/70 text-[11.5px] font-medium text-[#f5a623] transition-colors cursor-pointer"
                    >
                      Save
                    </motion.button>
                  </form>

                  {activeCustomFile && (
                    <button
                      type="button"
                      onClick={() => onDeleteColorPreset(activeCustomFile)}
                      className="flex items-center gap-1.5 text-[11px] text-[#7d8494] hover:text-[#e53935] transition-colors cursor-pointer"
                    >
                      <TrashIcon size={12} />
                      <span>Delete selected preset</span>
                    </button>
                  )}
                </section>
              </motion.div>
            ) : (
              <motion.div
                key="overlay-pane"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                className="space-y-5"
              >
                <section className="space-y-2.5">
                  <div className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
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
                        <motion.button
                          key={kind}
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onClick={() =>
                            onChangeOverlayState({ ...overlayState, kind, value: null })
                          }
                          className={`h-9 px-2.5 rounded-lg text-[11.5px] font-medium truncate transition-colors cursor-pointer ${
                            selected
                              ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                              : "bg-[#14171d] text-[#9aa0ac] border border-transparent hover:bg-[#191d25] hover:text-[#eceef2]"
                          }`}
                        >
                          {label}
                        </motion.button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                      CUSTOM PNG / PRESETS
                    </span>
                    <div className="flex items-center gap-0.5">
                      <Tip label="Open overlays folder" side="top">
                        <button
                          type="button"
                          onClick={onOpenOverlaysFolder}
                          className="w-6 h-6 rounded flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
                        >
                          <FolderOpenIcon size={14} />
                        </button>
                      </Tip>
                      <Tip label="Rescan overlays" side="top">
                        <button
                          type="button"
                          onClick={() => {
                            setRescanSpin((c) => c + 1);
                            onRescanOverlays();
                          }}
                          className="w-6 h-6 rounded flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
                        >
                          <motion.span
                            animate={{ rotate: rescanSpin * 360 }}
                            transition={{ duration: 0.4, ease: [0.2, 0, 0, 1] }}
                            className="flex items-center justify-center"
                          >
                            <ArrowsClockwiseIcon size={13} />
                          </motion.span>
                        </button>
                      </Tip>
                    </div>
                  </div>

                  {overlayAssets.length === 0 ? (
                    <div className="p-3 rounded-xl bg-[#13161c] border border-dashed border-[#232834] text-[11.5px] text-[#5c6372]">
                      Drop transparent <code className="font-telemetry text-[#8a909e]">.png</code>{" "}
                      files into <code className="font-telemetry text-[#8a909e]">overlays/</code>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {overlayAssets.map((asset) => {
                        const selected =
                          overlayState.kind === "png" && overlayState.value === asset.fileName;
                        return (
                          <motion.button
                            key={asset.fileName}
                            type="button"
                            whileTap={{ scale: 0.98 }}
                            onClick={() => onLoadOverlayAsset(asset.fileName)}
                            className={`w-full h-9 px-3 rounded-lg text-left text-[11.5px] font-medium truncate transition-colors cursor-pointer ${
                              selected
                                ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                                : "bg-[#14171d] text-[#9aa0ac] border border-transparent hover:bg-[#191d25] hover:text-[#eceef2]"
                            }`}
                          >
                            {asset.name}
                            {asset.isPresetJson ? " (preset)" : ""}
                          </motion.button>
                        );
                      })}
                    </div>
                  )}
                </section>

                <AnimatePresence>
                  {overlayState.kind !== "none" && (
                    <motion.section
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="space-y-3"
                    >
                      <div className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                        TRANSFORM
                      </div>

                      <div className="space-y-2.5 p-3 rounded-xl bg-[#13161c] border border-[#1d212b]">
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
                            <div className="grid grid-cols-2 gap-1.5 pt-1">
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
                                    className={`h-7 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer ${
                                      selected
                                        ? "bg-[#f5a623]/12 text-[#f5a623] border border-[#f5a623]/70"
                                        : "bg-[#171a21] text-[#8a909e] border border-transparent hover:text-[#eceef2]"
                                    }`}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>

                            {overlayState.fit === "sticker" && (
                              <div className="space-y-2.5 pt-1">
                                <PrecisionSlider
                                  label="Scale"
                                  value={overlayState.scale}
                                  min={0.12}
                                  max={1.4}
                                  defaultValue={0.38}
                                  format="percent"
                                  onChange={(v) =>
                                    onChangeOverlayState({ ...overlayState, scale: v })
                                  }
                                />
                                <PrecisionSlider
                                  label="Pos X"
                                  value={overlayState.offsetX}
                                  min={-1}
                                  max={1}
                                  defaultValue={0}
                                  onChange={(v) =>
                                    onChangeOverlayState({ ...overlayState, offsetX: v })
                                  }
                                />
                                <PrecisionSlider
                                  label="Pos Y"
                                  value={overlayState.offsetY}
                                  min={-1}
                                  max={1}
                                  defaultValue={0}
                                  onChange={(v) =>
                                    onChangeOverlayState({ ...overlayState, offsetY: v })
                                  }
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = overlayDraft.trim();
                          if (!trimmed) return;
                          onSaveOverlayPreset(trimmed);
                          setOverlayDraft("");
                        }}
                        className="flex gap-1.5"
                      >
                        <input
                          type="text"
                          value={overlayDraft}
                          onChange={(e) => setOverlayDraft(e.target.value)}
                          placeholder="Overlay preset name"
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#13161c] border border-[#222732] focus:border-[#f5a623]/75 outline-none text-[12px] text-[#eceef2] placeholder:text-[#4d5361] transition-colors"
                        />
                        <motion.button
                          type="submit"
                          whileTap={{ scale: 0.95 }}
                          className="h-8 px-3 rounded-lg bg-[#f5a623]/15 hover:bg-[#f5a623]/25 border border-[#f5a623]/70 text-[11.5px] font-medium text-[#f5a623] transition-colors cursor-pointer"
                        >
                          Save
                        </motion.button>
                      </form>
                    </motion.section>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Tabs.Root>
    </motion.aside>
  );
}
