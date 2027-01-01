import { invoke } from "@tauri-apps/api/core";
import type {
  AspectRatioLabel,
  BootstrapDto,
  CameraOpenDto,
  ColorParams,
  ColorPresetDto,
  LensPresetDto,
  OverlayAssetDto,
  OverlayState,
  PhotoDto,
  RecordStopDto,
} from "./types";

export const api = {
  getBootstrap: () => invoke<BootstrapDto>("get_bootstrap"),
  rescanCameras: () => invoke<BootstrapDto>("rescan_cameras"),
  openCamera: (idx: number) => invoke<CameraOpenDto>("open_camera", { idx }),
  setAspectRatio: (ratio: AspectRatioLabel) => invoke<string>("set_aspect_ratio", { ratio }),
  setColorParams: (params: ColorParams) => invoke<void>("set_color_params", { params }),
  setOverlayState: (overlay: OverlayState) => invoke<void>("set_overlay_state", { overlay }),
  takePhoto: () => invoke<PhotoDto>("take_photo"),
  saveRenderedPhoto: (pngBytes: number[]) => invoke<PhotoDto>("save_rendered_photo", { pngBytes }),
  saveLensPreset: (name: string, script: string, icon: string | null) =>
    invoke<LensPresetDto[]>("save_lens_preset_cmd", { name, script, icon }),
  updateLensIcon: (fileName: string, icon: string | null) =>
    invoke<LensPresetDto[]>("update_lens_icon_cmd", { fileName, icon }),
  deleteLensPreset: (fileName: string) =>
    invoke<LensPresetDto[]>("delete_lens_preset_cmd", { fileName }),
  startRecording: () => invoke<string>("start_recording"),
  stopRecording: () => invoke<RecordStopDto>("stop_recording"),
  saveFilterPreset: (name: string, params: ColorParams) =>
    invoke<ColorPresetDto[]>("save_filter_preset", { name, params }),
  deleteFilterPreset: (fileName: string) =>
    invoke<ColorPresetDto[]>("delete_filter_preset", { fileName }),
  saveOverlayPreset: (name: string, overlay: OverlayState) =>
    invoke<OverlayAssetDto[]>("save_overlay_preset_cmd", { name, overlay }),
  loadOverlayAsset: (fileName: string) =>
    invoke<OverlayState>("load_overlay_asset_cmd", { fileName }),
  rescanOverlays: () => invoke<OverlayAssetDto[]>("rescan_overlays"),
  listGalleryPhotos: () => invoke<PhotoDto[]>("list_gallery_photos"),
  deleteGalleryPhoto: (fileName: string) =>
    invoke<PhotoDto[]>("delete_gallery_photo", { fileName }),
  openFolder: (kind: "captures" | "overlays" | "filters" | "lenses") =>
    invoke<void>("open_folder", { kind }),
};
