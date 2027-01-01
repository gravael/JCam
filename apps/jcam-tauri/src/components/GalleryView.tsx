import {
  CaretLeftIcon,
  CaretRightIcon,
  FolderOpenIcon,
  ImagesIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { PhotoDto } from "../lib/types";
import { Tip } from "./Tip";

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
    <motion.div
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.14 } }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      className="fixed inset-0 z-30 flex flex-col bg-[#07080a]"
    >
      {/* Header */}
      <header className="h-11 shrink-0 px-3.5 bg-[#0f1115] border-b border-[#1c1f27] grid grid-cols-[1fr_auto_1fr] items-center">
        <div className="flex items-center gap-2">
          <Tip label="Back to camera" shortcut="Esc" side="bottom">
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
            >
              <CaretLeftIcon size={17} weight="bold" />
            </button>
          </Tip>
          {photos.length > 0 && (
            <span className="font-telemetry text-[11.5px] text-[#7d8494]">
              {selected + 1} / {photos.length}
            </span>
          )}
        </div>

        <div className="font-telemetry text-[11.5px] text-[#eceef2] truncate max-w-[380px]">
          {current
            ? dims
              ? `${current.fileName}   ${dims[0]}x${dims[1]}`
              : current.fileName
            : ""}
        </div>

        <div className="flex items-center justify-end gap-1">
          <Tip label="Open captures folder" side="bottom">
            <button
              type="button"
              onClick={onOpenFolder}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#eceef2] hover:bg-[#191d25] transition-colors cursor-pointer"
            >
              <FolderOpenIcon size={16} />
            </button>
          </Tip>
          {current && (
            <Tip label="Delete photo" shortcut="Del" side="bottom">
              <button
                type="button"
                onClick={() => onDelete(current.fileName)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#7d8494] hover:text-[#e53935] hover:bg-[#191d25] transition-colors cursor-pointer"
              >
                <TrashIcon size={16} />
              </button>
            </Tip>
          )}
        </div>
      </header>

      {/* Stage */}
      <main className="relative flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
        <AnimatePresence mode="wait">
          {current ? (
            <motion.img
              key={current.url}
              src={current.url}
              alt={current.fileName}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              onLoad={(e) =>
                setDims([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])
              }
              className="max-w-full max-h-full object-contain ring-1 ring-[#1d212a]"
            />
          ) : (
            <motion.div
              key="empty-gallery"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="w-[260px] h-[140px] rounded-xl border border-[#1d212a] bg-[#0c0e12]/70 flex flex-col items-center justify-center gap-2.5"
            >
              <ImagesIcon size={22} className="text-[#4f5563]" />
              <span className="text-[12.5px] text-[#7d8494]">No photos yet</span>
            </motion.div>
          )}
        </AnimatePresence>

        {photos.length > 1 && selected > 0 && (
          <Tip label="Previous" shortcut="←" side="right">
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => onSelect(selected - 1)}
              className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#12151b]/85 hover:bg-[#1d222c] border border-[#242934] text-[#9aa0ac] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <CaretLeftIcon size={18} weight="bold" />
            </motion.button>
          </Tip>
        )}

        {photos.length > 1 && selected + 1 < photos.length && (
          <Tip label="Next" shortcut="→" side="left">
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => onSelect(selected + 1)}
              className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#12151b]/85 hover:bg-[#1d222c] border border-[#242934] text-[#9aa0ac] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <CaretRightIcon size={18} weight="bold" />
            </motion.button>
          </Tip>
        )}
      </main>

      {/* Bottom filmstrip */}
      <footer className="h-[86px] shrink-0 px-4 bg-[#0f1115] border-t border-[#1c1f27] flex items-center">
        {photos.length === 0 ? (
          <div className="w-full text-center text-[12px] text-[#4f5563]">
            Captured photos appear here
          </div>
        ) : (
          <div className="w-full flex items-center gap-2 overflow-x-auto studio-scroll py-2">
            {photos.map((photo, idx) => {
              const active = idx === selected;
              return (
                <motion.button
                  key={photo.fileName}
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.95 }}
                  transition={{ duration: 0.14 }}
                  onClick={() => onSelect(idx)}
                  className={`relative w-[60px] h-[60px] shrink-0 rounded-lg overflow-hidden bg-[#07080a] cursor-pointer ${
                    active ? "opacity-100" : "opacity-65 hover:opacity-100"
                  }`}
                >
                  <img
                    src={photo.url}
                    alt={photo.fileName}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  {active ? (
                    <motion.span
                      layoutId="jcamGalleryActiveThumb"
                      transition={{ type: "spring", stiffness: 520, damping: 36 }}
                      className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-inset ring-[#f5a623]"
                    />
                  ) : (
                    <span className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset ring-[#242934]" />
                  )}
                </motion.button>
              );
            })}
          </div>
        )}
      </footer>
    </motion.div>
  );
}
