/**
 * The browser side of uploads, shared by the Upload button on event pages and
 * Save to Drive in the Report Studio. The flow is the one in lib/uploads.ts:
 * the portal names each file and opens a Google upload session for it
 * (openUploads), the bytes go straight from this device to Drive in chunks and
 * resume by themselves after a dropped connection (sendFile), and the portal
 * then records the new file (recordUpload).
 *
 * Browser only.
 */
import { useEffect } from "react";
import type { DocType } from "@/config/club";
import type { NextVersion, StartedUpload } from "@/lib/uploads";

/** Google wants chunks in multiples of 256 KiB; 8 MiB keeps phones responsive. */
const CHUNK = 32 * 256 * 1024;

/** What a portal request that didn't work comes back as. `retry` is true when trying again may help. */
export type Failure = { error: string; retry: boolean };

/** How much of a file has gone, as a whole percentage. */
export const percent = (sent: number, size: number) => (size > 0 ? Math.min(100, Math.floor((sent / size) * 100)) : 0);

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** POSTs JSON to the portal. Failures come back as a plain message, never thrown. */
export async function postJson<T extends object>(url: string, body: unknown): Promise<T | Failure> {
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

/**
 * Asks the portal to check the files, name them and open one Google upload
 * session each. `versioned` saves one document as the event's next version
 * ("… - Report v2.pdf"); see versionName in lib/uploads.ts.
 */
export function openUploads(request: {
  event: string;
  type: DocType;
  files: { name: string; size: number; mimeType: string }[];
  versioned?: boolean;
}): Promise<{ uploads: StartedUpload[] } | Failure> {
  return postJson<{ uploads: StartedUpload[] }>("/api/uploads/start", request);
}

/** What the event's next version of a document will be called and which folder it goes in. Changes nothing. */
export function nextVersion(event: string, type: DocType, ext: string): Promise<NextVersion | Failure> {
  return postJson<NextVersion>("/api/uploads/next", { event, type, ext });
}

/** Tells the portal the file is in Drive; tries a few times if the connection drops. */
export async function recordUpload(id: string, fileId: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await postJson<{ ok: true }>("/api/uploads/finish", { id, fileId });
    if (!("error" in result)) return true;
    if (!result.retry) return false;
    await wait(1500 * attempt);
  }
  return false;
}

/** Leaving the page stops an upload, so while one runs the browser asks first. */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

// ------------------------------------------------------------ sending to Google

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
 * how much arrived, and carries on from there. Problems are thrown as errors
 * whose message is written for people.
 */
export async function sendFile(file: Blob, url: string, onSent: (sent: number) => void): Promise<string> {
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
