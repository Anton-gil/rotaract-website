"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_BASE, BUTTON_STYLES, DocMark, TEXT_LINK } from "@/components/ui";
import {
  nextVersion,
  openUploads,
  percent,
  recordUpload,
  sendFile,
  useLeaveWarning,
  type Failure,
} from "@/lib/upload-client";
import type { NextVersion } from "@/lib/uploads";
import { FormMessage } from "../../../account/form-bits";

type Saved = { name: string; fileId: string; recorded: boolean };

/**
 * Save to Drive for a finished report. It first asks, saying which folder the
 * report goes in and what it will be called; then it makes the PDF and
 * uploads it as the event's report, the same way the Upload button on the
 * event page does (lib/upload-client.ts). Every save adds a new file ("… -
 * Report v2.pdf" for the second), so earlier versions stay in Drive and the
 * newest counts. Like any upload, it then waits for review.
 */
export function SaveToDrive({
  slug,
  makePdf,
  blocked,
}: {
  slug: string;
  /** Builds the current report's PDF; resolves to null if it can't be built. */
  makePdf: () => Promise<Blob | null>;
  /** Why it can't be saved yet (e.g. "Fill the 3 gaps marked [TO FILL] first."), or null. Shown instead of the button. */
  blocked: string | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  /** The name and folder the next version gets; null while the portal is asked. */
  const [plan, setPlan] = useState<NextVersion | Failure | null>(null);
  /** The confirm button's text while saving ("Saving… 40%"); null when not saving. */
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const asked = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const backToTrigger = useRef(false);
  const id = useId();
  const busy = progress !== null;
  useLeaveWarning(busy);

  // Opening the question puts focus on Cancel, so a second press can't save
  // by accident; closing it puts focus back on Save to Drive.
  useEffect(() => {
    if (open) {
      cancel.current?.focus();
    } else if (backToTrigger.current) {
      backToTrigger.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  /** Asks the portal what the next version will be called. Only the latest answer counts. */
  async function askName() {
    const n = ++asked.current;
    setPlan(null);
    const answer = await nextVersion(slug, "report", "pdf");
    if (asked.current === n) setPlan(answer);
  }

  function openQuestion() {
    setSaved(null);
    setError(null);
    setOpen(true);
    void askName();
  }

  function closeQuestion() {
    if (busy) return;
    asked.current++;
    setError(null);
    backToTrigger.current = true;
    setOpen(false);
  }

  async function save() {
    if (busy) return;
    setError(null);
    setProgress("Making the PDF…");
    try {
      let pdf: Blob | null = null;
      try {
        pdf = await makePdf();
      } catch (e) {
        console.error("Making the report's PDF failed:", e);
      }
      if (!pdf) {
        setError("The PDF couldn't be made. Check your connection, then try again.");
        return;
      }
      setProgress("Saving…");
      const opened = await openUploads({
        event: slug,
        type: "report",
        // The portal names the file itself; this name only gives the extension.
        files: [{ name: "Report.pdf", size: pdf.size, mimeType: "application/pdf" }],
        versioned: true,
      });
      if ("error" in opened) {
        setError(opened.error);
        return;
      }
      const [upload] = opened.uploads;
      let shown = -1;
      const fileId = await sendFile(pdf, upload.uploadUrl, (sent) => {
        const pct = percent(sent, pdf.size);
        if (pct !== shown) {
          shown = pct;
          setProgress(`Saving… ${pct}%`);
        }
      });
      setProgress("Saving…");
      const recorded = await recordUpload(upload.id, fileId);
      setSaved({ name: upload.name, fileId, recorded });
      backToTrigger.current = true;
      setOpen(false);
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "The report wasn't saved. Try again.");
    } finally {
      setProgress(null);
    }
  }

  const planned = plan && !("error" in plan) ? plan : null;
  // A problem trying again won't fix (no permission, Drive not connected): nothing to confirm.
  const refused = plan && "error" in plan && !plan.retry ? plan.error : null;
  // A save already running carries on; otherwise a reason not to save replaces the question.
  const asking = open && (!blocked || busy);

  return (
    <div className="space-y-3">
      {asking ? (
        <div
          role="group"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-about ${id}-error`}
          aria-busy={busy}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              closeQuestion();
            }
          }}
          className="rounded-2xl border border-edge-strong p-4 sm:p-5"
        >
          <p id={`${id}-title`} className="text-sm font-semibold text-fg">
            Save this report to Drive?
          </p>
          {!refused && (
            <div id={`${id}-about`}>
              <dl className="mt-3 grid grid-cols-1 gap-2 text-sm">
                <div className="min-w-0">
                  <dt className="text-xs text-fg-faint">Goes into</dt>
                  <dd className="break-words text-fg">{planned ? planned.folder : "This event's REPORTS folder"}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-fg-faint">Named</dt>
                  <dd className={`break-words ${planned ? "text-fg" : "text-fg-faint"}`}>
                    {planned ? planned.name : plan ? "Set when it saves" : "Checking…"}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-sm text-fg-muted">
                {versionText(planned?.version ?? null)} Saving adds a new file and replaces nothing, and the newest version
                counts.
              </p>
            </div>
          )}
          <div id={`${id}-error`}>
            <FormMessage state={{ error: error ?? refused ?? undefined }} className="mt-3" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {!refused && (
              <button
                type="button"
                onClick={() => void save()}
                aria-disabled={busy || undefined}
                className={`${BUTTON_BASE} ${BUTTON_STYLES.primary} tabular aria-disabled:cursor-wait aria-disabled:opacity-70`}
              >
                {progress ?? (error ? "Try again" : "Save to Drive")}
              </button>
            )}
            <button
              ref={cancel}
              type="button"
              onClick={closeQuestion}
              aria-disabled={busy || undefined}
              className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary} aria-disabled:cursor-not-allowed aria-disabled:opacity-60`}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : blocked ? (
        <p className="text-xs text-fg-faint">{blocked}</p>
      ) : (
        <button ref={trigger} type="button" onClick={openQuestion} className={`${BUTTON_BASE} ${BUTTON_STYLES.primary}`}>
          Save to Drive
        </button>
      )}
      <div aria-live="polite">{saved && <SavedLine saved={saved} />}</div>
    </div>
  );
}

/** "This will be version 3; versions 1–2 stay in Drive." */
function versionText(version: number | null): string {
  if (version === null) return "Earlier versions stay in Drive.";
  if (version === 1) return "This will be version 1.";
  if (version === 2) return "This will be version 2; version 1 stays in Drive.";
  return `This will be version ${version}; versions 1–${version - 1} stay in Drive.`;
}

/** The gold tick and the new file's name, as FormMessage shows "Saved.", with a link to the file in Drive. */
function SavedLine({ saved }: { saved: Saved }) {
  return (
    <p className="flex items-start gap-2 text-sm text-fg">
      <span className="mt-0.5">
        <DocMark state="filed" size="sm" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {saved.recorded
          ? `Saved to Drive as ${saved.name}. It now waits for review.`
          : `Saved to Drive as ${saved.name}, but the portal couldn't record it. It shows after the next sync.`}{" "}
        <a
          href={`https://drive.google.com/file/d/${encodeURIComponent(saved.fileId)}/view`}
          target="_blank"
          rel="noopener noreferrer"
          className={TEXT_LINK}
        >
          Open in Drive
        </a>
      </span>
    </p>
  );
}
