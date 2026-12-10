"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { FontKey, ReportInput, ReportLayout } from "@/lib/report/pdf";
import { BUTTON_BASE, BUTTON_STYLES, Card, Skeleton } from "@/components/ui";
import { formatBytes } from "@/lib/format";
import { SaveToDrive } from "./save-to-drive";

type Built = { url: string; size: number; pages: (number | null)[]; input: ReportInput };

/**
 * The report as a PDF, built in the browser on the club's template. On md and
 * wider it shows in the page and rebuilds a moment after each change; phones
 * can't show a PDF inside a page, so there it's made when asked for and opens
 * in the phone's PDF viewer. pdf-lib loads only here, on demand.
 */
export function ReportPreview({
  input,
  fileName,
  focus = null,
  delay = 700,
  tall = false,
  blocked = null,
  driveSlug = null,
}: {
  input: ReportInput;
  fileName: string;
  /** The section to open the PDF at, by its place in `input.sections`. */
  focus?: number | null;
  /** How long after the last change to rebuild. */
  delay?: number;
  /** Fill the screen's height (the editor's side column). */
  tall?: boolean;
  /** Why the PDF can't be downloaded or saved yet (gaps to fill); the preview still shows. */
  blocked?: string | null;
  /** Offer "Save to Drive" for this event (whoever is writing the report). */
  driveSlug?: string | null;
}) {
  const wide = useMedia(WIDE);
  const [built, setBuilt] = useState<Built | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(input);
  const running = useRef(false);
  const again = useRef(false);
  const url = useRef<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    latest.current = input;
  });

  /** Builds from the latest input; a request during a build runs once it finishes. */
  const make = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      do {
        again.current = false;
        const from = latest.current;
        const result = await buildPdf(from);
        const next = URL.createObjectURL(new Blob([result.bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
        if (url.current) URL.revokeObjectURL(url.current);
        url.current = next;
        setBuilt({ url: next, size: result.bytes.byteLength, pages: result.sectionPages, input: from });
        setFailed(false);
      } while (again.current);
    } catch (error) {
      console.error("Building the report failed:", error);
      setFailed(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  // Wide screens: build straight away, then a moment after each change.
  useEffect(() => {
    if (!wide) return;
    const t = setTimeout(() => void make(), first.current ? 0 : delay);
    first.current = false;
    return () => clearTimeout(t);
  }, [input, wide, delay, make]);

  useEffect(
    () => () => {
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );

  const stale = built !== null && built.input !== input;
  const page = built && focus !== null ? (built.pages[focus] ?? null) : null;

  /** The PDF of the report as it stands now, for Save to Drive. */
  const makeBlob = useCallback(async (): Promise<Blob | null> => {
    const { bytes } = await buildPdf(latest.current);
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
  }, []);

  const fileCard = (
    <Card className="p-5 sm:p-6">
      <p className="break-words text-sm font-medium text-fg">{fileName}</p>
      <p aria-live="polite" className="mt-0.5 text-xs text-fg-faint">
        {failed
          ? null
          : busy
            ? "Making the PDF…"
            : built
              ? `PDF · ${formatBytes(built.size)}${stale && !wide ? " · changed since" : ""}`
              : wide
                ? "Making the PDF…"
                : "Phones can't show a PDF inside the page. Make it, then open it in your phone's PDF viewer."}
      </p>
      {failed && (
        <p className="mt-2 flex items-start gap-2 text-sm font-medium text-flame-400">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
          The PDF couldn&rsquo;t be made. Check your connection, then try again.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {(!wide || failed) && (!built || stale || failed) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void make()}
            className={`${BUTTON_BASE} ${BUTTON_STYLES.primary} disabled:opacity-60`}
          >
            {failed ? "Try again" : built ? "Make it again" : "Make the PDF"}
          </button>
        )}
        {built && !failed && !blocked && (
          <>
            <a
              href={built.url}
              download={fileName}
              className={`${BUTTON_BASE} ${driveSlug ? BUTTON_STYLES.secondary : wide || !stale ? BUTTON_STYLES.primary : BUTTON_STYLES.secondary}`}
            >
              Download PDF
            </a>
            <a href={built.url} target="_blank" rel="noopener" className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
              Open in new tab
            </a>
          </>
        )}
      </div>
      {blocked && !driveSlug && <p className="mt-3 text-xs text-fg-faint">{blocked}</p>}
      {driveSlug && (
        <div className="mt-4 border-t border-edge pt-4">
          {/* A fresh PDF from what's written now, not the preview's last build. */}
          <SaveToDrive slug={driveSlug} blocked={blocked} makePdf={makeBlob} />
        </div>
      )}
    </Card>
  );

  if (!wide) return fileCard;
  return (
    <div className="space-y-4">
      {built ? (
        <Card className="overflow-hidden p-2">
          <iframe
            title={`${input.title} report`}
            // Open at the page being worked on, page width, without the viewer's thumbnails.
            src={`${built.url}#${page ? `page=${page}&` : ""}view=FitH&navpanes=0`}
            className={`block w-full rounded-2xl bg-white ${tall ? "h-[calc(100dvh-14rem)] min-h-96" : "h-[80vh] min-h-96"}`}
          />
        </Card>
      ) : (
        <Skeleton className={`${tall ? "h-[calc(100dvh-14rem)]" : "h-[80vh]"} min-h-96 rounded-[var(--radius-card)]`} />
      )}
      {fileCard}
    </div>
  );
}

/** The preview's shape while the page loads. */
export function PreviewSkeleton({ children }: { children?: ReactNode }) {
  return (
    <div aria-busy className="space-y-4">
      <span className="sr-only">Loading the report</span>
      <Skeleton className="hidden h-[80vh] min-h-96 rounded-[var(--radius-card)] md:block" />
      <Card className="p-5 sm:p-6">
        <Skeleton className="h-4 w-48 max-w-full rounded-full" />
        <Skeleton className="mt-2 h-3 w-20 rounded-full" />
        <div className="mt-4 flex flex-wrap gap-2">
          <Skeleton className="h-10 w-36 rounded-full" />
          <Skeleton className="h-10 w-36 rounded-full" />
        </div>
      </Card>
      {children}
    </div>
  );
}

// ------------------------------------------------------------ building

type Base = { template: Uint8Array; fonts: Record<FontKey, Uint8Array> };

/** The template and fonts, fetched once per visit; a failed fetch is tried again next time. */
let base: Promise<Base> | null = null;
const icons = new Map<number, Promise<Uint8Array>>();

function loadBase(files: Record<FontKey, string>): Promise<Base> {
  if (!base) {
    base = (async () => {
      const keys = Object.keys(files) as FontKey[];
      const [template, fonts] = await Promise.all([
        fetchBytes("/report/template.pdf"),
        Promise.all(keys.map(async (k) => [k, await fetchBytes(`/report/fonts/${files[k]}`)] as const)),
      ]);
      return { template, fonts: Object.fromEntries(fonts) as Record<FontKey, Uint8Array> };
    })();
    base.catch(() => (base = null));
  }
  return base;
}

function loadIcon(n: number, file: string): Promise<Uint8Array> {
  let icon = icons.get(n);
  if (!icon) {
    icon = fetchBytes(`/report/sdg/${file}`);
    icons.set(n, icon);
    icon.catch(() => icons.delete(n));
  }
  return icon;
}

/** Builds the report's PDF, and says which page each section starts on. */
async function buildPdf(input: ReportInput): Promise<{ bytes: Uint8Array; sectionPages: (number | null)[] }> {
  const { buildReport, FONT_FILES, sdgFile } = await import("@/lib/report/pdf");
  const goals = [...new Set(input.sdgs)].filter((n) => Number.isInteger(n) && n >= 1 && n <= 17);
  const [{ template, fonts }, sdgIcons] = await Promise.all([
    loadBase(FONT_FILES),
    Promise.all(goals.map(async (n) => [n, await loadIcon(n, sdgFile(n))] as const)),
  ]);
  const layout: ReportLayout = { sectionPages: [] };
  const bytes = await buildReport(input, { template, fonts, sdgIcons: new Map(sdgIcons) }, layout);
  return { bytes, sectionPages: layout.sectionPages };
}

async function fetchBytes(path: string): Promise<Uint8Array> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

// ------------------------------------------------------------ screen size

/** Tailwind's md breakpoint: from here a PDF can show inside the page. */
const WIDE = "(min-width: 48rem)";

/** Whether a media query matches; false while rendering on the server. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
