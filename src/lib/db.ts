/**
 * The portal's own data (people, sessions, settings, uploads) in one SQLite
 * file: data/portal.db, using Node's built-in node:sqlite. The data folder is
 * git-ignored, so e-mail addresses and password hashes never reach the code
 * repository. When the portal moves to a server this layer moves to
 * PostgreSQL; nothing outside src/lib talks to SQL directly.
 *
 * Server only.
 */
import { io } from "next/cache";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { CLUB } from "@/config/club";
import { hashPassword, STARTING_PASSWORD } from "@/lib/password";
import { isRole, type Role } from "@/lib/roles";

const DIR = path.join(process.cwd(), "data");
const FILE = path.join(process.cwd(), "data", "portal.db");
/** One "email,role" per line (role optional, defaults to ob). Read once, when there are no people yet. */
const PEOPLE_CSV = path.join(process.cwd(), "data", "people.csv");

/** Each entry runs once, in order; PRAGMA user_version remembers how many have run. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT,
    role TEXT NOT NULL DEFAULT 'ob',
    position TEXT,
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    google_sub TEXT UNIQUE,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_sign_in_at TEXT
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE sign_in_limits (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    failures INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT
  );

  CREATE TABLE activity (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT
  );
  CREATE INDEX activity_at ON activity(at);

  CREATE TABLE event_settings (
    slug TEXT PRIMARY KEY,
    no_bills INTEGER NOT NULL DEFAULT 0,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE uploads (
    id TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    event_slug TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    size INTEGER NOT NULL,
    mime_type TEXT,
    drive_file_id TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX uploads_event ON uploads(event_slug, doc_type);
  `,
];

declare global {
  var __racDb: DatabaseSync | undefined;
  var __racSeeded: Promise<void> | undefined;
}

function open(): DatabaseSync {
  mkdirSync(DIR, { recursive: true });
  const d = new DatabaseSync(FILE);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const version = Number((d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  for (let i = version; i < MIGRATIONS.length; i++) {
    d.exec("BEGIN");
    try {
      d.exec(MIGRATIONS[i]);
      d.exec(`PRAGMA user_version = ${i + 1}`);
      d.exec("COMMIT");
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
  }
  return d;
}

/** The open database, ready to use. The first call creates it and the starting accounts. */
export async function getDb(): Promise<DatabaseSync> {
  // node:sqlite is synchronous, so tell Next that what follows is I/O: it waits for
  // the request instead of running during prerendering. Resolves at once in a request.
  await io();
  // Kept on globalThis so hot reloads in development reuse one connection.
  globalThis.__racDb ??= open();
  globalThis.__racSeeded ??= seed(globalThis.__racDb).catch((e) => {
    globalThis.__racSeeded = undefined;
    throw e;
  });
  await globalThis.__racSeeded;
  return globalThis.__racDb;
}

export const now = () => new Date().toISOString();

/** Reads data/people.csv into rows, skipping blanks, comments and anything that isn't a licet.ac.in address. */
export function parsePeople(text: string, domain: string): { email: string; role: Role }[] {
  const out = new Map<string, Role>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [emailPart, rolePart] = line.split(",").map((s) => s.trim());
    const email = emailPart.toLowerCase();
    if (!email.endsWith(`@${domain}`) || !/^[^@\s]+@[^@\s]+$/.test(email)) continue;
    out.set(email, isRole(rolePart) ? rolePart : "ob");
  }
  return [...out].map(([email, role]) => ({ email, role }));
}

async function seed(d: DatabaseSync) {
  const { count } = d.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  if (count > 0 || !existsSync(PEOPLE_CSV)) return;
  const people = parsePeople(readFileSync(/*turbopackIgnore: true*/ PEOPLE_CSV, "utf8"), CLUB.emailDomain);
  const rows = await Promise.all(people.map(async (p) => ({ ...p, hash: await hashPassword(STARTING_PASSWORD) })));
  const insert = d.prepare(
    "INSERT OR IGNORE INTO users (email, role, password_hash, must_change_password, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
  );
  const at = now();
  d.exec("BEGIN");
  try {
    for (const r of rows) insert.run(r.email, r.role, r.hash, at, at);
    d.prepare("INSERT INTO activity (at, user_id, action, detail) VALUES (?, NULL, 'people.import', ?)").run(
      at,
      `${rows.length} accounts from people.csv`,
    );
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
