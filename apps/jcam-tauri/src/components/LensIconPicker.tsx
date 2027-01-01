import {
  AlienIcon,
  ArrowCounterClockwiseIcon,
  BirdIcon,
  ButterflyIcon,
  CatIcon,
  CrownIcon,
  DogIcon,
  FireIcon,
  FlowerIcon,
  GhostIcon,
  HeartIcon,
  LightningIcon,
  MagicWandIcon,
  MaskHappyIcon,
  MoonIcon,
  PawPrintIcon,
  ProhibitIcon,
  RabbitIcon,
  RobotIcon,
  SkullIcon,
  SmileyWinkIcon,
  SparkleIcon,
  StarIcon,
  SunIcon,
  SunglassesIcon,
  UploadSimpleIcon,
  type Icon,
} from "@phosphor-icons/react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useRef, type ReactNode } from "react";

export interface LensIconOption {
  id: string;
  label: string;
  component: Icon;
}

export const LENS_ICON_OPTIONS: LensIconOption[] = [
  { id: "dog", label: "Dog", component: DogIcon },
  { id: "cat", label: "Cat", component: CatIcon },
  { id: "rabbit", label: "Rabbit", component: RabbitIcon },
  { id: "bird", label: "Bird", component: BirdIcon },
  { id: "paw", label: "Paw", component: PawPrintIcon },
  { id: "sunglasses", label: "Shades", component: SunglassesIcon },
  { id: "sparkle", label: "Sparkle", component: SparkleIcon },
  { id: "crown", label: "Crown", component: CrownIcon },
  { id: "mask", label: "Mask", component: MaskHappyIcon },
  { id: "wink", label: "Wink", component: SmileyWinkIcon },
  { id: "ghost", label: "Ghost", component: GhostIcon },
  { id: "robot", label: "Robot", component: RobotIcon },
  { id: "alien", label: "Alien", component: AlienIcon },
  { id: "skull", label: "Skull", component: SkullIcon },
  { id: "heart", label: "Heart", component: HeartIcon },
  { id: "fire", label: "Fire", component: FireIcon },
  { id: "star", label: "Star", component: StarIcon },
  { id: "lightning", label: "Bolt", component: LightningIcon },
  { id: "butterfly", label: "Butterfly", component: ButterflyIcon },
  { id: "flower", label: "Flower", component: FlowerIcon },
  { id: "wand", label: "Magic", component: MagicWandIcon },
  { id: "sun", label: "Sun", component: SunIcon },
  { id: "moon", label: "Moon", component: MoonIcon },
];

const ICON_MAP: Record<string, Icon> = {
  prohibit: ProhibitIcon,
  ...Object.fromEntries(LENS_ICON_OPTIONS.map((o) => [o.id, o.component])),
};

export function isCustomImageIcon(icon: string | null | undefined): boolean {
  return typeof icon === "string" && icon.startsWith("data:image/");
}

export function LensIcon({
  icon,
  active = false,
  size = 22,
}: {
  icon: string | null | undefined;
  active?: boolean;
  size?: number;
}) {
  if (isCustomImageIcon(icon)) {
    return (
      <img
        src={icon ?? ""}
        alt=""
        draggable={false}
        className="w-full h-full object-cover rounded-[inherit] pointer-events-none select-none"
      />
    );
  }
  const IconComp = (icon && ICON_MAP[icon]) || SparkleIcon;
  return <IconComp size={size} weight={active ? "duotone" : "regular"} />;
}

/** Resizes an uploaded image into a compact 96x96 PNG data URL for crisp icon tiles. */
function fileToIconDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format"));
      img.onload = () => {
        const size = 96;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        // Center-crop square so rectangular PNGs/JPGs fill the icon tile cleanly.
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - side) * 0.5;
        const sy = (img.naturalHeight - side) * 0.5;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

interface LensIconPickerProps {
  value: string;
  onChange: (icon: string) => void;
  onReset?: () => void;
  trigger: ReactNode;
  align?: "start" | "center" | "end";
}

export function LensIconPicker({
  value,
  onChange,
  onReset,
  trigger,
  align = "end",
}: LensIconPickerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          void fileToIconDataUrl(file)
            .then((dataUrl) => onChange(dataUrl))
            .catch(() => {});
        }}
      />

      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            sideOffset={6}
            align={align}
            className="z-50 w-[236px] p-2.5 rounded-xl bg-[#14171e]/95 backdrop-blur-md border border-[#242935] shadow-2xl space-y-2"
          >
            <div className="grid grid-cols-5 gap-1">
              {LENS_ICON_OPTIONS.map((opt) => {
                const selected = value === opt.id;
                const Comp = opt.component;
                return (
                  <DropdownMenu.Item
                    key={opt.id}
                    onSelect={() => onChange(opt.id)}
                    title={opt.label}
                    className={`h-9 rounded-lg flex items-center justify-center outline-none transition-colors cursor-pointer ${
                      selected
                        ? "bg-[#f5a623]/15 text-[#f5a623] ring-1 ring-[#f5a623]/70"
                        : "text-[#9aa0ac] hover:bg-[#1e2330] hover:text-[#eceef2] focus:bg-[#1e2330] focus:text-[#eceef2]"
                    }`}
                  >
                    <Comp size={18} weight={selected ? "duotone" : "regular"} />
                  </DropdownMenu.Item>
                );
              })}
            </div>

            <div className="pt-1.5 border-t border-[#222732] flex items-center gap-1.5">
              <DropdownMenu.Item
                onSelect={() => fileInputRef.current?.click()}
                className="flex-1 h-8 px-2.5 rounded-lg bg-[#1a1e28] hover:bg-[#232836] focus:bg-[#232836] text-[11.5px] font-medium text-[#eceef2] flex items-center justify-center gap-1.5 outline-none transition-colors cursor-pointer"
              >
                <UploadSimpleIcon size={14} />
                <span>Custom image</span>
              </DropdownMenu.Item>

              {onReset && (
                <DropdownMenu.Item
                  onSelect={onReset}
                  title="Reset default icon"
                  className="w-8 h-8 rounded-lg bg-[#1a1e28] hover:bg-[#232836] focus:bg-[#232836] text-[#8a909e] hover:text-[#eceef2] flex items-center justify-center outline-none transition-colors cursor-pointer"
                >
                  <ArrowCounterClockwiseIcon size={14} />
                </DropdownMenu.Item>
              )}
            </div>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  );
}
