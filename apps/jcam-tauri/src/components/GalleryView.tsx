import { useState } from "react";
import type { PhotoDto } from "../lib/types";
import {
  BackIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  TrashIcon,
} from "./Icons";

interface GalleryViewProps {
  photos: PhotoDto[];
  selected: number;
  onSelect: (idx: number) => void;
  onClose: () => void;
  onDelete: (fileName: string) => void;
  onOpenFolder: () => void;
}

export function GalleryView({
  photos,
  selected,
  onSelect,
  onClose,
  onDelete,
  onOpenFolder,
}: GalleryViewProps) {
  const [dims, setDims] = useState<[number, number] | null>(null);
  const current = photos[selected] ?? null;

  return (
    <div className="w-full h-full flex flex-col bg-[#07080a]">
      {/* Header */}
      <header className="h-10 shrink-0 px-3.5 bg-[#0d0e11] border-b border-[#1c1f26] grid grid-cols-[1fr_auto_1fr] items-center">
        <div className="flex items-center gap-2">
          <button
            type="button"
            title="Back to camera (Esc)"
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
          >
            <BackIcon />
          </button>
          {photos.length > 0 && (
            <span className="font-telemetry text-[11.5px] text-[#848a96]">
              {selected + 1} / {photos.length}
            </span>
          )}
        </div>

        <div className="font-telemetry text-[11.5px] text-[#ebedf0] truncate max-w-[360px]">
          {current
            ? dims
              ? `${current.fileName}   ${dims[0]}x${dims[1]}`
              : current.fileName
            : ""}
        </div>

        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            title="Open captures folder"
            onClick={onOpenFolder}
            className="w-7 h-7 rounded-md flex items-center justify-center text-[#848a96] hover:text-[#ebedf0] hover:bg-[#1b1e24] transition-colors cursor-pointer"
          >
            <FolderIcon />
          </button>
          {current && (
            <button
              type="button"
              title="Delete photo (Del)"
              onClick={() => onDelete(current.fileName)}
              className="w-7 h-7 rounded-md flex items-center justify-center text-[#848a96] hover:text-[#e53935] hover:bg-[#1b1e24] transition-colors cursor-pointer"
            >
              <TrashIcon />
            </button>
          )}
        </div>
      </header>

      {/* Main preview stage */}
      <main className="relative flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
        {current ? (
          <img
            key={current.url}
            src={current.url}
            alt={current.fileName}
            onLoad={(e) =>
              setDims([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])
            }
            className="max-w-full max-h-full object-contain ring-1 ring-[#1c1f26]"
          />
        ) : (
          <div className="relative w-[260px] h-[140px] flex items-center justify-center">
            <svg
              className="pointer-events-none absolute inset-0 w-full h-full text-[#22262f]"
              viewBox="0 0 260 140"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
            >
              <path d="M1 18V1h17M259 18V1h-17M1 122v17h17M259 122v17h-17" />
            </svg>
            <span className="text-[13px] text-[#848a96]">No photos yet</span>
          </div>
        )}

        {photos.length > 1 && selected > 0 && (
          <button
            type="button"
            title="Previous (Left)"
            onClick={() => onSelect(selected - 1)}
            className="absolute left-4 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#121418]/80 hover:bg-[#1e222b] text-[#9aa0ac] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronLeftIcon />
          </button>
        )}

        {photos.length > 1 && selected + 1 < photos.length && (
          <button
            type="button"
            title="Next (Right)"
            onClick={() => onSelect(selected + 1)}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#121418]/80 hover:bg-[#1e222b] text-[#9aa0ac] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronRightIcon />
          </button>
        )}
      </main>

      {/* Bottom filmstrip */}
      <footer className="h-[84px] shrink-0 px-4 bg-[#0d0e11] border-t border-[#1c1f26] flex items-center">
        {photos.length === 0 ? (
          <div className="w-full text-center text-[12px] text-[#4e5460]">
            Captured photos appear here
          </div>
        ) : (
          <div className="w-full flex items-center gap-2 overflow-x-auto studio-scroll py-2">
            {photos.map((photo, idx) => {
              const active = idx === selected;
              return (
                <button
                  key={photo.fileName}
                  type="button"
                  onClick={() => onSelect(idx)}
                  className={`w-[58px] h-[58px] shrink-0 rounded-[6px] overflow-hidden bg-[#07080a] transition-all cursor-pointer ${
                    active
                      ? "ring-2 ring-[#f5a623]"
                      : "ring-1 ring-[#22262f] hover:ring-[#6a7180] opacity-75 hover:opacity-100"
                  }`}
                >
                  <img
                    src={photo.url}
                    alt={photo.fileName}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}
      </footer>
    </div>
  );
}
