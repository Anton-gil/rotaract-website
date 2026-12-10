"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import type { DocType } from "@/config/club";
import { BUTTON_BASE, BUTTON_STYLES, DocMark } from "@/components/ui";
import { openUploads, percent, recordUpload, sendFile, useLeaveWarning } from "@/lib/upload-client";

/** Files sent side by side. */
const AT_ONCE = 3;
const MAX_FILES = 50;

type Row = {
  key: string;
  /** The name the file gets in Drive. */
  name: string;
  size: number;
  sent: number;
  state: "waiting" | "sending" | "done" | "failed";
  note?: string;
};

/**
 * The Upload button on a document card. The portal names each file and opens
 * a Google upload session for it; the file then goes straight from this
 * device to Drive in chunks, and resumes by itself after a dropped connection
 * (the steps are in lib/upload-client.ts).
 */
export function UploadButton({
  event,
  type,
  label,
  multiple,
  accept,
}: {
  event: string;
  type: DocType;
  /** "Report", "Photos": for the button's accessible name. */
  label: string;
  multiple: boolean;
  accept: string;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<{ ok: boolean; text: string } | null>(null);
  const [, startTransition] = useTransition();
  useLeaveWarning(busy);

  const patch = (key: string, change: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));

  async function upload(files: File[]) {
    setSummary(null);
    setRows([]);
    if (files.length > MAX_FILES) {
      setSummary({ ok: false, text: `Pick up to ${MAX_FILES} files at a time.` });
      return;
    }
    setBusy(true);
    try {
      const start = await openUploads({
        event,
        type,
        files: files.map((f) => ({ name: f.name, size: f.size, mimeType: f.type })),
      });
      if ("error" in start) {
        setSummary({ ok: false, text: start.error });
        return;
      }
      const jobs = start.uploads.map((u, i) => ({ ...u, file: files[i] }));
      setRows(jobs.map((j) => ({ key: j.id, name: j.name, size: j.file.size, sent: 0, state: "waiting" })));

      let saved = 0;
      await eachLimit(jobs, AT_ONCE, async (job) => {
        patch(job.id, { state: "sending" });
        let fileId: string;
        try {
          let shown = -1;
          fileId = await sendFile(job.file, job.uploadUrl, (sent) => {
            const pct = percent(sent, job.file.size);
            if (pct !== shown) {
              shown = pct;
              patch(job.id, { sent });
            }
          });
        } catch (e) {
          patch(job.id, { state: "failed", note: e instanceof Error ? e.message : "The upload failed. Try again." });
          return;
        }
        saved++;
        const recorded = await recordUpload(job.id, fileId);
        patch(job.id, {
          state: "done",
          sent: job.file.size,
          note: recorded ? undefined : "Saved to Drive, but the portal couldn't record it. It shows after the next sync.",
        });
      });

      const failed = jobs.length - saved;
      // The new files now show in the card; keep only rows that still need reading.
      setRows((all) => all.filter((r) => r.state === "failed" || r.note));
      setSummary(
        saved > 0
          ? { ok: true, text: `${saved === 1 ? "1 file" : `${saved} files`} uploaded${failed ? `, ${failed} not` : ""}.` }
          : { ok: false, text: jobs.length === 1 ? "The file wasn't uploaded." : "None of the files were uploaded." },
      );
      if (saved > 0) startTransition(() => router.refresh());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => picker.current?.click()}
          disabled={busy}
          aria-busy={busy}
          aria-label={`${busy ? "Uploading" : "Upload"} ${label.toLowerCase()}`}
          className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary} disabled:cursor-wait disabled:opacity-70`}
        >
          <Upload aria-hidden className="size-4" />
          {busy ? "Uploading…" : "Upload"}
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          multiple={multiple}
          accept={accept}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            // Cleared so picking the same file again still counts as a change.
            e.currentTarget.value = "";
            if (files.length > 0) void upload(files);
          }}
        />
        <p role="status" className={`min-w-0 text-xs ${summary?.ok === false ? "font-medium text-flame-400" : "text-fg-muted"}`}>
          {summary?.text}
        </p>
      </div>
      {rows.length > 0 && (
        <ul className="space-y-3">
          {rows.map((r) => (
            <UploadRow key={r.key} row={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function UploadRow({ row }: { row: Row }) {
  const pct = row.state === "done" ? 100 : percent(row.sent, row.size);
  const moving = row.state === "waiting" || row.state === "sending";
  return (
    <li className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate text-sm text-fg">{row.name}</span>
        {row.state === "done" ? (
          <DocMark state="filed" size="sm" label="Uploaded" />
        ) : row.state === "failed" ? (
          <span className="shrink-0 text-xs font-semibold text-flame-400">Failed</span>
        ) : (
          <span className="tabular shrink-0 text-xs font-semibold text-fg-muted">{pct}%</span>
        )}
      </div>
      {moving && (
        <div aria-hidden className="mt-1.5 h-0.5">
          <div className="h-full rounded-full bg-gold-400 transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
      )}
      {row.note && <p className={`mt-1 text-xs ${row.state === "failed" ? "text-flame-400" : "text-fg-faint"}`}>{row.note}</p>}
    </li>
  );
}

// ------------------------------------------------------------ helpers

/** Runs `fn` over `items`, at most `limit` at a time. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
