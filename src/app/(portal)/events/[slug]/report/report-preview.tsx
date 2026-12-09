"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { FontKey, ReportInput } from "@/lib/report/pdf";
import { BUTTON_BASE, BUTTON_STYLES, Card, Skeleton } from "@/components/ui";
import { formatBytes } from "@/lib/format";

type Result = { input: ReportInput; attempt: number } & ({ ok: true; url: string; size: number } | { ok: false });

/**
 * The report PDF, built in the browser on the club's template. pdf-lib loads
 * only here, on demand, so it stays out of the portal's main bundle. Below md
 * there is no inline preview (phone browsers can't show a PDF in a page): the
 * buttons open it in the phone's PDF viewer instead.
 */
export function ReportPreview({ input, fileName, children }: { input: ReportInput; fileName: string; children?: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const wide = useWide();

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    buildPdf(input).then(
      (bytes) => {
        if (!live) return;
        // pdf-lib's bytes sit on a plain ArrayBuffer.
        url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
        setResult({ input, attempt, ok: true, url, size: bytes.byteLength });
      },
      (error: unknown) => {
        if (!live) return;
        console.error("Building the report failed:", error);
        setResult({ input, attempt, ok: false });
      },
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [input, attempt]);

  // A result for older input, or from before "Try again", counts as still building.
  const current = result && result.input === input && result.attempt === attempt ? result : null;

  if (!current) return <PreviewSkeleton>{children}</PreviewSkeleton>;

  if (!current.ok) {
    return (
      <Layout side={children} onPhones>
        <Card className="p-5 sm:p-6">
          <p className="text-sm font-medium text-fg">The report couldn&rsquo;t be built.</p>
          <p className="mt-1 text-sm text-fg-muted">Check your connection, then try again.</p>
          <button
            type="button"
            onClick={() => setAttempt((a) => a + 1)}
            className={`${BUTTON_BASE} ${BUTTON_STYLES.primary} mt-4`}
          >
            Try again
          </button>
        </Card>
      </Layout>
    );
  }

  return (
    <Layout
      side={
        <>
          <Card className="p-5 sm:p-6">
            <p className="break-words text-sm font-medium text-fg">{fileName}</p>
            <p className="mt-0.5 text-xs text-fg-faint">PDF · {formatBytes(current.size)}</p>
            <p className="mt-3 text-sm text-fg-muted md:hidden">
              Phones can&rsquo;t show a PDF inside the page. Open it to see it in your phone&rsquo;s PDF viewer.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={current.url} download={fileName} className={`${BUTTON_BASE} ${BUTTON_STYLES.primary}`}>
                Download PDF
              </a>
              <a href={current.url} target="_blank" rel="noopener" className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
                Open in new tab
              </a>
            </div>
          </Card>
          {children}
        </>
      }
    >
      {wide && (
        <Card className="overflow-hidden p-2">
          <iframe
            title={`${input.title} report preview`}
            src={current.url}
            className="block h-[80vh] min-h-96 w-full rounded-2xl bg-white"
          />
        </Card>
      )}
    </Layout>
  );
}

/** While the PDF builds: a block the size of the preview (md and up), and the side panel's shape. */
export function PreviewSkeleton({ children }: { children?: ReactNode }) {
  return (
    <Layout
      busy
      side={
        <>
          <Card className="p-5 sm:p-6">
            <span className="sr-only">Building the report</span>
            <Skeleton className="h-4 w-48 max-w-full rounded-full" />
            <Skeleton className="mt-2 h-3 w-20 rounded-full" />
            <div className="mt-4 flex flex-wrap gap-2">
              <Skeleton className="h-10 w-36 rounded-full" />
              <Skeleton className="h-10 w-36 rounded-full" />
            </div>
          </Card>
          {children}
        </>
      }
    >
      <Skeleton className="h-[80vh] min-h-96 rounded-[var(--radius-card)]" />
    </Layout>
  );
}

/**
 * The main block beside the panel on large screens, above it on tablets. On
 * phones the main block shows only when `onPhones` (the error message).
 */
function Layout({
  children,
  side,
  busy = false,
  onPhones = false,
}: {
  children: ReactNode;
  side: ReactNode;
  busy?: boolean;
  onPhones?: boolean;
}) {
  return (
    <div aria-busy={busy || undefined} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      {children && <div className={onPhones ? "min-w-0" : "hidden min-w-0 md:block"}>{children}</div>}
      <div className="min-w-0 space-y-4">{side}</div>
    </div>
  );
}

// ------------------------------------------------------------ building

/** Loads the PDF builder, the template, the six fonts and the event's SDG icons, and builds the report. */
async function buildPdf(input: ReportInput): Promise<Uint8Array> {
  const { buildReport, FONT_FILES, sdgFile } = await import("@/lib/report/pdf");
  const keys = Object.keys(FONT_FILES) as FontKey[];
  const goals = [...new Set(input.sdgs)].filter((n) => Number.isInteger(n) && n >= 1 && n <= 17);
  const [template, fonts, icons] = await Promise.all([
    fetchBytes("/report/template.pdf"),
    Promise.all(keys.map(async (k) => [k, await fetchBytes(`/report/fonts/${FONT_FILES[k]}`)] as const)),
    Promise.all(goals.map(async (n) => [n, await fetchBytes(`/report/sdg/${sdgFile(n)}`)] as const)),
  ]);
  return buildReport(input, {
    template,
    fonts: Object.fromEntries(fonts) as Record<FontKey, Uint8Array>,
    sdgIcons: new Map(icons),
  });
}

async function fetchBytes(path: string): Promise<Uint8Array> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

// ------------------------------------------------------------ screen size

/** Tailwind's md breakpoint. */
const WIDE = "(min-width: 48rem)";

function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Whether the screen is md or wider, so the iframe is only made where it can
 * show the PDF. (A hidden iframe still loads, and some phones download it.)
 */
function useWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}
