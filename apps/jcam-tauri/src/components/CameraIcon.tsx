import {
  CameraIcon,
  DeviceMobileCameraIcon,
  LaptopIcon,
  MonitorPlayIcon,
  WebcamIcon,
  WebcamSlashIcon,
} from "@phosphor-icons/react";

export type CameraKind = "integrated" | "mobile" | "virtual" | "cinema" | "webcam" | "none";

export function classifyCamera(name: string | null | undefined): CameraKind {
  if (!name) return "none";
  const lower = name.toLowerCase();
  if (/(integrated|built-in|internal|facetime|laptop|notebook|rgb camera)/.test(lower)) {
    return "integrated";
  }
  if (/(iphone|ipad|android|phone|mobile|droidcam|iriun|epoccam|camo)/.test(lower)) {
    return "mobile";
  }
  if (/(obs|virtual|loopback|v4l2loopback|ndi|snap camera|manycam)/.test(lower)) {
    return "virtual";
  }
  if (/(elgato|cam link|capture|hdmi|sony|canon|eos|nikon|fuji|lumix|blackmagic|red|dslr)/.test(lower)) {
    return "cinema";
  }
  return "webcam";
}

export function cameraKindLabel(kind: CameraKind): string {
  switch (kind) {
    case "integrated":
      return "Built-in";
    case "mobile":
      return "Mobile";
    case "virtual":
      return "Virtual";
    case "cinema":
      return "Capture / Cinema";
    case "webcam":
      return "USB Webcam";
    case "none":
      return "Disconnected";
  }
}

export function CameraTypeIcon({
  name,
  size = 16,
  active = false,
  className,
}: {
  name: string | null | undefined;
  size?: number;
  active?: boolean;
  className?: string;
}) {
  const kind = classifyCamera(name);
  const weight = active ? "duotone" : "regular";

  switch (kind) {
    case "integrated":
      return <LaptopIcon size={size} weight={weight} className={className} />;
    case "mobile":
      return <DeviceMobileCameraIcon size={size} weight={weight} className={className} />;
    case "virtual":
      return <MonitorPlayIcon size={size} weight={weight} className={className} />;
    case "cinema":
      return <CameraIcon size={size} weight={weight} className={className} />;
    case "webcam":
      return <WebcamIcon size={size} weight={weight} className={className} />;
    case "none":
      return <WebcamSlashIcon size={size} weight="regular" className={className} />;
  }
}
