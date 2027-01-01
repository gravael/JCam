import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  ApertureIcon,
  ArrowCounterClockwiseIcon,
  ArrowsClockwiseIcon,
  CodeIcon,
  FolderOpenIcon,
  PencilSimpleIcon,
  SmileyIcon,
  StackIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import * as Tabs from "@radix-ui/react-tabs";
import CodeMirror from "@uiw/react-codemirror";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { BUILTIN_LENSES } from "../lib/lensEngine";
import type {
  ColorParams,
  ColorPresetDto,
  LensPresetDto,
  OverlayAssetDto,
  OverlayState,
} from "../lib/types";
import { LensIcon, LensIconPicker, isCustomImageIcon } from "./LensIconPicker";
import { PrecisionSlider } from "./PrecisionSlider";
import { Tip } from "./Tip";

type StudioTab = "filter" | "overlay" | "lens";

const LENS_SNIPPETS: Array<{ label: string; code: string }> = [
  {
    label: "+ Ears",
    code: `\nlens.part("dog_ears", face.forehead, { width: face.width * 1.45, rotate: face.roll });`,
  },
  {
    label: "+ Nose",
    code: `\nlens.part("dog_nose", face.noseTip, { width: face.width * 0.38, rotate: face.roll });`,
  },
  {
    label: "+ Tongue",
    code: `\nif (face.blend.jawOpen > 0.22) {\n  lens.part("dog_tongue", face.mouthBottom, { width: face.width * 0.36, height: face.width * 0.48, rotate: face.roll });\n}`,
  },
  {
    label: "+ PNG",
    code: `\nlens.sticker("my_sticker.png", face.forehead, { width: face.width * 1.1, rotate: face.roll });`,
  },
  {
    label: "+ Text",
    code: `\nlens.text("WOOF", face.forehead, { size: face.width * 0.2, offsetY: -face.height * 0.25, rotate: face.roll });`,
  },
];

interface StudioDrawerProps {
  colorPresets: ColorPresetDto[];
  activeColorName: string;
  activeCustomFile: string | null;
  colorParams: ColorParams;
  overlayState: OverlayState;
  overlayAssets: OverlayAssetDto[];
  lensPresets: LensPresetDto[];
  builtinLensIcons: Record<string, string>;
  activeLensName: string;
  activeLensFile: string | null;
  lensScript: string;
  lensError: string | null;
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
  onSelectLens: (name: string, script: string, fileName: string | null) => void;
  onChangeLensScript: (script: string) => void;
  onSaveLensPreset: (name: string, script: string, icon: string | null) => void;
  onUpdateLensIcon: (
    target: { kind: "builtin"; id: string } | { kind: "custom"; fileName: string },
    icon: string | null,
  ) => void;
  onDeleteLensPreset: (fileName: string) => void;
  onOpenLensesFolder: () => void;
}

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
  lensPresets,
  builtinLensIcons,
  activeLensName,
  activeLensFile,
  lensScript,
  lensError,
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
  onSelectLens,
  onChangeLensScript,
  onSaveLensPreset,
  onUpdateLensIcon,
  onDeleteLensPreset,
  onOpenLensesFolder,
}: StudioDrawerProps) {
  const [tab, setTab] = useState<StudioTab>("lens");
  const [scriptOpen, setScriptOpen] = useState(false);
  const [filterDraft, setFilterDraft] = useState("");
  const [overlayDraft, setOverlayDraft] = useState("");
  const [lensDraft, setLensDraft] = useState("");
  const [lensIconDraft, setLensIconDraft] = useState("sparkle");
  const [rescanSpin, setRescanSpin] = useState(0);

  const patchColor = <K extends keyof ColorParams>(key: K, val: number) => {
    onChangeColorParams({ ...colorParams, [key]: val });
  };

  const drawerWidth = tab === "lens" && scriptOpen ? 440 : 300;
  const allLenses = [
    ...BUILTIN_LENSES.map((b) => ({
      key: `builtin:${b.id}`,
      builtinId: b.id,
      name: b.name,
      icon: builtinLensIcons[b.id] ?? b.icon,
      defaultIcon: b.icon,
      script: b.script,
      fileName: b.fileName,
    })),
    ...lensPresets.map((c) => ({
      key: `custom:${c.fileName}`,
      builtinId: null as string | null,
      name: c.name,
      icon: c.icon ?? "sparkle",
      defaultIcon: "sparkle",
      script: c.script,
      fileName: c.fileName,
    })),
  ];

  const activeLensItem =
    allLenses.find((l) =>
      activeLensFile ? l.fileName === activeLensFile : l.name === activeLensName && !l.fileName,
    ) ?? null;
  const canCustomizeActiveLens = activeLensItem !== null && activeLensItem.builtinId !== "none";

  return (
    <motion.aside
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: drawerWidth, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
      className="shrink-0 bg-[#0f1115] border-l border-[#1c1f27] overflow-hidden flex flex-col min-h-0"
    >
      <Tabs.Root
        value={tab}
        onValueChange={(v) => setTab(v as StudioTab)}
        className="w-full h-full flex flex-col min-h-0"
      >
        {/* Header: 3 optical icon tabs (Face Lens | Filter | Overlay) + Close */}
        <div className="h-11 px-3.5 border-b border-[#1c1f27] flex items-center justify-between shrink-0">
          <Tabs.List className="flex items-center gap-1" aria-label="Studio mode">
            <Tip label="Face Lenses & Script" side="bottom">
              <Tabs.Trigger
                value="lens"
                className="relative w-10 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] data-[state=active]:text-[#f5a623] transition-colors outline-none cursor-pointer"
              >
                <SmileyIcon size={18} weight={tab === "lens" ? "duotone" : "regular"} />
                {tab === "lens" && (
                  <motion.span
                    layoutId="jcamStudioTab"
                    transition={{ type: "spring", stiffness: 520, damping: 36 }}
                    className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-5 h-[1.8px] rounded-full bg-[#f5a623]"
                  />
                )}
              </Tabs.Trigger>
            </Tip>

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

            <Tip label="Frames & Overlays" side="bottom">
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

          <Tip label="Close" shortcut="Esc" side="bottom">
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
            >
              <XIcon size={15} />
            </button>
          </Tip>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-4">
          <AnimatePresence mode="wait" initial={false}>
            {tab === "lens" ? (
              <motion.div
                key="lens-pane"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                className="space-y-4"
              >
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                      FACE LENSES
                    </span>
                    <div className="flex items-center gap-1">
                      {canCustomizeActiveLens && activeLensItem && (
                        <LensIconPicker
                          value={activeLensItem.icon}
                          onChange={(nextIcon) => {
                            if (activeLensItem.builtinId) {
                              onUpdateLensIcon(
                                { kind: "builtin", id: activeLensItem.builtinId },
                                nextIcon,
                              );
                            } else if (activeLensItem.fileName) {
                              onUpdateLensIcon(
                                { kind: "custom", fileName: activeLensItem.fileName },
                                nextIcon,
                              );
                            }
                          }}
                          onReset={
                            activeLensItem.builtinId && builtinLensIcons[activeLensItem.builtinId]
                              ? () =>
                                  onUpdateLensIcon(
                                    { kind: "builtin", id: activeLensItem.builtinId! },
                                    null,
                                  )
                              : undefined
                          }
                          trigger={
                            <button
                              type="button"
                              title={`Customize ${activeLensItem.name} icon`}
                              aria-label={`Customize ${activeLensItem.name} icon`}
                              className="w-6 h-6 rounded flex items-center justify-center text-[#7d8494] hover:text-[#f5a623] hover:bg-[#191d25] transition-colors cursor-pointer"
                            >
                              <PencilSimpleIcon size={13} />
                            </button>
                          }
                        />
                      )}
                      <Tip label="Open lenses folder" side="top">
                        <button
                          type="button"
                          onClick={onOpenLensesFolder}
                          className="w-6 h-6 rounded flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
                        >
                          <FolderOpenIcon size={14} />
                        </button>
                      </Tip>
                      <Tip label={scriptOpen ? "Hide script editor" : "Open script editor"} side="top">
                        <button
                          type="button"
                          onClick={() => setScriptOpen((o) => !o)}
                          className={`h-6 px-2 rounded flex items-center gap-1 text-[11px] transition-colors cursor-pointer ${
                            scriptOpen
                              ? "bg-[#f5a623]/15 text-[#f5a623]"
                              : "text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25]"
                          }`}
                        >
                          <CodeIcon size={13} />
                          <span>Script</span>
                        </button>
                      </Tip>
                    </div>
                  </div>

                  <div className="grid grid-cols-[repeat(auto-fill,minmax(54px,1fr))] gap-2">
                    {allLenses.map((lens) => {
                      const selected = activeLensFile
                        ? lens.fileName === activeLensFile
                        : lens.name === activeLensName && !lens.fileName;
                      const customImg = isCustomImageIcon(lens.icon);
                      return (
                        <Tip key={lens.key} label={lens.name} side="top">
                          <motion.button
                            type="button"
                            aria-label={lens.name}
                            whileTap={{ scale: 0.94 }}
                            onClick={() => onSelectLens(lens.name, lens.script, lens.fileName)}
                            className={`relative aspect-square rounded-xl flex items-center justify-center overflow-hidden transition-colors cursor-pointer ${
                              customImg ? "p-0" : ""
                            } ${
                              selected
                                ? "bg-[#1a1f29] text-[#f5a623]"
                                : "bg-[#14171d] text-[#9aa0ac] hover:bg-[#191d25] hover:text-[#eceef2]"
                            } shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]`}
                          >
                            <LensIcon icon={lens.icon} active={selected} size={23} />
                            {selected && (
                              <motion.span
                                layoutId="jcamActiveLens"
                                transition={{ type: "spring", stiffness: 520, damping: 36 }}
                                className="pointer-events-none absolute inset-0 rounded-xl border-[1.5px] border-[#f5a623]/85"
                              />
                            )}
                          </motion.button>
                        </Tip>
                      );
                    })}
                  </div>
                </section>

                <AnimatePresence initial={false}>
                  {scriptOpen && (
                    <motion.section
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="space-y-2.5"
                    >
                      <div className="flex flex-wrap gap-1">
                        {LENS_SNIPPETS.map((s) => (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => onChangeLensScript(`${lensScript}${s.code}`)}
                            className="px-2 py-1 rounded-md bg-[#161920] hover:bg-[#1f2430] border border-[#242934] font-telemetry text-[10.5px] text-[#a7adb9] hover:text-[#f5a623] transition-colors cursor-pointer"
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>

                      <div className="rounded-xl overflow-hidden border border-[#222732] bg-[#0b0d11]">
                        <CodeMirror
                          value={lensScript}
                          height="240px"
                          theme={oneDark}
                          extensions={[javascript()]}
                          basicSetup={{
                            lineNumbers: true,
                            foldGutter: false,
                            highlightActiveLineGutter: false,
                          }}
                          onChange={(val) => onChangeLensScript(val)}
                        />
                      </div>

                      {lensError && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-[#381111]/80 border border-[#e53935]/60 font-telemetry text-[10.5px] text-[#ff9b99] break-words">
                          {lensError}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = lensDraft.trim();
                          if (!trimmed || !lensScript.trim()) return;
                          onSaveLensPreset(trimmed, lensScript, lensIconDraft);
                          setLensDraft("");
                        }}
                        className="flex gap-1.5"
                      >
                        <LensIconPicker
                          value={lensIconDraft}
                          onChange={setLensIconDraft}
                          align="start"
                          trigger={
                            <button
                              type="button"
                              title="Pick lens icon"
                              aria-label="Pick lens icon"
                              className="w-8 h-8 shrink-0 rounded-lg bg-[#13161c] hover:bg-[#1b1f29] border border-[#222732] hover:border-[#f5a623]/60 text-[#eceef2] flex items-center justify-center overflow-hidden transition-colors cursor-pointer"
                            >
                              <LensIcon icon={lensIconDraft} active size={16} />
                            </button>
                          }
                        />
                        <input
                          type="text"
                          value={lensDraft}
                          onChange={(e) => setLensDraft(e.target.value)}
                          placeholder="Lens name"
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#13161c] border border-[#222732] focus:border-[#f5a623]/75 outline-none text-[12px] text-[#eceef2] placeholder:text-[#4d5361]"
                        />
                        <motion.button
                          type="submit"
                          whileTap={{ scale: 0.95 }}
                          className="h-8 px-3 rounded-lg bg-[#f5a623]/15 hover:bg-[#f5a623]/25 border border-[#f5a623]/70 text-[11.5px] font-medium text-[#f5a623] transition-colors cursor-pointer"
                        >
                          Save
                        </motion.button>
                      </form>

                      {activeLensFile && (
                        <button
                          type="button"
                          onClick={() => onDeleteLensPreset(activeLensFile)}
                          className="flex items-center gap-1.5 text-[11px] text-[#7d8494] hover:text-[#e53935] transition-colors cursor-pointer"
                        >
                          <TrashIcon size={12} />
                          <span>Delete lens</span>
                        </button>
                      )}
                    </motion.section>
                  )}
                </AnimatePresence>
              </motion.div>
            ) : tab === "filter" ? (
              <motion.div
                key="filter-pane"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                className="space-y-5"
              >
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

                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-telemetry text-[10px] tracking-[0.1em] text-[#555c6b]">
                      GRADE
                    </span>
                    <Tip label="Reset sliders" side="left">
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

                <section className="space-y-2">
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
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#13161c] border border-[#222732] focus:border-[#f5a623]/75 outline-none text-[12px] text-[#eceef2] placeholder:text-[#4d5361]"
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
                      <span>Delete preset</span>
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
                    FRAMES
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
                      PNG ASSETS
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
                      <Tip label="Rescan" side="top">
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

                  {overlayAssets.length > 0 && (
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
                          placeholder="Overlay name"
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#13161c] border border-[#222732] focus:border-[#f5a623]/75 outline-none text-[12px] text-[#eceef2] placeholder:text-[#4d5361]"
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
