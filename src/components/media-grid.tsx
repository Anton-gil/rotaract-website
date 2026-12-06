"use client";

import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Film, ImageIcon, Play, X } from "lucide-react";
import { BUTTON_BASE, BUTTON_STYLES } from "@/components/ui";

export type MediaItem = {
  id: string;
  name: string;
  category: "image" | "video";
  duration: string | null;
  link: string | null;
};

const thumb = (id: string, size: number) => `/api/drive/thumbnail/${encodeURIComponent(id)}?s=${size}`;

/** Round control in the lightbox: close, previous, next. */
const ROUND =
  "grid size-11 shrink-0 place-items-center rounded-full border border-edge-strong bg-surface text-fg transition-colors hover:border-gold-400 hover:text-gold-300";

/**
 * Photo and video grid with a lightbox. Thumbnails come through the portal's
 * read-only proxy (Drive renders HEIC photos and video frames as JPEG); videos
 * play in Drive's own player, which needs the viewer to be signed in to Google.
 */
export function MediaGrid({ items, columns = "dense" }: { items: MediaItem[]; columns?: "dense" | "wide" }) {
  const [open, setOpen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open !== null && !d.open) d.showModal();
    if (open === null && d.open) d.close();
  }, [open]);

  const step = useCallback(
    (delta: number) => setOpen((i) => (i === null ? i : (i + delta + items.length) % items.length)),
    [items.length],
  );

  const current = open === null ? null : items[open];
  // Clicks on the dark area around the photo close the lightbox.
  const closeOnBackdrop = (e: MouseEvent<HTMLElement>) => {
    if (e.target === e.currentTarget) setOpen(null);
  };

  return (
    <>
      <ul
        className={`grid gap-2 sm:gap-3 ${
          columns === "dense" ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
        }`}
      >
        {items.map((item, i) => (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              onClick={() => setOpen(i)}
              className="group relative block aspect-square w-full overflow-hidden rounded-2xl bg-surface-2"
            >
              <span className="absolute inset-0 grid place-items-center text-fg-faint">
                {item.category === "video" ? (
                  <Film aria-hidden strokeWidth={1.5} className="size-6" />
                ) : (
                  <ImageIcon aria-hidden strokeWidth={1.5} className="size-6" />
                )}
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by our own Drive proxy */}
              <img
                src={thumb(item.id, 400)}
                alt={item.name}
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
                className="relative size-full object-cover transition-opacity group-hover:opacity-80"
              />
              {item.category === "video" && (
                <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-bg/80 px-2 py-1.5 text-xs font-medium text-fg">
                  <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-fg text-bg">
                    <Play className="size-2.5 translate-x-px fill-current" />
                  </span>
                  <span className="tabular truncate">{item.duration ?? "Video"}</span>
                </span>
              )}
              <span className="sr-only">Open {item.name}</span>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
        onClick={closeOnBackdrop}
        className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/90 p-0 text-fg backdrop:bg-black/60"
      >
        {current && (
          <div className="flex h-full flex-col" onClick={closeOnBackdrop}>
            <div className="flex items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
              <p id={titleId} className="min-w-0 flex-1 truncate text-sm font-semibold">
                {current.name}
              </p>
              {current.link && (
                <a href={current.link} target="_blank" rel="noopener noreferrer" className={`${BUTTON_BASE} ${BUTTON_STYLES.primary} shrink-0`}>
                  Open in Drive <ArrowUpRight aria-hidden strokeWidth={2} className="size-4" />
                </a>
              )}
              <button type="button" onClick={() => setOpen(null)} aria-label="Close" className={ROUND}>
                <X aria-hidden strokeWidth={2} className="size-5" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center px-4 sm:px-8" onClick={closeOnBackdrop}>
              {current.category === "video" ? (
                <iframe
                  key={current.id}
                  src={`https://drive.google.com/file/d/${encodeURIComponent(current.id)}/preview`}
                  title={current.name}
                  allow="autoplay; fullscreen"
                  className="aspect-video w-full max-w-5xl rounded-2xl bg-black"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- served by our own Drive proxy
                <img
                  key={current.id}
                  src={thumb(current.id, 1600)}
                  alt={current.name}
                  className="max-h-full max-w-full rounded-2xl object-contain"
                />
              )}
            </div>
            <div className="flex items-center justify-center gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3" onClick={closeOnBackdrop}>
              {items.length > 1 && (
                <button type="button" onClick={() => step(-1)} aria-label="Previous" className={ROUND}>
                  <ChevronLeft aria-hidden strokeWidth={2} className="size-5" />
                </button>
              )}
              <p className="tabular min-w-[4.5rem] text-center text-sm text-fg-muted">
                {open! + 1} of {items.length}
              </p>
              {items.length > 1 && (
                <button type="button" onClick={() => step(1)} aria-label="Next" className={ROUND}>
                  <ChevronRight aria-hidden strokeWidth={2} className="size-5" />
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
