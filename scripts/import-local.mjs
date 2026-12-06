/**
 * npm run db:import            (add  -- --with-drive  to copy the Drive connection too)
 *
 * Loads the club's people and settings from the git-ignored data folder into
 * the portal's database:
 *  - the database on this computer (data/pglite) when DATABASE_URL isn't set;
 *  - the online one (Neon) when it is. In PowerShell:
 *      $env:DATABASE_URL="postgresql://…"; npm run db:import; Remove-Item Env:DATABASE_URL
 *
 * It reads:
 *  - data/portal.db       the portal's old SQLite database, if there is one: names, roles,
 *                         positions, removed accounts, Google links, own passwords and the
 *                         "no bills" choices;
 *  - data/people.csv      one "email,role" per line, for anyone not already added;
 *  - data/settings.json   the club folder ID.
 * With --with-drive it also copies the Drive connection and the last sync. That is only
 * useful where TOKEN_SECRET is the same, because the connection is encrypted with it.
 *
 * It never overwrites: accounts and settings already in the database stay as they are,
 * so running it twice is safe. Stop `npm run dev` first when importing into data/pglite:
 * only one program can open it at a time. It prints counts, never e-mail addresses.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { CLUB } from "../src/config/club.ts";
import { isRole } from "../src/lib/roles.ts";
import { connect, migrate } from "../src/lib/sql.ts";

const withDrive = process.argv.includes("--with-drive");
const DATA = path.join(process.cwd(), "data");
const file = (...parts) => path.join(DATA, ...parts);
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};
const isClubEmail = (e) => typeof e === "string" && /^[^@\s]+@[^@\s]+$/.test(e) && e.endsWith(`@${CLUB.emailDomain}`);

let db;
try {
  db = await connect();
} catch (e) {
  console.error(`Couldn't open the database: ${e.message}`);
  if (!process.env.DATABASE_URL) console.error("If the portal is running (npm run dev), stop it first, then try again.");
  process.exit(1);
}
console.log(db.kind === "neon" ? "Importing into the online database (Neon)." : "Importing into the database on this computer (data/pglite).");
await migrate(db);

const now = new Date().toISOString();
const sources = [];
let added = 0;

// ------------------------------------------------ the old SQLite database
if (existsSync(file("portal.db"))) {
  const { DatabaseSync } = await import("node:sqlite");
  const old = new DatabaseSync(file("portal.db"), { readOnly: true });
  const users = old.prepare("SELECT * FROM users ORDER BY id").all();
  let fromOld = 0;
  for (const u of users) {
    const email = String(u.email).toLowerCase();
    if (!isClubEmail(email)) continue;
    const rows = await db.query(
      `INSERT INTO users (email, name, role, position, password_hash, google_sub, active, created_at, updated_at, last_sign_in_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING RETURNING id`,
      [
        email,
        u.name,
        isRole(u.role) ? u.role : "ob",
        u.position,
        // Only passwords people chose themselves; accounts still on the old starting password get none.
        u.must_change_password === 1 ? null : u.password_hash,
        u.google_sub,
        u.active === 1,
        u.created_at,
        u.updated_at,
        u.last_sign_in_at,
      ],
    );
    fromOld += rows.length;
  }
  const marks = old
    .prepare("SELECT s.slug, s.no_bills, s.updated_at, u.email FROM event_settings s LEFT JOIN users u ON u.id = s.updated_by")
    .all();
  for (const s of marks) {
    await db.query(
      `INSERT INTO event_settings (slug, no_bills, updated_by, updated_at)
       VALUES ($1, $2, (SELECT id FROM users WHERE email = $3), $4) ON CONFLICT (slug) DO NOTHING`,
      [s.slug, s.no_bills === 1, s.email ? String(s.email).toLowerCase() : null, s.updated_at],
    );
  }
  old.close();
  added += fromOld;
  sources.push("the old portal database");
  console.log(`  Old portal database: ${fromOld} of ${users.length} accounts added, ${marks.length} event choices checked.`);
}

// ------------------------------------------------ people.csv
if (existsSync(file("people.csv"))) {
  let fromCsv = 0;
  let lines = 0;
  for (const raw of readFileSync(file("people.csv"), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [emailPart, rolePart] = line.split(",").map((s) => s.trim());
    const email = emailPart.toLowerCase();
    if (!isClubEmail(email)) continue;
    lines++;
    const rows = await db.query(
      `INSERT INTO users (email, role, created_at, updated_at) VALUES ($1, $2, $3, $3) ON CONFLICT DO NOTHING RETURNING id`,
      [email, isRole(rolePart) ? rolePart : "ob", now],
    );
    fromCsv += rows.length;
  }
  added += fromCsv;
  sources.push("people.csv");
  console.log(`  people.csv: ${fromCsv} of ${lines} addresses were new.`);
}

// ------------------------------------------------ the club folder
const folderId = readJson(file("settings.json"))?.folderId;
if (typeof folderId === "string" && /^[\w-]{10,100}$/.test(folderId)) {
  const rows = await db.query(
    "INSERT INTO settings (key, value, updated_at) VALUES ('drive_folder', $1, $2) ON CONFLICT DO NOTHING RETURNING key",
    [folderId, now],
  );
  console.log(rows.length > 0 ? "  Club folder: saved." : "  Club folder: already set, left as it is.");
}

// ------------------------------------------------ the Drive connection (optional)
if (withDrive) {
  const token = readJson(file("google-token.json"));
  if (token && token.v === 1) {
    const rows = await db.query(
      "INSERT INTO settings (key, value, updated_at) VALUES ('drive_token', $1, $2) ON CONFLICT DO NOTHING RETURNING key",
      [JSON.stringify(token), now],
    );
    console.log(rows.length > 0 ? "  Drive connection: copied." : "  Drive connection: one is already saved, left as it is.");
  } else {
    console.log("  Drive connection: none to copy.");
  }
  const scan = readJson(file("cache", "drive-scan.json"));
  if (scan && scan.source === "live" && Array.isArray(scan.items) && typeof folderId === "string") {
    const packed = (await promisify(gzip)(Buffer.from(JSON.stringify(scan), "utf8"))).toString("base64");
    const rows = await db.query(
      `INSERT INTO drive_scan (id, version, folder_id, synced_at, data) VALUES (1, 1, $1, $2, $3)
       ON CONFLICT DO NOTHING RETURNING id`,
      [folderId, scan.asOf ?? now, packed],
    );
    console.log(rows.length > 0 ? `  Drive list: copied (${scan.items.length} items).` : "  Drive list: one is already saved, left as it is.");
  }
}

if (added > 0) {
  await db.query("INSERT INTO activity (at, user_id, action, detail) VALUES ($1, NULL, 'people.import', $2)", [
    now,
    `${added} accounts from ${sources.join(" and ")}`,
  ]);
}
const [{ n }] = await db.query("SELECT count(*)::int AS n FROM users");
const [{ waiting }] = await db.query("SELECT count(*)::int AS waiting FROM users WHERE password_hash IS NULL AND active");
console.log(`Done. ${n} accounts in the database; ${waiting} will sign in with Google first and then choose a password.`);
await db.close();
