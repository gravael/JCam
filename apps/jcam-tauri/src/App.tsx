import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ControlDeck } from "./components/ControlDeck";
import { GalleryView } from "./components/GalleryView";
import { StudioDrawer } from "./components/StudioDrawer";
import { TopHud } from "./components/TopHud";
import { Viewfinder, type ToastMessage, type ViewfinderHandle } from "./components/Viewfinder";
import { api } from "./lib/api";
import {
  ASPECT_RATIOS,
  DEFAULT_OVERLAY,
  GUIDE_CYCLE,
  NEUTRAL_COLOR,
  isColorNeutral,
  type AspectRatioLabel,
  type CaptureMode,
  type ColorParams,
  type ColorPresetDto,
  type DeviceDto,
  type GuideOverlay,
  type LensPresetDto,
  type OverlayAssetDto,
  type OverlayState,
  type PhotoDto,
} from "./lib/types";

export function App() {
  const viewfinderRef = useRef<ViewfinderHandle>(null);

  const [baseUrl, setBaseUrl] = useState("");
  const [streamRev, setStreamRev] = useState(0);
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<number | null>(null);
  const [outputDims, setOutputDims] = useState<[number, number] | null>(null);
  const [measuredFps, setMeasuredFps] = useState(0);
  const [emptyMessage, setEmptyMessage] = useState("Connecting to camera...");

  const [mode, setMode] = useState<CaptureMode>("photo");
  const [aspectRatio, setAspectRatio] = useState<AspectRatioLabel>("FULL");
  const [guide, setGuide] = useState<GuideOverlay>("off");
  const [mirror, setMirror] = useState(false);
  const [cleanHud, setCleanHud] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number | null>(null);
  const [flashSeq, setFlashSeq] = useState(0);

  // Studio state
  const [studioOpen, setStudioOpen] = useState(false);
  const [colorPresets, setColorPresets] = useState<ColorPresetDto[]>([]);
  const [activeColorName, setActiveColorName] = useState("None");
  const [activeCustomFile, setActiveCustomFile] = useState<string | null>(null);
  const [colorParams, setColorParams] = useState<ColorParams>(NEUTRAL_COLOR);
  const [overlayState, setOverlayState] = useState<OverlayState>(DEFAULT_OVERLAY);
  const [overlayAssets, setOverlayAssets] = useState<OverlayAssetDto[]>([]);

  // Face AR Lens state
  const [lensPresets, setLensPresets] = useState<LensPresetDto[]>([]);
  const [activeLensName, setActiveLensName] = useState("None");
  const [activeLensFile, setActiveLensFile] = useState<string | null>(null);
  const [lensScript, setLensScript] = useState("");
  const [lensError, setLensError] = useState<string | null>(null);
  const [builtinLensIcons, setBuiltinLensIcons] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem("jcam.lensIcons");
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  // Gallery state
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [photos, setPhotos] = useState<PhotoDto[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState(0);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ id: Date.now(), text, isError });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const applyBootstrap = useCallback(
    (boot: Awaited<ReturnType<typeof api.getBootstrap>>) => {
      setBaseUrl(boot.baseUrl);
      setDevices(boot.devices);
      setSelectedDevice(boot.selectedDevice);
      setAspectRatio(boot.aspectRatio);
      setColorPresets(boot.colorPresets);
      setOverlayAssets(boot.overlayAssets);
      setLensPresets(boot.lensPresets);
      setPhotos(boot.photos);
      setIsRecording(boot.isRecording);
      if (boot.devices.length === 0) {
        setEmptyMessage("No cameras found");
      } else if (boot.selectedDevice !== null) {
        setStreamRev((r) => r + 1);
      }
    },
    [],
  );

  useEffect(() => {
    api
      .getBootstrap()
      .then(applyBootstrap)
      .catch((err) => {
        setEmptyMessage(String(err));
        showToast(String(err), true);
      });
  }, [applyBootstrap, showToast]);

  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(null);
      return;
    }
    const start = Date.now();
    setRecordingSeconds(0);
    const id = window.setInterval(() => {
      setRecordingSeconds((Date.now() - start) / 1000);
    }, 250);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const handleSelectDevice = useCallback(
    async (idx: number) => {
      try {
        const res = await api.openCamera(idx);
        setSelectedDevice(res.selectedDevice);
        setIsRecording(false);
        setStreamRev((r) => r + 1);
      } catch (err) {
        showToast(`Camera error: ${err}`, true);
      }
    },
    [showToast],
  );

  const handleRescan = useCallback(async () => {
    try {
      const boot = await api.rescanCameras();
      applyBootstrap(boot);
    } catch (err) {
      showToast(`Rescan failed: ${err}`, true);
    }
  }, [applyBootstrap, showToast]);

  const handleCycleRatio = useCallback(async () => {
    if (isRecording) return;
    const next = ASPECT_RATIOS[(ASPECT_RATIOS.indexOf(aspectRatio) + 1) % ASPECT_RATIOS.length];
    setAspectRatio(next);
    try {
      await api.setAspectRatio(next);
    } catch (err) {
      showToast(String(err), true);
    }
  }, [aspectRatio, isRecording, showToast]);

  const handleUpdateColor = useCallback(
    (params: ColorParams, presetName?: string, file?: string | null) => {
      setColorParams(params);
      setActiveColorName(presetName ?? "Custom");
      setActiveCustomFile(file ?? null);
      void api.setColorParams(params);
    },
    [],
  );

  const handleUpdateOverlay = useCallback(
    (next: OverlayState) => {
      setOverlayState(next);
      api.setOverlayState(next).catch((err) => showToast(String(err), true));
    },
    [showToast],
  );

  const handleShutter = useCallback(async () => {
    if (mode === "photo") {
      try {
        let saved: PhotoDto;
        if (lensScript.trim().length > 0) {
          // WYSIWYG composite capture (WebGL2 grade + Face AR lens).
          const pngBytes = await viewfinderRef.current?.captureCompositePng();
          if (!pngBytes) throw new Error("No canvas frame available");
          saved = await api.saveRenderedPhoto(Array.from(pngBytes));
        } else {
          saved = await api.takePhoto();
        }
        setFlashSeq((s) => s + 1);
        setPhotos((prev) => [saved, ...prev]);
        showToast(`Saved ${saved.fileName}`);
      } catch (err) {
        showToast(`Photo failed: ${err}`, true);
      }
      return;
    }

    if (isRecording) {
      try {
        const res = await api.stopRecording();
        setIsRecording(false);
        showToast(`Saved ${res.fileName} (${res.frameCount}f)`);
      } catch (err) {
        setIsRecording(false);
        showToast(`Stop failed: ${err}`, true);
      }
    } else {
      try {
        const fileName = await api.startRecording();
        setIsRecording(true);
        showToast(`Recording ${fileName}`);
      } catch (err) {
        showToast(`Record failed: ${err}`, true);
      }
    }
  }, [isRecording, lensScript, mode, showToast]);

  const handleOpenGallery = useCallback(async () => {
    try {
      const list = await api.listGalleryPhotos();
      setPhotos(list);
      setSelectedPhoto(0);
      setGalleryOpen(true);
    } catch (err) {
      showToast(String(err), true);
    }
  }, [showToast]);

  const handleDeletePhoto = useCallback(
    async (fileName: string) => {
      try {
        const updated = await api.deleteGalleryPhoto(fileName);
        setPhotos(updated);
        setSelectedPhoto((idx) => Math.max(0, Math.min(idx, updated.length - 1)));
        showToast(`Deleted ${fileName}`);
      } catch (err) {
        showToast(String(err), true);
      }
    },
    [showToast],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable ||
        target?.closest(".cm-editor")
      ) {
        return;
      }

      if (galleryOpen) {
        if (e.key === "Escape") {
          setGalleryOpen(false);
        } else if (e.key === "ArrowLeft") {
          setSelectedPhoto((i) => Math.max(0, i - 1));
        } else if (e.key === "ArrowRight") {
          setSelectedPhoto((i) => Math.min(photos.length - 1, i + 1));
        } else if ((e.key === "Delete" || e.key === "Backspace") && photos[selectedPhoto]) {
          void handleDeletePhoto(photos[selectedPhoto].fileName);
        }
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        void handleShutter();
      } else if (e.key === "m" || e.key === "M") {
        if (!isRecording) setMode((m) => (m === "photo" ? "video" : "photo"));
      } else if (e.key === "r" || e.key === "R") {
        void handleCycleRatio();
      } else if (e.key === "g" || e.key === "G") {
        setGuide((g) => GUIDE_CYCLE[(GUIDE_CYCLE.indexOf(g) + 1) % GUIDE_CYCLE.length]);
      } else if (e.key === "f" || e.key === "F") {
        setMirror((m) => !m);
      } else if (e.key === "e" || e.key === "E") {
        setStudioOpen((s) => !s);
      } else if (e.key === "h" || e.key === "H") {
        setCleanHud((c) => !c);
      } else if (e.key === "Escape") {
        if (cleanHud) setCleanHud(false);
        else if (studioOpen) setStudioOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cleanHud,
    galleryOpen,
    handleCycleRatio,
    handleDeletePhoto,
    handleShutter,
    isRecording,
    photos,
    selectedPhoto,
    studioOpen,
  ]);

  const effectsCount =
    (isColorNeutral(colorParams) ? 0 : 1) +
    (overlayState.kind !== "none" && overlayState.opacity > 1e-3 ? 1 : 0) +
    (lensScript.trim().length > 0 ? 1 : 0);

  const streamUrl =
    baseUrl && selectedDevice !== null ? `${baseUrl}/stream?v=${streamRev}` : null;

  return (
    <div className="relative w-full h-full flex flex-col bg-[#07080a] overflow-hidden">
      <AnimatePresence initial={false}>
        {!cleanHud && (
          <TopHud
            key="top-hud"
            devices={devices}
            selectedDevice={selectedDevice}
            outputDims={outputDims}
            measuredFps={measuredFps}
            recordingSeconds={recordingSeconds}
            effectsCount={effectsCount}
            onSelectDevice={handleSelectDevice}
            onRescan={handleRescan}
          />
        )}
      </AnimatePresence>

      <div className="flex-1 min-h-0 flex">
        <Viewfinder
          ref={viewfinderRef}
          streamUrl={streamUrl}
          baseUrl={baseUrl}
          aspectRatio={aspectRatio}
          colorParams={colorParams}
          overlayState={overlayState}
          lensScript={lensScript}
          mirror={mirror}
          guide={guide}
          cleanHud={cleanHud}
          isRecording={isRecording}
          flashSeq={flashSeq}
          emptyMessage={emptyMessage}
          toast={toast}
          onFrameMetrics={(dims, fps) => {
            setOutputDims(dims);
            setMeasuredFps(fps);
          }}
          onLensError={setLensError}
          onRescan={handleRescan}
          onExitCleanHud={() => setCleanHud(false)}
        />

        <AnimatePresence initial={false}>
          {!cleanHud && studioOpen && (
            <StudioDrawer
              key="studio-drawer"
              colorPresets={colorPresets}
              activeColorName={activeColorName}
              activeCustomFile={activeCustomFile}
              colorParams={colorParams}
              overlayState={overlayState}
              overlayAssets={overlayAssets}
              lensPresets={lensPresets}
              builtinLensIcons={builtinLensIcons}
              activeLensName={activeLensName}
              activeLensFile={activeLensFile}
              lensScript={lensScript}
              lensError={lensError}
              onClose={() => setStudioOpen(false)}
              onSelectColorPreset={(p) => handleUpdateColor(p.params, p.name, p.fileName)}
              onChangeColorParams={(p) => handleUpdateColor(p)}
              onResetColor={() => handleUpdateColor(NEUTRAL_COLOR, "None", null)}
              onSaveColorPreset={async (name) => {
                try {
                  const updated = await api.saveFilterPreset(name, colorParams);
                  setColorPresets(updated);
                  const created = updated.find((p) => p.name === name);
                  setActiveColorName(name);
                  setActiveCustomFile(created?.fileName ?? null);
                  showToast(`Saved filter "${name}"`);
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onDeleteColorPreset={async (fileName) => {
                try {
                  const updated = await api.deleteFilterPreset(fileName);
                  setColorPresets(updated);
                  handleUpdateColor(NEUTRAL_COLOR, "None", null);
                  showToast("Deleted custom filter");
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onChangeOverlayState={handleUpdateOverlay}
              onLoadOverlayAsset={async (fileName) => {
                try {
                  const next = await api.loadOverlayAsset(fileName);
                  setOverlayState(next);
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onSaveOverlayPreset={async (name) => {
                try {
                  const updated = await api.saveOverlayPreset(name, overlayState);
                  setOverlayAssets(updated);
                  showToast(`Saved overlay "${name}"`);
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onRescanOverlays={async () => {
                try {
                  setOverlayAssets(await api.rescanOverlays());
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onOpenOverlaysFolder={() => void api.openFolder("overlays")}
              onSelectLens={(name, script, fileName) => {
                setActiveLensName(name);
                setActiveLensFile(fileName);
                setLensScript(script);
              }}
              onChangeLensScript={(script) => {
                setLensScript(script);
                setActiveLensName("Custom");
                setActiveLensFile(null);
              }}
              onSaveLensPreset={async (name, script, icon) => {
                try {
                  const updated = await api.saveLensPreset(name, script, icon);
                  setLensPresets(updated);
                  const created = updated.find((l) => l.name === name);
                  setActiveLensName(name);
                  setActiveLensFile(created?.fileName ?? null);
                  showToast(`Saved lens "${name}"`);
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onUpdateLensIcon={async (target, icon) => {
                if (target.kind === "builtin") {
                  setBuiltinLensIcons((prev) => {
                    const next = { ...prev };
                    if (icon === null) {
                      delete next[target.id];
                    } else {
                      next[target.id] = icon;
                    }
                    try {
                      localStorage.setItem("jcam.lensIcons", JSON.stringify(next));
                    } catch {
                      // Ignore storage quota issues.
                    }
                    return next;
                  });
                  return;
                }
                try {
                  const updated = await api.updateLensIcon(target.fileName, icon);
                  setLensPresets(updated);
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onDeleteLensPreset={async (fileName) => {
                try {
                  const updated = await api.deleteLensPreset(fileName);
                  setLensPresets(updated);
                  setActiveLensName("None");
                  setActiveLensFile(null);
                  setLensScript("");
                  showToast("Deleted lens");
                } catch (err) {
                  showToast(String(err), true);
                }
              }}
              onOpenLensesFolder={() => void api.openFolder("lenses")}
            />
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence initial={false}>
        {!cleanHud && (
          <ControlDeck
            key="control-deck"
            mode={mode}
            isRecording={isRecording}
            hasFrame={outputDims !== null}
            aspectRatio={aspectRatio}
            mirror={mirror}
            guide={guide}
            studioActive={studioOpen || effectsCount > 0}
            photos={photos}
            onChangeMode={setMode}
            onShutter={handleShutter}
            onCycleRatio={handleCycleRatio}
            onToggleMirror={() => setMirror((m) => !m)}
            onCycleGuide={() =>
              setGuide((g) => GUIDE_CYCLE[(GUIDE_CYCLE.indexOf(g) + 1) % GUIDE_CYCLE.length])
            }
            onToggleStudio={() => setStudioOpen((s) => !s)}
            onEnterCleanHud={() => setCleanHud(true)}
            onOpenGallery={handleOpenGallery}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {galleryOpen && (
          <GalleryView
            key="gallery-view"
            photos={photos}
            selected={selectedPhoto}
            onSelect={setSelectedPhoto}
            onClose={() => setGalleryOpen(false)}
            onDelete={handleDeletePhoto}
            onOpenFolder={() => void api.openFolder("captures")}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
