/**
 * Uploads: an office bearer picks files on an event's page, and the portal
 * names them and files them in the right Drive folder, e.g.
 * REPORTS/Pattasu/2026-11-02 Pattasu - Report.pdf.
 *
 * The bytes go straight from the browser to Google through resumable upload
 * sessions, so big videos never pass through the portal (up to 5 GB a file).
 * The portal only ever adds: a second report is a new file (the newest
 * counts), and nothing in Drive is edited, moved or deleted.
 *
 * Flow: POST /api/uploads/start checks everything, finds or makes the folder,
 * and opens one Google upload session per file; the browser sends each file
 * in chunks; POST /api/uploads/finish checks the new file and records it. The
 * browser side is in lib/upload-client.ts.
 *
 * The Report Studio saves its PDF the same way, as the event's next version
 * ("… - Report v2.pdf"); POST /api/uploads/next tells it the name first, for
 * its confirmation.
 *
 * Server only.
 */
import { randomBytes } from "node:crypto";
import { CLUB, DOC_TYPES, normalize, type DocType } from "@/config/club";
import { getCurrentUser, siteOrigin, type SessionUser } from "@/lib/auth";
import { getDb, now } from "@/lib/db";
import { loadEventLayer } from "@/lib/events";
import { today } from "@/lib/format";
import {
  addToScan,
  createFolder,
  driveAccess,
  DriveError,
  driveItem,
  getDriveFile,
  getFolderId,
  isDriveId,
  listChildFolders,
  listChildNames,
  loadDriveData,
  scannedItem,
  startResumableUpload,
  type DriveItem,
} from "@/lib/drive";
import { logActivity } from "@/lib/people";
import { buildPortal, type Portal, type PortalEvent } from "@/lib/portal";
import { can, type Permission } from "@/lib/roles";

export const MAX_FILES = 50;
const GIB = 1024 ** 3;
/** Largest single file. Bigger ones go to Drive directly. */
const MAX_FILE_BYTES = 5 * GIB;
/** Largest total for one upload request. */
const MAX_REQUEST_BYTES = 20 * GIB;
/** Unfinished uploads one person may have open from the last hour. */
const MAX_OPEN_PER_HOUR = 150;
/** Google's upload sessions expire after a week, so older unfinished rows are dropped. */
const UNFINISHED_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** Largest JSON body the upload routes read. */
const MAX_BODY_BYTES = 100_000;

const FOLDER_MIME = "application/vnd.google-apps.folder";

/** An upload problem with a message written for people. */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Bills need the "bills" permission (Treasurer, President, System admin); everything else needs "upload". */
export function permissionFor(type: DocType): Permission {
  return type === "bills" ? "bills" : "upload";
}

// ------------------------------------------------------------ allowed files

type Kind = "image" | "video" | "doc";
type Rule = { kind: Kind; mime: string; also?: readonly string[] };

const IMAGES: Record<string, Rule> = {
  jpg: { kind: "image", mime: "image/jpeg", also: ["image/pjpeg"] },
  jpeg: { kind: "image", mime: "image/jpeg", also: ["image/pjpeg"] },
  png: { kind: "image", mime: "image/png" },
  webp: { kind: "image", mime: "image/webp" },
  heic: { kind: "image", mime: "image/heic", also: ["image/heif", "image/heic-sequence"] },
  heif: { kind: "image", mime: "image/heif", also: ["image/heic", "image/heif-sequence"] },
};

/** Photos and videos: any common camera or phone format. */
const MEDIA: Record<string, Rule> = {
  ...IMAGES,
  gif: { kind: "image", mime: "image/gif" },
  avif: { kind: "image", mime: "image/avif" },
  mp4: { kind: "video", mime: "video/mp4" },
  mov: { kind: "video", mime: "video/quicktime" },
  m4v: { kind: "video", mime: "video/x-m4v" },
  "3gp": { kind: "video", mime: "video/3gpp" },
  webm: { kind: "video", mime: "video/webm" },
  mkv: { kind: "video", mime: "video/x-matroska" },
  avi: { kind: "video", mime: "video/x-msvideo" },
};

/** Reports, posters, attendance, feedback and bills: office files, and images (posters, photographed bills). */
const DOCUMENTS: Record<string, Rule> = {
  pdf: { kind: "doc", mime: "application/pdf" },
  doc: { kind: "doc", mime: "application/msword" },
  docx: { kind: "doc", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xls: { kind: "doc", mime: "application/vnd.ms-excel" },
  xlsx: { kind: "doc", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  ppt: { kind: "doc", mime: "application/vnd.ms-powerpoint" },
  pptx: { kind: "doc", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  // Windows browsers often call a CSV an Excel file.
  csv: {
    kind: "doc",
    mime: "text/csv",
    also: ["application/vnd.ms-excel", "application/csv", "text/x-csv", "text/comma-separated-values", "text/plain"],
  },
  txt: { kind: "doc", mime: "text/plain" },
  ...IMAGES,
};

const rulesFor = (type: DocType) => (type === "photos" ? MEDIA : DOCUMENTS);

/** The file picker's accept attribute for a document type. */
export function acceptFor(type: DocType): string {
  if (type === "photos") return "image/*,video/*";
  const rules = Object.entries(rulesFor(type));
  return [...rules.map(([ext]) => `.${ext}`), ...new Set(rules.map(([, r]) => r.mime))].join(",");
}

/** What browsers send when they don't know a file's type. */
const UNKNOWN_TYPES = new Set(["", "application/octet-stream", "binary/octet-stream"]);
const MIME_SHAPE = /^[\w.+-]+\/[\w.+-]+$/;

type Picked = { name: string; size: number; mimeType: string };
type Checked = Picked & { ext: string; contentType: string };

/**
 * Checks one file's extension and declared type. Throws an UploadError that
 * names the file. The declared type is only used to refuse obvious
 * mismatches; Google is always given the type that belongs to the extension.
 */
function checkFile(f: Picked, type: DocType): Checked {
  const shown = cleanName(f.name) || "A file";
  const ext = extensionOf(f.name);
  const rule = ext ? rulesFor(type)[ext] : undefined;
  if (!ext || !rule) {
    throw new UploadError(
      type === "photos"
        ? `“${shown}” isn't a photo or video.`
        : `“${shown}” can't be filed here. Use a PDF, Word, Excel, PowerPoint, CSV or text file, or a photo.`,
    );
  }
  const declared = f.mimeType.toLowerCase().split(";")[0].trim();
  const unknown = UNKNOWN_TYPES.has(declared);
  const family = rule.kind === "doc" ? null : `${rule.kind}/`;
  const fits =
    unknown ||
    (MIME_SHAPE.test(declared) &&
      (declared === rule.mime || Boolean(rule.also?.includes(declared)) || (family !== null && declared.startsWith(family))));
  if (!fits) throw new UploadError(`“${shown}” doesn't look like a .${ext} file.`);
  if (f.size <= 0) throw new UploadError(`“${shown}” is empty.`);
  return { ...f, ext, contentType: rule.mime };
}

// ------------------------------------------------------------ names

/** No control characters or slashes, single spaces, trimmed. */
export function cleanName(raw: string): string {
  const visible = [...raw.normalize("NFC")]
    .filter((c) => {
      const code = c.codePointAt(0) ?? 0;
      return code >= 0x20 && (code < 0x7f || code > 0x9f);
    })
    .join("");
  return visible.replace(/[\\/]+/g, "-").replace(/\s+/g, " ").trim();
}

/** Cuts a name to `max` characters, keeping whole characters. */
function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : chars.slice(0, max).join("").trimEnd();
}

const MAX_NAME = 150;

function extensionOf(name: string): string | null {
  return name.trim().match(/\.([a-z0-9]{1,8})$/i)?.[1].toLowerCase() ?? null;
}

/**
 * "2026-11-02 Pattasu - Report": a document's name without its extension,
 * dated by the event date set on the site, else the event's earliest file,
 * else today.
 */
function docTitle(event: PortalEvent, label: string): string {
  const when = event.date ?? event.firstDate ?? "";
  const date = /^\d{4}-\d{2}-\d{2}/.test(when) ? when.slice(0, 10) : today();
  return `${date} ${clip(cleanName(event.name), 80)} - ${label}`;
}

/**
 * Drive names for a batch. Documents become "2026-11-02 Pattasu - Report.pdf"
 * ("… - Report 2.pdf" for the second in one go; see docTitle for the date);
 * photos and videos keep their own names. A name already in the folder gets
 * " (2)", " (3)" and so on.
 */
function nameFiles(files: Checked[], event: PortalEvent, type: DocType, label: string, taken: Set<string>): string[] {
  const titled = docTitle(event, label);
  const used = new Set(taken);
  return files.map((f, i) => {
    let stem: string;
    let ext: string;
    if (type === "photos") {
      const own = cleanName(f.name);
      ext = own.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? `.${f.ext}`;
      stem = own.slice(0, own.length - ext.length).trim() || `${titled}${i > 0 ? ` ${i + 1}` : ""}`;
    } else {
      ext = `.${f.ext}`;
      stem = `${titled}${i > 0 ? ` ${i + 1}` : ""}`;
    }
    stem = clip(stem, MAX_NAME - ext.length - 5);
    let name = `${stem}${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * The name for a new version of a document saved from the portal, such as the
 * Report Studio's PDF: "2026-11-02 Pattasu - Report.pdf" while the event has
 * no file for that document, then "… - Report v2.pdf", "… - Report v3.pdf".
 * Every file the event already has for the document counts as an earlier
 * version, and a name already in the folder moves on to the next number.
 * `ext` includes the dot.
 */
function versionName(event: PortalEvent, type: DocType, ext: string, taken: Set<string>): { name: string; version: number } {
  const label = DOC_TYPES.find((d) => d.key === type)!.label;
  const stem = clip(docTitle(event, label), MAX_NAME - ext.length - 5);
  for (let version = event.docs[type].files.length + 1; ; version++) {
    const name = version === 1 ? `${stem}${ext}` : `${stem} v${version}${ext}`;
    if (!taken.has(name.toLowerCase())) return { name, version };
  }
}

// ------------------------------------------------------------ folders

type Folder = { id: string; path: string };

/** A Drive file or folder, or null when it doesn't exist or this account can't see it. */
async function findDriveFile(id: string) {
  try {
    return await getDriveFile(id);
  } catch (e) {
    if (e instanceof DriveError && (e.googleStatus === 403 || e.googleStatus === 404)) return null;
    throw e;
  }
}

/**
 * Whether a folder from the scan is still where the scan says it is: each
 * folder's parents in Drive include the folder above it, ending at the current
 * club folder. A stale scan (an old club folder, or a folder moved away) then
 * can't send uploads outside the club's tree.
 */
async function stillInClubTree(portal: Portal, folder: DriveItem, rootId: string): Promise<boolean> {
  let current: DriveItem | undefined = folder;
  for (let depth = 0; current?.id && depth < 12; depth++) {
    const f = await findDriveFile(current.id);
    if (!f || f.trashed || f.mimeType !== FOLDER_MIME) return false;
    if (current.parent === "") return Boolean(f.parents?.includes(rootId));
    const above = portal.folders.get(current.parent);
    if (!above?.id || !f.parents?.includes(above.id)) return false;
    current = above;
  }
  return false;
}

// Folder lookups run one at a time per place, so two people uploading to a
// new event at once share one new folder instead of making two.
const folderLocks = new Map<string, Promise<unknown>>();
async function locked<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (folderLocks.get(key) ?? Promise.resolve()).then(task, task);
  const tail = run.catch(() => undefined);
  folderLocks.set(key, tail);
  try {
    return await run;
  } finally {
    if (folderLocks.get(key) === tail) folderLocks.delete(key);
  }
}

/**
 * The folder inside `parent` that `matches`, asking Drive itself (so a folder
 * someone made since the last sync is reused), or a new one called `name`.
 * Every folder used is collected in `seen` so it can be added to the scan.
 */
async function findOrCreate(
  portal: Portal,
  parent: Folder,
  name: string,
  key: string,
  matches: (f: DriveItem) => boolean,
  seen: DriveItem[],
): Promise<Folder> {
  return locked(`${parent.id}/${key}`, async () => {
    const existing = (await listChildFolders(parent.id, parent.path)).filter((f) => f.id && matches(f));
    // Prefer the folder the portal already shows, then the oldest.
    const pick =
      existing.find((f) => portal.folders.get(f.path)?.id === f.id) ??
      existing.sort((a, b) => (a.created ?? "").localeCompare(b.created ?? ""))[0];
    const folder = pick ?? (await createFolder(name, parent));
    seen.push(folder);
    return { id: folder.id!, path: folder.path };
  });
}

/** A folder name that the portal will read back as this event. */
function eventFolderName(portal: Portal, event: PortalEvent): string {
  const candidates = [
    cleanName(event.name),
    ...DOC_TYPES.flatMap((d) => event.docs[d.key].folders.map((f) => cleanName(f.name))),
  ];
  return clip(candidates.find((c) => c && portal.slugFor(c) === event.slug) ?? cleanName(event.name), 100);
}

/**
 * Where this event's files of this type go: the event's folder inside the
 * document type's folder (e.g. ATTENDANCE/EVENTS/Pattasu), made if missing.
 */
async function resolveFolder(portal: Portal, event: PortalEvent, type: DocType): Promise<Folder> {
  const rootId = await getFolderId();
  if (!rootId) throw new UploadError("The club folder isn't set. The President sets it on the Setup page.", 409);

  const known = event.docs[type].folders.find((f) => f.id);
  if (known?.id && (await stillInClubTree(portal, known, rootId))) return { id: known.id, path: known.path };

  // Walk down from the current club folder, finding or making each folder.
  const dt = DOC_TYPES.find((d) => d.key === type)!;
  const seen: DriveItem[] = [];
  let parent: Folder = { id: rootId, path: "" };
  for (const segment of dt.folder.split("/")) {
    const key = normalize(segment);
    parent = await findOrCreate(portal, parent, segment, key, (f) => normalize(f.name) === key, seen);
  }
  const target = await findOrCreate(
    portal,
    parent,
    eventFolderName(portal, event),
    `event:${event.slug}`,
    (f) => portal.slugFor(f.name) === event.slug,
    seen,
  );
  await addToScan(seen);
  return target;
}

// ------------------------------------------------------------ availability

export type UploadGate = { open: true } | { open: false; reason: string };

/** Whether uploads can work right now: live Drive data, a club folder, and a connection with upload access. */
export async function uploadGate(): Promise<UploadGate> {
  const [data, access, folderId] = await Promise.all([loadDriveData(), driveAccess(), getFolderId()]);
  if (data.source !== "live" || !folderId || access === null) {
    return { open: false, reason: "Uploads open once the President connects Google Drive on the Setup page." };
  }
  if (access !== "write") {
    return { open: false, reason: "Uploads open once the President reconnects Google Drive with upload access." };
  }
  return { open: true };
}

// ------------------------------------------------------------ start

/**
 * `versioned`: one document saved as the event's next version (the Report
 * Studio), named by versionName instead of nameFiles.
 */
export type StartInput = { event: string; type: DocType; files: Picked[]; versioned: boolean };
export type StartedUpload = { id: string; uploadUrl: string; name: string };

/** The event slug and document type a request names. */
function eventAndType(b: Record<string, unknown>): { event: string; type: DocType } {
  if (typeof b.event !== "string" || !/^[a-z0-9-]{1,120}$/.test(b.event)) throw new UploadError("The request didn't say which event.");
  const type = DOC_TYPES.find((d) => d.key === b.type)?.key;
  if (!type) throw new UploadError("The request didn't say which document.");
  return { event: b.event, type };
}

export function parseStart(body: unknown): StartInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const { event, type } = eventAndType(b);
  if (!Array.isArray(b.files) || b.files.length === 0) throw new UploadError("Pick at least one file.");
  if (b.files.length > MAX_FILES) throw new UploadError(`Pick up to ${MAX_FILES} files at a time.`);
  const files = b.files.map((raw: unknown) => {
    const f = (raw ?? {}) as Record<string, unknown>;
    const name = typeof f.name === "string" ? f.name.slice(0, 500) : "";
    const size = typeof f.size === "number" && Number.isSafeInteger(f.size) && f.size >= 0 ? f.size : -1;
    const mimeType = typeof f.mimeType === "string" ? f.mimeType.slice(0, 200) : "";
    if (!name.trim() || size < 0) throw new UploadError("A file in the request had no name or size.");
    if (size > MAX_FILE_BYTES) {
      throw new UploadError(`“${cleanName(name) || "A file"}” is over 5 GB. Upload it to Drive directly or split it.`);
    }
    return { name, size, mimeType };
  });
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_REQUEST_BYTES) {
    throw new UploadError("That's over 20 GB in one go. Upload fewer files at a time.");
  }
  const versioned = b.versioned === true;
  if (versioned && (type === "photos" || files.length !== 1)) throw new UploadError("A new version is one document at a time.");
  return { event, type, files, versioned };
}

/** Throws unless this person's role may upload this document. */
function checkMayUpload(user: SessionUser, type: DocType) {
  if (!can(user.role, permissionFor(type))) {
    throw new UploadError(
      type === "bills" ? "Only the Treasurer and the President can upload bills." : "Your role can't upload documents.",
      403,
    );
  }
}

/** The portal as the last Drive sync saw it, and the event the upload is for. */
async function findEvent(slug: string): Promise<{ portal: Portal; event: PortalEvent }> {
  const [data, layer] = await Promise.all([loadDriveData(), loadEventLayer()]);
  const portal = buildPortal(data, layer);
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) throw new UploadError("That event isn't in the portal any more. Reload the page.", 404);
  return { portal, event };
}

/** Runs `fn` over `items`, at most `limit` at a time, keeping the order of results. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Checks the files, finds or makes the folder, names the files and opens one
 * Google upload session per file. Nothing is created in Drive until the
 * browser sends the bytes.
 */
export async function startUploads(user: SessionUser, input: StartInput): Promise<StartedUpload[]> {
  const d = await getDb();
  // Unfinished uploads older than a week can never finish: Google's sessions have expired.
  await d.query("DELETE FROM uploads WHERE finished_at IS NULL AND started_at < $1", [
    new Date(Date.now() - UNFINISHED_KEEP_MS).toISOString(),
  ]);

  checkMayUpload(user, input.type);
  const [open] = await d.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM uploads WHERE user_id = $1 AND finished_at IS NULL AND started_at >= $2",
    [user.id, new Date(Date.now() - 60 * 60 * 1000).toISOString()],
  );
  if (Number(open?.n ?? 0) >= MAX_OPEN_PER_HOUR) {
    throw new UploadError("Too many uploads at once. Wait for these to finish, then try again.", 429);
  }
  const gate = await uploadGate();
  if (!gate.open) throw new UploadError(gate.reason, 409);

  const { portal, event } = await findEvent(input.event);
  const label = DOC_TYPES.find((dt) => dt.key === input.type)!.label;
  const files = input.files.map((f) => checkFile(f, input.type));

  const folder = await resolveFolder(portal, event, input.type);
  const inScan = (portal.children.get(folder.path) ?? []).map((i) => i.name);
  const taken = new Set([...inScan, ...(await listChildNames(folder.id))].map((n) => n.trim().toLowerCase()));
  const names = input.versioned
    ? [versionName(event, input.type, `.${files[0].ext}`, taken).name]
    : nameFiles(files, event, input.type, label, taken);

  const description = `Uploaded by ${clip(cleanName(user.displayName), 80)} through the ${CLUB.shortName} portal`;
  const origin = siteOrigin();
  const urls = await mapLimit(files, 4, (f, i) =>
    startResumableUpload({ name: names[i], parentId: folder.id, mimeType: f.contentType, size: f.size, description, origin }),
  );

  const at = now();
  const ids = files.map(() => randomBytes(18).toString("base64url"));
  await d.batch(
    files.map((f, i) => ({
      text: `INSERT INTO uploads (id, user_id, event_slug, doc_type, folder_id, file_name, size, mime_type, started_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      params: [ids[i], user.id, event.slug, input.type, folder.id, names[i], f.size, f.contentType, at],
    })),
  );
  return files.map((_, i) => ({ id: ids[i], uploadUrl: urls[i], name: names[i] }));
}

// ------------------------------------------------------------ next version

export type NextInput = { event: string; type: DocType; ext: string };
export type NextVersion = { name: string; version: number; folder: string };

export function parseNext(body: unknown): NextInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const { event, type } = eventAndType(b);
  if (type === "photos") throw new UploadError("Photos don't have versions.");
  const ext = typeof b.ext === "string" ? b.ext.toLowerCase() : "";
  if (!Object.hasOwn(DOCUMENTS, ext)) throw new UploadError("That kind of file can't be filed here.");
  return { event, type, ext };
}

/**
 * What the next version of a document will be called and which folder it goes
 * in ("REPORTS/Pattasu"), for the confirmation before the Report Studio saves
 * to Drive. Checks what starting an upload checks, but reads only the portal's
 * copy of the Drive and changes nothing. Starting the upload names the file
 * again against the folder in Drive, so a file added there since the last
 * sync can move it on a number.
 */
export async function nextVersion(user: SessionUser, input: NextInput): Promise<NextVersion> {
  checkMayUpload(user, input.type);
  const gate = await uploadGate();
  if (!gate.open) throw new UploadError(gate.reason, 409);
  const { portal, event } = await findEvent(input.event);
  // The folder resolveFolder would pick, else the one it would make.
  const known = event.docs[input.type].folders.find((f) => f.id);
  const taken = new Set((known ? (portal.children.get(known.path) ?? []) : []).map((i) => i.name.trim().toLowerCase()));
  const root = DOC_TYPES.find((d) => d.key === input.type)!.folder;
  const folder = `${root}/${known ? known.name.trim() : eventFolderName(portal, event)}`;
  return { ...versionName(event, input.type, `.${input.ext}`, taken), folder };
}

// ------------------------------------------------------------ finish

export function parseFinish(body: unknown): { id: string; fileId: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.id !== "string" || !/^[\w-]{20,40}$/.test(b.id) || !isDriveId(b.fileId)) {
    throw new UploadError("The request didn't say which upload finished.");
  }
  return { id: b.id, fileId: b.fileId };
}

type UploadRow = {
  id: string;
  user_id: number | null;
  event_slug: string;
  doc_type: string;
  folder_id: string;
  file_name: string;
  drive_file_id: string | null;
  finished_at: string | null;
};

/**
 * Records a finished upload: the new file must be in the folder the upload
 * started for, with the name the portal gave it. Logs it and adds it to the
 * scan so the event page shows it straight away.
 */
export async function finishUpload(user: SessionUser, input: { id: string; fileId: string }): Promise<{ name: string }> {
  const d = await getDb();
  const [row] = await d.query<UploadRow>(
    "SELECT id, user_id, event_slug, doc_type, folder_id, file_name, drive_file_id, finished_at FROM uploads WHERE id = $1",
    [input.id],
  );
  if (!row || row.user_id !== user.id) throw new UploadError("That upload wasn't found.", 404);
  if (row.finished_at) {
    // A retry of a finish that already went through.
    if (row.drive_file_id === input.fileId) return { name: row.file_name };
    throw new UploadError("That upload is already finished.", 409);
  }

  // One answer for a missing, hidden, trashed or different file, so file IDs can't be probed.
  const file = await findDriveFile(input.fileId);
  if (!file || file.trashed || !file.parents?.includes(row.folder_id) || file.name.trim() !== row.file_name) {
    throw new UploadError("That file isn't the one this upload started.", 400);
  }

  const finished = await d.query<{ id: string }>(
    "UPDATE uploads SET drive_file_id = $1, finished_at = $2 WHERE id = $3 AND finished_at IS NULL RETURNING id",
    [input.fileId, now(), row.id],
  );
  // Another request finished it first.
  if (finished.length === 0) return { name: row.file_name };

  await logActivity(user.id, "upload", `${row.event_slug}/${row.doc_type}: ${row.file_name}`);
  const folder = await scannedItem(row.folder_id);
  if (folder) await addToScan([driveItem(file, folder.path)]);
  return { name: row.file_name };
}

// ------------------------------------------------------------ route helpers

export function uploadFailure(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
}

/**
 * An error as a JSON response. Messages written for people (UploadError,
 * DriveError) go through; anything else is logged here and shown as a plain
 * failure, so raw details never reach members.
 */
export function failureFrom(e: unknown): Response {
  if (e instanceof UploadError) return uploadFailure(e.message, e.status);
  if (e instanceof DriveError) return uploadFailure(e.message, 502);
  console.error("Upload failed:", e);
  return uploadFailure("Something went wrong. Try again.", 500);
}

/** Reads a request body as text, stopping as soon as it passes `limit` bytes (null then). */
async function readBody(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * For the upload route handlers: the request must come from the portal's own
 * pages and from a signed-in person (the proxy only checks that a cookie
 * exists). Returns the person and the JSON body, or a response to send back.
 */
export async function readUploadRequest(request: Request): Promise<{ user: SessionUser; body: unknown } | { response: Response }> {
  const origin = siteOrigin();
  if (request.headers.get("origin") !== origin) {
    return { response: uploadFailure(`Uploads only work from the portal at ${origin}.`, 403) };
  }
  const user = await getCurrentUser();
  if (!user) return { response: uploadFailure("You're signed out. Sign in again, then upload.", 401) };
  if (user.needsPassword) return { response: uploadFailure("Choose your password first, then upload.", 403) };
  const tooBig = () => ({ response: uploadFailure("Too many files in one request.", 413) });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooBig();
  let text: string | null;
  try {
    text = await readBody(request, MAX_BODY_BYTES);
  } catch {
    return { response: uploadFailure("The request didn't arrive in full. Try again.", 400) };
  }
  if (text === null) return tooBig();
  try {
    return { user, body: JSON.parse(text) as unknown };
  } catch {
    return { response: uploadFailure("The request wasn't readable. Reload the page and try again.", 400) };
  }
}
