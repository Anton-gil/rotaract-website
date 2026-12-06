"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import type { DocType } from "@/config/club";
import { BUTTON_BASE, BUTTON_STYLES, DocMark } from "@/components/ui";

/** Google wants chunks in multiples of 256 KiB; 8 MiB keeps phones responsive. */
const CHUNK = 32 * 256 * 1024;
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

type Started = { id: string; uploadUrl: string; name: string };

/**
 * The Upload button on a document card. The portal names each file and opens
 * a Google upload session for it; the file then goes straight from this
 * device to Drive in chunks, and resumes by itself after a dropped connection.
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

  // Leaving the page stops the upload, so the browser asks first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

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
      const start = await postJson<{ uploads: Started[] }>("/api/uploads/start", {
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
        const recorded = await finish(job.id, fileId);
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

const percent = (sent: number, size: number) => (size > 0 ? Math.min(100, Math.floor((sent / size) * 100)) : 0);

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `fn` over `items`, at most `limit` at a time. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

type Failure = { error: string; retry: boolean };

/** POSTs JSON to the portal. Failures come back as a plain message, never thrown. */
async function postJson<T extends object>(url: string, body: unknown): Promise<T | Failure> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.ok && json) return json;
    return { error: json?.error ?? `The portal couldn't take that (${res.status}). Try again.`, retry: res.status >= 500 };
  } catch {
    return { error: "Can't reach the portal. Check the connection and try again.", retry: true };
  }
}

/** Tells the portal the file is in Drive; tries a few times if the connection drops. */
async function finish(id: string, fileId: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await postJson<{ ok: true }>("/api/uploads/finish", { id, fileId });
    if (!("error" in result)) return true;
    if (!result.retry) return false;
    await wait(1500 * attempt);
  }
  return false;
}

type Reply = { status: number; range: string | null; body: string };

/** One PUT to the Google upload session. XHR rather than fetch, for upload progress. */
function put(url: string, body: Blob | null, contentRange: string, onSent?: (bytes: number) => void): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Range", contentRange);
    if (onSent) xhr.upload.onprogress = (e) => onSent(e.loaded);
    xhr.onload = () => resolve({ status: xhr.status, range: xhr.getResponseHeader("Range"), body: xhr.responseText });
    xhr.onerror = () => reject(new Error("network"));
    xhr.onabort = () => reject(new Error("aborted"));
    xhr.send(body);
  });
}

function googleMessage(body: string): string | null {
  try {
    const message = (JSON.parse(body) as { error?: { message?: unknown } }).error?.message;
    return typeof message === "string" && message ? `Google Drive: ${message}` : null;
  } catch {
    return null;
  }
}

function fileIdFrom(body: string): string {
  try {
    const id = (JSON.parse(body) as { id?: unknown }).id;
    if (typeof id === "string" && id) return id;
  } catch {
    // Not JSON: fall through to the error below.
  }
  throw new Error("Google Drive didn't say where the file went. Check the folder in Drive.");
}

/**
 * Sends a file to a Google resumable upload session in chunks and returns the
 * new file's ID. A 308 reply means "send more" (its Range header says how much
 * arrived). After a dropped connection or a server error it waits, asks Google
 * how much arrived, and carries on from there.
 */
async function sendFile(file: File, url: string, onSent: (sent: number) => void): Promise<string> {
  const total = file.size;
  let offset = 0;
  let failures = 0;
  let stalls = 0;
  for (;;) {
    const sending = failures === 0;
    let reply: Reply | null;
    if (sending) {
      const from = offset;
      const end = Math.min(from + CHUNK, total);
      reply = await put(url, file.slice(from, end), `bytes ${from}-${end - 1}/${total}`, (n) => onSent(from + n)).catch(() => null);
    } else {
      await wait(Math.min(30_000, 1000 * 2 ** (failures - 1)));
      reply = await put(url, null, `bytes */${total}`).catch(() => null);
    }

    if (reply && (reply.status === 200 || reply.status === 201)) {
      onSent(total);
      return fileIdFrom(reply.body);
    }
    if (reply && reply.status === 308) {
      const next = reply.range ? Number(reply.range.match(/-(\d+)\s*$/)?.[1] ?? -1) + 1 : 0;
      if (sending && next <= offset) {
        if (++stalls > 3) throw new Error("Google Drive stopped taking the file. Try again.");
      } else {
        stalls = 0;
      }
      offset = next;
      failures = 0;
      onSent(offset);
      continue;
    }
    if (reply && (reply.status === 404 || reply.status === 410)) throw new Error("The upload expired. Try again.");
    if (reply && reply.status >= 400 && reply.status < 500 && reply.status !== 408 && reply.status !== 429) {
      throw new Error(googleMessage(reply.body) ?? `Google Drive refused the file (${reply.status}).`);
    }
    // A dropped connection, a timeout or a server error: wait, then ask how much arrived.
    if (++failures > 8) throw new Error("The connection keeps dropping. Try again on a steadier connection.");
  }
}
