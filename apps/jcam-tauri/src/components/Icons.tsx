import type { GuideOverlay } from "../lib/types";

interface IconProps {
  className?: string;
}

export function RefreshIcon({ className = "w-4 h-4" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15.8 7.5A6.2 6.2 0 1 0 16 12" />
      <path d="M16 3.8v3.8h-3.8" />
    </svg>
  );
}

export function ChevronDownIcon({ className = "w-3.5 h-3.5" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.2 6.2 8 10l3.8-3.8" />
    </svg>
  );
}

export function FilterRingsIcon({ className = "w-[18px] h-[18px]" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4">
      <circle cx="10" cy="6.8" r="4.1" />
      <circle cx="6.8" cy="12.2" r="4.1" />
      <circle cx="13.2" cy="12.2" r="4.1" />
    </svg>
  );
}

export function OverlayLayersIcon({ className = "w-[18px] h-[18px]" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 3.2 17.2 7.4 10 11.6 2.8 7.4 10 3.2Z" />
      <path d="m2.8 11.6 7.2 4.2 7.2-4.2" />
    </svg>
  );
}

export function MirrorIcon({ className = "w-[18px] h-[18px]" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 3v14" />
      <path d="M7.5 5.5 3.2 14.5h4.3v-9Z" fill="currentColor" stroke="none" />
      <path d="M12.5 5.5 16.8 14.5h-4.3v-9Z" />
    </svg>
  );
}

export function GridIcon({ guide, className = "w-[18px] h-[18px]" }: IconProps & { guide: GuideOverlay }) {
  if (guide === "cross") {
    return (
      <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round">
        <path d="M3.5 7V3.5H7M16.5 7V3.5H13M3.5 13v3.5H7M16.5 13v3.5H13" />
        <path d="M10 6.5v7M6.5 10h7" />
      </svg>
    );
  }
  if (guide === "safe") {
    return (
      <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.35">
        <rect x="3" y="3" width="14" height="14" rx="1.8" />
        <rect x="6.2" y="6.2" width="7.6" height="7.6" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="3" y="3" width="14" height="14" rx="1.8" />
      <path d="M7.67 3v14M12.33 3v14M3 7.67h14M3 12.33h14" />
    </svg>
  );
}

export function CleanFrameIcon({ className = "w-[18px] h-[18px]" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round">
      <path d="M3.5 7.5V3.5h4M16.5 7.5V3.5h-4M3.5 12.5v4h4M16.5 12.5v4h-4" />
    </svg>
  );
}

export function CloseIcon({ className = "w-4 h-4" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6" />
    </svg>
  );
}

export function BackIcon({ className = "w-4 h-4" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.2 3.2 5.4 8l4.8 4.8" />
    </svg>
  );
}

export function FolderIcon({ className = "w-4 h-4" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 5.2V13a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V6.8a1.5 1.5 0 0 0-1.5-1.5H9.3L7.8 3.6H4a1.5 1.5 0 0 0-1.5 1.6Z" />
    </svg>
  );
}

export function TrashIcon({ className = "w-4 h-4" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 5h11M7 5V3.5h4V5M5 5l.6 9.2a1 1 0 0 0 1 .8h4.8a1 1 0 0 0 1-.8L13 5" />
    </svg>
  );
}

export function ChevronLeftIcon({ className = "w-5 h-5" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.5 4.5 7 10l5.5 5.5" />
    </svg>
  );
}

export function ChevronRightIcon({ className = "w-5 h-5" }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7.5 4.5 13 10l-5.5 5.5" />
    </svg>
  );
}
