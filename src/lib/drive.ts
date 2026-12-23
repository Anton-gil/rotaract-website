/**
 * Drive data for the portal, from one of two sources:
 *  - live: a scan of the club folder through the Google account connected on
 *    /setup, saved in the database (drive_scan, plus drive_added for what the
 *    portal added since);
 *  - snapshot: the inventory CSV made by tools/drive-inventory, on this
 *    computer only (no links or previews, but enough to show what exists).
 *
 * The club folder ID and the Google token (encrypted with TOKEN_SECRET) are in
 * the database's settings table.
 *
 * The portal writes to Drive in exactly two ways: it creates a folder, and it
 * creates a file (uploads, see src/lib/uploads.ts). It never updates, moves,
 * trashes, deletes or shares anything.
 *
 * Owner e-mail addresses are reduced to "club" or "member" as soon as they are
 * read and never stored or shown. Everything here runs on the server only.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { CLUB } from "@/config/club";
import { getDb, now } from "@/lib/db";

export type Ownership = "club" | "member" | "unknown";
export type Category =
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "doc"
  | "sheet"
  | "slides"
  | "form"
  | "archive"
  | "shortcut"
  | "other";

export type DriveItem = {
  /** Drive file ID; null for items from the snapshot. */
  id: string | null;
  /** Name exactly as in Drive (may have stray spaces); trim it for display. */
  name: string;
  /** Path of the containing folder, relative to the club folder ("" = top level). */
  parent: string;
  /** parent + "/" + name. Names can contain "/", so never split paths to walk them. */
  path: string;
  kind: "folder" | "file" | "shortcut";
  /** Human type label such as "PDF", "Google Doc" or "Image (jpeg)". */
  type: string;
  category: Category;
  owner: Ownership;
  size: number | null;
  /** yyyy-mm-dd */
  modified: string | null;
  created: string | null;
  link: string | null;
  thumb: boolean;
  durationMs?: number | null;
};

export type DriveData = {
  source: "live" | "snapshot" | "empty";
  rootName: string;
  /** ISO time of the scan or of the snapshot file. */
  asOf: string | null;
  items: DriveItem[];
  /** How many personal accounts own files (a count only). */
  memberAccounts: number;
};

// Exists only on this computer; the comment keeps the build from packing the data folder into the online version.
const SNAPSHOT_FILE = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "snapshot", "drive-inventory.csv");

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

const FOLDER_MIME = "application/vnd.google-apps.folder";
const SHORTCUT_MIME = "application/vnd.google-apps.shortcut";
/**
 * What new connections ask for. Full Drive access is the only scope that lets
 * the portal create files inside folders it didn't create (drive.file can't);
 * the code below still only ever creates folders and files.
 */
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
/** Connections made before uploads existed: reading works, uploads don't. */
export const DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly";

/** "write" when the stored token can add files, "read" when it is read-only. */
export type DriveAccess = "read" | "write";

function accessFromScope(scope: string): DriveAccess | null {
  const scopes = scope.split(" ");
  if (scopes.includes(DRIVE_SCOPE)) return "write";
  if (scopes.includes(DRIVE_READONLY_SCOPE)) return "read";
  return null;
}

const TYPE_NAMES: Record<string, string> = {
  [FOLDER_MIME]: "Folder",
  "application/vnd.google-apps.document": "Google Doc",
  "application/vnd.google-apps.spreadsheet": "Google Sheet",
  "application/vnd.google-apps.presentation": "Google Slides",
  "application/vnd.google-apps.form": "Google Form",
  "application/vnd.google-apps.drawing": "Google Drawing",
  "application/pdf": "PDF",
  "application/msword": "Word",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.ms-excel": "Excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.ms-powerpoint": "PowerPoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "text/csv": "CSV",
  "text/plain": "Text",
  "application/zip": "ZIP",
  "application/x-zip-compressed": "ZIP",
};

function typeName(mime: string): string {
  if (TYPE_NAMES[mime]) return TYPE_NAMES[mime];
  if (mime.startsWith("image/")) return `Image (${mime.slice(6)})`;
  if (mime.startsWith("video/")) return `Video (${mime.slice(6)})`;
  if (mime.startsWith("audio/")) return `Audio (${mime.slice(6)})`;
  return mime || "Unknown";
}

export function categoryOf(type: string): Category {
  const t = type.toLowerCase();
  if (t === "folder") return "folder";
  if (t.startsWith("shortcut")) return "shortcut";
  if (t.startsWith("image") || t === "google drawing") return "image";
  if (t.startsWith("video")) return "video";
  if (t.startsWith("audio")) return "audio";
  if (t === "pdf") return "pdf";
  if (t === "google doc" || t === "word" || t === "text") return "doc";
  if (t === "google sheet" || t === "excel" || t === "csv") return "sheet";
  if (t === "google slides" || t === "powerpoint") return "slides";
  if (t === "google form") return "form";
  if (t.includes("zip")) return "archive";
  return "other";
}

function ownership(email: string | undefined): Ownership {
  if (!email) return "unknown";
  return email.split("@")[0].toLowerCase() === CLUB.clubAccountName ? "club" : "member";
}

const joinPath = (parent: string, name: string) => (parent ? `${parent}/${name}` : name);

async function statOrNull(file: string) {
  try {
    return await stat(file);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- loading

let memo: { key: string; data: DriveData; ids: Set<string> } | null = null;

/** The best available Drive data: the live scan if there is one, else the snapshot. */
export async function loadDriveData(): Promise<DriveData> {
  return (await loadWithIds()).data;
}

async function loadWithIds() {
  // A small question first: has anything changed since this server last read the list?
  // The sync time counts too: after a disconnect the version starts at 1 again.
  const [v] = await (await getDb()).query<{ version: number | null; synced: string | null; added: number; last: string | null }>(
    `SELECT (SELECT version FROM drive_scan WHERE id = 1) AS version,
            (SELECT synced_at FROM drive_scan WHERE id = 1) AS synced,
            (SELECT count(*)::int FROM drive_added) AS added,
            (SELECT max(added_at)::text FROM drive_added) AS last`,
  );
  const version = v?.version ?? null;
  const snap = version === null ? await statOrNull(SNAPSHOT_FILE) : null;
  const key = version !== null ? `scan:${version}:${v.synced}:${v.added}:${v.last}` : snap ? `snap:${snap.mtimeMs}` : "empty";
  if (memo?.key === key) return memo;

  // A damaged scan counts as no scan: the portal falls back to the snapshot until the next sync.
  let data = version !== null ? await readScan() : null;
  if (!data) {
    const snapshot = snap ?? (await statOrNull(SNAPSHOT_FILE));
    data = snapshot
      ? parseSnapshot(await readFile(/*turbopackIgnore: true*/ SNAPSHOT_FILE, "utf8"), snapshot.mtime.toISOString())
      : { source: "empty", rootName: "Club Drive", asOf: null, items: [], memberAccounts: 0 };
  }
  const ids = new Set(data.items.flatMap((i) => (i.id ? [i.id] : [])));
  memo = { key, data, ids };
  return memo;
}

/** The live scan with what the portal added since, or null when there is none or it can't be read (logged, not thrown). */
async function readScan(): Promise<DriveData | null> {
  const d = await getDb();
  const [row] = await d.query<{ data: string }>("SELECT data FROM drive_scan WHERE id = 1");
  if (!row) return null;
  let data: DriveData;
  try {
    data = JSON.parse((await gunzipAsync(Buffer.from(row.data, "base64"))).toString("utf8")) as DriveData;
  } catch (e) {
    console.error("The saved Drive list can't be read; ignoring it until the next sync.", e instanceof Error ? e.message : e);
    return null;
  }
  if (!data || data.source !== "live" || !Array.isArray(data.items)) {
    console.error("The saved Drive list has an unexpected shape; ignoring it until the next sync.");
    return null;
  }
  const added = await d.query<{ item: string }>("SELECT item FROM drive_added ORDER BY added_at");
  if (added.length > 0) {
    const known = new Set(data.items.map((i) => i.id));
    for (const r of added) {
      try {
        const item = JSON.parse(r.item) as DriveItem;
        if (item.id && !known.has(item.id)) {
          data.items.push(item);
          known.add(item.id);
        }
      } catch {
        // A damaged row: the next sync lists the file anyway.
      }
    }
    data.items.sort((a, b) => a.path.localeCompare(b.path));
  }
  return data;
}

/** True when the file ID belongs to the scanned club folder (guards the thumbnail proxy). */
export async function isKnownFile(id: string): Promise<boolean> {
  return (await loadWithIds()).ids.has(id);
}

/** The scanned item with this Drive ID, if the live scan has it. */
export async function scannedItem(id: string): Promise<DriveItem | null> {
  const { data, ids } = await loadWithIds();
  return ids.has(id) ? (data.items.find((i) => i.id === id) ?? null) : null;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Columns: Folder path, Name, Kind, Type, Owner, Size (MB), Modified, Created, Depth. */
export function parseSnapshot(text: string, asOf: string): DriveData {
  const rows = parseCsv(text.replace(/^﻿/, "")).slice(1).filter((r) => r.length >= 9);
  const rootName = rows.find((r) => r[8] === "1")?.[0] ?? "Club Drive";
  const rel = (p: string) => (p === rootName ? "" : p.startsWith(rootName + "/") ? p.slice(rootName.length + 1) : p);
  const members = new Set<string>();
  const items: DriveItem[] = [];
  for (const [folderPath, name, kind, type, owner, sizeMb, modified, created] of rows) {
    if (kind !== "folder" && kind !== "file" && kind !== "shortcut") continue;
    const own = ownership(owner);
    if (own === "member") members.add(owner.toLowerCase());
    const parent = rel(folderPath);
    items.push({
      id: null,
      name,
      parent,
      path: joinPath(parent, name),
      kind,
      type,
      category: categoryOf(type),
      owner: own,
      size: sizeMb ? Math.round(parseFloat(sizeMb) * 1048576) : null,
      modified: modified || null,
      created: created || null,
      link: null,
      thumb: false,
    });
  }
  return { source: "snapshot", rootName, asOf, items, memberAccounts: members.size };
}

// --------------------------------------------------------------- settings

const FOLDER_KEY = "drive_folder";
const TOKEN_KEY = "drive_token";

async function getSetting(key: string): Promise<string | null> {
  const [row] = await (await getDb()).query<{ value: string }>("SELECT value FROM settings WHERE key = $1", [key]);
  return row?.value ?? null;
}

async function setSetting(key: string, value: string) {
  await (await getDb()).query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, now()],
  );
}

/** Forgets the saved Drive list, so nothing points into a tree the portal no longer reads. */
async function clearScan() {
  await (await getDb()).batch([{ text: "DELETE FROM drive_scan" }, { text: "DELETE FROM drive_added" }]);
  memo = null;
}

const DRIVE_ID = /^[\w-]{10,100}$/;

/** True for something shaped like a Drive file or folder ID (safe to put in a query). */
export function isDriveId(value: unknown): value is string {
  return typeof value === "string" && DRIVE_ID.test(value);
}

/** Accepts a folder link (…/folders/<id>?usp=…) or a bare ID. */
export function extractFolderId(input: string): string | null {
  const text = input.trim();
  const match = text.match(/folders\/([\w-]+)/) ?? text.match(/[?&]id=([\w-]+)/);
  const id = match ? match[1] : text;
  return DRIVE_ID.test(id) ? id : null;
}

export async function getFolderId(): Promise<string | null> {
  const id = (await getSetting(FOLDER_KEY)) ?? process.env.DRIVE_ROOT_FOLDER_ID?.trim() ?? "";
  return DRIVE_ID.test(id) ? id : null;
}

export async function saveFolderId(id: string) {
  const before = await getFolderId();
  await setSetting(FOLDER_KEY, id);
  // A different club folder: the old scan describes another tree, so nothing may point into it.
  if (before !== id) await clearScan();
}

// ------------------------------------------------------------ OAuth setup

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  const tokenSecret = process.env.TOKEN_SECRET ?? "";
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || "http://localhost:3000/api/google/callback";
  const missing: string[] = [];
  if (!clientId) missing.push("GOOGLE_CLIENT_ID");
  if (!clientSecret) missing.push("GOOGLE_CLIENT_SECRET");
  if (tokenSecret.length < 16) missing.push("TOKEN_SECRET");
  return { clientId, clientSecret, redirectUri, missing, ready: missing.length === 0 };
}

/** Builds the Google consent URL. The returned cookie holds the state and PKCE verifier. */
export function createAuthRequest() {
  const cfg = googleConfig();
  const state = randomBytes(16).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), cookie: `${state}.${verifier}` };
}

// ------------------------------------------------------------ token store

type TokenSecret = { refreshToken: string; scope: string };
type TokenFile = {
  v: 1;
  account: string | null;
  connectedAt: string;
  /** Whether the connected account is the club account (the address itself is not kept). Missing in older files. */
  club?: boolean;
  iv: string;
  tag: string;
  data: string;
};

function tokenKey() {
  const secret = process.env.TOKEN_SECRET ?? "";
  if (secret.length < 16) throw new Error("TOKEN_SECRET (16+ characters) is missing from .env.local.");
  return createHash("sha256").update(secret).digest();
}

async function saveToken(secret: TokenSecret, account: string | null, club: boolean) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(secret), "utf8"), cipher.final()]);
  const file: TokenFile = {
    v: 1,
    account,
    connectedAt: new Date().toISOString(),
    club,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
  await setSetting(TOKEN_KEY, JSON.stringify(file));
}

/** The stored connection record, still encrypted; null when none is stored or it can't be read. */
async function readTokenFile(): Promise<TokenFile | null> {
  const raw = await getSetting(TOKEN_KEY);
  if (!raw) return null;
  try {
    const file = JSON.parse(raw) as TokenFile;
    return file && file.v === 1 ? file : null;
  } catch {
    return null;
  }
}

async function forgetToken() {
  await (await getDb()).query("DELETE FROM settings WHERE key = $1", [TOKEN_KEY]);
}

async function readToken(): Promise<(TokenSecret & { account: string | null; connectedAt: string }) | null> {
  const file = await readTokenFile();
  if (!file) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(file.iv, "base64"));
    decipher.setAuthTag(Buffer.from(file.tag, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(file.data, "base64")), decipher.final()]);
    return { ...(JSON.parse(plain.toString("utf8")) as TokenSecret), account: file.account, connectedAt: file.connectedAt };
  } catch {
    // Wrong TOKEN_SECRET or a damaged file: treat as not connected.
    return null;
  }
}

let access: { token: string; expiresAt: number } | null = null;

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

/** Exchanges the code from Google's redirect and stores the refresh token, encrypted. */
export async function completeAuth(code: string, verifier: string) {
  const cfg = googleConfig();
  const { ok, json } = await tokenRequest({
    code,
    code_verifier: verifier,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: cfg.redirectUri,
    grant_type: "authorization_code",
  });
  if (!ok) throw new Error(`Google did not accept the sign-in (${String(json.error ?? "unknown error")}).`);
  // New connections ask for full Drive access; an older read-only grant still works for reading.
  if (!accessFromScope(String(json.scope ?? ""))) {
    throw new Error("Drive access was not granted. Tick the Google Drive permission on the consent screen.");
  }
  if (typeof json.refresh_token !== "string") throw new Error("Google did not return a refresh token. Try connecting again.");
  access = { token: String(json.access_token), expiresAt: Date.now() + (Number(json.expires_in) - 60) * 1000 };
  const about = await driveJson<{ user?: { displayName?: string; emailAddress?: string } }>(
    "about?fields=user(displayName,emailAddress)",
  );
  // The address is only compared, never stored.
  const club = about.user?.emailAddress?.toLowerCase() === `${CLUB.clubAccountName}@${CLUB.emailDomain}`;
  await saveToken({ refreshToken: json.refresh_token, scope: String(json.scope) }, about.user?.displayName ?? null, club);
}

/** What the stored Google connection allows: "write" (uploads work), "read", or null when nothing usable is connected. */
export async function driveAccess(): Promise<DriveAccess | null> {
  const stored = await readToken();
  return stored ? accessFromScope(stored.scope) : null;
}

/**
 * A Drive problem whose message was written for people and is safe to show to
 * any member. Other errors may carry raw details and are shown only as a
 * plain "Something went wrong" outside Setup.
 */
export class DriveError extends Error {
  constructor(
    message: string,
    /** Google's HTTP status, when the error came from a Drive answer. */
    readonly googleStatus: number | null = null,
  ) {
    super(message);
  }
}

async function accessToken(): Promise<string> {
  if (access && access.expiresAt > Date.now()) return access.token;
  const stored = await readToken();
  if (!stored) throw new DriveError("No Google account is connected. Connect one on the Setup page.");
  const cfg = googleConfig();
  const { ok, json } = await tokenRequest({
    refresh_token: stored.refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: "refresh_token",
  });
  if (!ok) {
    if (json.error === "invalid_grant") {
      await forgetToken();
      throw new DriveError("Google access was revoked or expired. Connect the account again.");
    }
    throw new DriveError("Could not refresh Google access. Try again, or reconnect Google Drive on the Setup page.");
  }
  access = { token: String(json.access_token), expiresAt: Date.now() + (Number(json.expires_in) - 60) * 1000 };
  return access.token;
}

/** A request to Google with the connected account's token. Retries once with a fresh token on 401. */
async function authorizedFetch(url: string, init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string } = {}, retried = false): Promise<Response> {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { ...init.headers, authorization: `Bearer ${await accessToken()}` },
    body: init.body,
    cache: "no-store",
  });
  if (res.status === 401 && !retried) {
    access = null;
    return authorizedFetch(url, init, true);
  }
  return res;
}

/**
 * The error for a failed Drive response. Common problems become a DriveError
 * written for people; anything else keeps Google's own message (shown on
 * Setup to the President, never to members). Never includes the token.
 */
async function driveError(res: Response): Promise<Error> {
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  const message = json.error?.message ?? res.statusText;
  const status = res.status;
  if (status === 429 || (status === 403 && /rate ?limit/i.test(message))) {
    return new DriveError("Google Drive is busy. Try again in a minute.", 429);
  }
  if (status === 403 && /quota/i.test(message)) {
    return new DriveError("The connected Google account's Drive storage is full.", status);
  }
  if (status === 403 && /insufficient|scope/i.test(message)) {
    return new DriveError(
      "Google Drive is connected read-only. The President needs to reconnect it with upload access on the Setup page.",
      status,
    );
  }
  if (status === 403) return new DriveError("The connected Google account can't reach that file or folder.", status);
  if (status === 404) return new DriveError("Google Drive couldn't find that file or folder.", status);
  if (status >= 500) return new DriveError("Google Drive didn't answer properly. Try again.", status);
  return new Error(`Google Drive: ${message} (${status})`);
}

/** GET a Drive v3 endpoint, e.g. "files?q=…". Retries once with a fresh token on 401. */
export async function driveJson<T>(endpoint: string): Promise<T> {
  const res = await authorizedFetch(`https://www.googleapis.com/drive/v3/${endpoint}`);
  if (!res.ok) throw await driveError(res);
  return (await res.json().catch(() => ({}))) as T;
}

/** Fetches a file's current thumbnail (Drive renders HEIC and video thumbnails as JPEG). */
export async function fetchThumbnail(id: string, size: number): Promise<Response | null> {
  const meta = await driveJson<{ thumbnailLink?: string }>(`files/${id}?fields=thumbnailLink&supportsAllDrives=true`);
  if (!meta.thumbnailLink) return null;
  const url = new URL(meta.thumbnailLink.replace(/=s\d+$/, `=s${size}`));
  if (url.protocol !== "https:" || !url.hostname.endsWith(".googleusercontent.com")) return null;
  let res = await fetch(url, { cache: "no-store" });
  if (!res.ok) res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken()}` }, cache: "no-store" });
  return res.ok ? res : null;
}

export async function disconnect() {
  const stored = await readToken();
  if (stored) {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: stored.refreshToken }),
    }).catch(() => undefined);
  }
  access = null;
  await forgetToken();
  await clearScan();
}

// ------------------------------------------------------------------ scan

type ApiFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  parents?: string[];
  owners?: { emailAddress?: string }[];
  webViewLink?: string;
  hasThumbnail?: boolean;
  shortcutDetails?: { targetId?: string; targetMimeType?: string };
  videoMediaMetadata?: { durationMillis?: string };
  trashed?: boolean;
};

const ITEM_FIELDS =
  "id, name, mimeType, size, modifiedTime, createdTime, parents, owners(emailAddress), " +
  "webViewLink, hasThumbnail, shortcutDetails(targetId, targetMimeType), videoMediaMetadata(durationMillis)";
const FIELDS = `nextPageToken, files(${ITEM_FIELDS})`;

/** A Drive API file as the portal stores it. The owner's address is reduced to club/member here. */
function toItem(f: ApiFile, parent: string): DriveItem {
  const kind = f.mimeType === FOLDER_MIME ? "folder" : f.mimeType === SHORTCUT_MIME ? "shortcut" : "file";
  const type = kind === "shortcut" ? `Shortcut to ${typeName(f.shortcutDetails?.targetMimeType ?? "")}` : typeName(f.mimeType);
  return {
    id: f.id,
    name: f.name,
    parent,
    path: joinPath(parent, f.name),
    kind,
    type,
    category: categoryOf(type),
    owner: ownership(f.owners?.[0]?.emailAddress),
    size: f.size ? Number(f.size) : null,
    modified: f.modifiedTime?.slice(0, 10) ?? null,
    created: f.createdTime?.slice(0, 10) ?? null,
    link: f.webViewLink ?? null,
    thumb: Boolean(f.hasThumbnail),
    durationMs: f.videoMediaMetadata?.durationMillis ? Number(f.videoMediaMetadata.durationMillis) : null,
  };
}

/**
 * Lists everything in the club folder, one depth level at a time: each
 * request asks for the children of up to 40 folders, so ~140 folders take a
 * handful of requests. Read-only; nothing in Drive is changed.
 */
export async function scanDrive(): Promise<{ count: number; rootName: string }> {
  const startedAt = Date.now();
  const rootId = await getFolderId();
  if (!rootId) throw new Error("Set the club folder link on the Setup page first.");
  const root = await driveJson<ApiFile>(`files/${rootId}?fields=id,name,mimeType&supportsAllDrives=true`);
  if (root.mimeType !== FOLDER_MIME) throw new Error("That link is not a folder.");

  const pathOf = new Map<string, string>([[root.id, ""]]);
  const items: DriveItem[] = [];
  const members = new Set<string>();
  let frontier = [root.id];

  while (frontier.length > 0) {
    const next: string[] = [];
    for (let i = 0; i < frontier.length; i += 40) {
      const chunk = frontier.slice(i, i + 40);
      const q = `(${chunk.map((id) => `'${id}' in parents`).join(" or ")}) and trashed = false`;
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({
          q,
          fields: FIELDS,
          pageSize: "1000",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        });
        if (pageToken) params.set("pageToken", pageToken);
        const page = await driveJson<{ files?: ApiFile[]; nextPageToken?: string }>(`files?${params}`);
        for (const f of page.files ?? []) {
          const parentId = f.parents?.find((p) => pathOf.has(p));
          if (parentId === undefined) continue;
          const item = toItem(f, pathOf.get(parentId) ?? "");
          if (item.kind === "folder") {
            pathOf.set(f.id, item.path);
            next.push(f.id);
          }
          const email = f.owners?.[0]?.emailAddress;
          if (item.owner === "member" && email) members.add(email.toLowerCase());
          items.push(item);
        }
        pageToken = page.nextPageToken;
      } while (pageToken);
    }
    frontier = next;
  }

  // The club folder changed while listing: this tree is no longer the club's.
  if ((await getFolderId()) !== rootId) throw new Error("The club folder changed during the sync. Sync again.");
  items.sort((a, b) => a.path.localeCompare(b.path));
  const data: DriveData = {
    source: "live",
    rootName: root.name,
    asOf: new Date().toISOString(),
    items,
    memberAccounts: members.size,
  };
  const packed = (await gzipAsync(Buffer.from(JSON.stringify(data), "utf8"))).toString("base64");
  await (await getDb()).batch([
    {
      text: `INSERT INTO drive_scan (id, version, folder_id, synced_at, data) VALUES (1, 1, $1, $2, $3)
             ON CONFLICT (id) DO UPDATE SET version = drive_scan.version + 1, folder_id = excluded.folder_id,
               synced_at = excluded.synced_at, data = excluded.data`,
      params: [rootId, data.asOf, packed],
    },
    // What the portal added before this listing began is in the listing now, or gone from Drive.
    // Anything added while it ran stays: the listing may have passed its folder already.
    { text: "DELETE FROM drive_added WHERE added_at < $1", params: [startedAt] },
  ]);
  memo = null;
  return { count: items.length, rootName: root.name };
}

const DAILY_SYNC_KEY = "drive_daily_sync";
const DAILY_SYNC_GAP = 6 * 60 * 60 * 1000;

/**
 * True when the daily sync may run now, and notes the try. Only one caller
 * every six hours gets true, failed tries included: Vercel can call twice for
 * the same day, and the address is open to anyone.
 */
export async function claimDailySync(): Promise<boolean> {
  const rows = await (await getDb()).query<{ key: string }>(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, $2)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE settings.value < $3
     RETURNING key`,
    [DAILY_SYNC_KEY, now(), new Date(Date.now() - DAILY_SYNC_GAP).toISOString()],
  );
  return rows.length > 0;
}

/**
 * Adds items (a file just uploaded, a folder just made) to the live list, so
 * pages show them at once without a full sync. Items already there are left
 * alone. Returns false when there is no live scan to add to.
 */
export async function addToScan(items: DriveItem[]): Promise<boolean> {
  const d = await getDb();
  const [scan] = await d.query<{ id: number }>("SELECT id FROM drive_scan WHERE id = 1");
  if (!scan) return false;
  const fresh = items.filter((i) => i.id);
  if (fresh.length === 0) return true;
  const at = Date.now();
  await d.batch(
    fresh.map((item) => ({
      text: "INSERT INTO drive_added (file_id, item, added_at) VALUES ($1, $2, $3) ON CONFLICT (file_id) DO NOTHING",
      params: [item.id, JSON.stringify(item), at],
    })),
  );
  memo = null;
  return true;
}

// ----------------------------------------------------------------- writes
//
// The only Drive writes in the portal: create a folder, and start creating a
// file (the browser then sends the bytes straight to Google). Nothing here
// updates, moves, trashes, deletes or shares anything.

const DRIVE_API = "https://www.googleapis.com/drive/v3";

/** Pages through a files.list query. `q` must only contain IDs that passed isDriveId. */
async function listAll(q: string, fields: string): Promise<ApiFile[]> {
  const out: ApiFile[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q,
      fields: `nextPageToken, files(${fields})`,
      pageSize: "1000",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await driveJson<{ files?: ApiFile[]; nextPageToken?: string }>(`files?${params}`);
    out.push(...(page.files ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return out;
}

/** The folders directly inside a folder, as items under `parentPath`. */
export async function listChildFolders(parentId: string, parentPath: string): Promise<DriveItem[]> {
  if (!isDriveId(parentId)) throw new Error("Bad folder ID.");
  const files = await listAll(`'${parentId}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`, ITEM_FIELDS);
  return files.map((f) => toItem(f, parentPath));
}

/** Names of everything directly inside a folder (to avoid giving two files the same name). */
export async function listChildNames(parentId: string): Promise<string[]> {
  if (!isDriveId(parentId)) throw new Error("Bad folder ID.");
  const files = await listAll(`'${parentId}' in parents and trashed = false`, "name");
  return files.map((f) => f.name);
}

/** One file or folder's details, with its parents and whether it is in the trash; null when Drive has no such item. */
export async function getDriveFile(id: string): Promise<(ApiFile & { trashed: boolean }) | null> {
  if (!isDriveId(id)) return null;
  const params = new URLSearchParams({ fields: `${ITEM_FIELDS}, trashed`, supportsAllDrives: "true" });
  const res = await authorizedFetch(`${DRIVE_API}/files/${id}?${params}`);
  if (res.status === 404) return null;
  if (!res.ok) throw await driveError(res);
  const f = (await res.json()) as ApiFile;
  return { ...f, trashed: Boolean(f.trashed) };
}

/** A Drive file as an item under the folder at `parentPath`. */
export function driveItem(f: ApiFile, parentPath: string): DriveItem {
  return toItem(f, parentPath);
}

export type DriveFile = ApiFile;

/** Creates a folder inside `parent` and returns it as an item. */
export async function createFolder(name: string, parent: { id: string; path: string }): Promise<DriveItem> {
  if (!isDriveId(parent.id)) throw new Error("Bad folder ID.");
  const params = new URLSearchParams({ fields: ITEM_FIELDS, supportsAllDrives: "true" });
  const res = await authorizedFetch(`${DRIVE_API}/files?${params}`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent.id] }),
  });
  if (!res.ok) throw await driveError(res);
  return toItem((await res.json()) as ApiFile, parent.path);
}

/**
 * Starts a resumable upload that will create one new file, and returns the
 * session URL the browser sends the bytes to. Google only lets a browser use
 * that URL from `origin`. No file exists until the bytes arrive.
 */
export async function startResumableUpload(file: {
  name: string;
  parentId: string;
  mimeType: string;
  size: number;
  description: string;
  origin: string;
}): Promise<string> {
  if (!isDriveId(file.parentId)) throw new Error("Bad folder ID.");
  const params = new URLSearchParams({ uploadType: "resumable", supportsAllDrives: "true", fields: "id, name" });
  const res = await authorizedFetch(`https://www.googleapis.com/upload/drive/v3/files?${params}`, {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": file.mimeType,
      "x-upload-content-length": String(file.size),
      origin: file.origin,
    },
    body: JSON.stringify({ name: file.name, parents: [file.parentId], description: file.description }),
  });
  if (!res.ok) throw await driveError(res);
  const location = res.headers.get("location") ?? "";
  if (!location.startsWith("https://www.googleapis.com/upload/drive/")) {
    throw new DriveError("Google Drive did not return an upload address. Try again.");
  }
  return location;
}

// ----------------------------------------------------------------- status

export type ConnectionStatus = {
  configured: boolean;
  missing: string[];
  folderId: string | null;
  connected: boolean;
  account: string | null;
  connectedAt: string | null;
  /** "write" when uploads work, "read" for an older read-only connection, null when not connected. */
  access: DriveAccess | null;
  /** Whether the connected account is the club account; null when not known (connections made before this was recorded). */
  clubAccount: boolean | null;
  source: DriveData["source"];
  asOf: string | null;
  itemCount: number;
  rootName: string;
  /** When this status was read, for "synced 3 min ago" labels. */
  checkedAt: number;
};

export async function getStatus(): Promise<ConnectionStatus> {
  const cfg = googleConfig();
  const [folderId, data, tokenFile, access] = await Promise.all([
    getFolderId(),
    loadDriveData(),
    readTokenFile(),
    driveAccess(),
  ]);
  return {
    configured: cfg.ready,
    missing: cfg.missing,
    folderId,
    connected: Boolean(tokenFile),
    account: tokenFile?.account ?? null,
    connectedAt: tokenFile?.connectedAt ?? null,
    access: tokenFile ? access : null,
    clubAccount: typeof tokenFile?.club === "boolean" ? tokenFile.club : null,
    source: data.source,
    asOf: data.asOf,
    itemCount: data.items.length,
    rootName: data.rootName,
    checkedAt: Date.now(),
  };
}
