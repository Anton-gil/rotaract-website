/**
 * People (accounts), sign-in limits and the activity log. Every function here
 * trusts its caller to have checked permissions; the server actions do that.
 *
 * Accounts start without a password. The first sign-in is always with Google,
 * which proves the person owns the address, and they choose a password
 * straight after (/welcome) for signing in with their e-mail later.
 *
 * Server only.
 */
import { CLUB } from "@/config/club";
import { isPinnedAdmin } from "@/lib/admins";
import { getDb, now, placeholders } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { isRole, MANAGER_ROLES, type Role } from "@/lib/roles";

export type Person = {
  id: number;
  email: string;
  name: string | null;
  role: Role;
  position: string | null;
  /** No password yet, or it was cleared: they choose one before anything else. */
  needsPassword: boolean;
  googleLinked: boolean;
  active: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  /** Named in ADMIN_EMAILS: always System admin, and the People page can't change that. */
  pinned: boolean;
};

export type PersonRow = {
  id: number;
  email: string;
  name: string | null;
  role: string;
  position: string | null;
  password_hash: string | null;
  google_sub: string | null;
  active: boolean;
  created_at: string;
  last_sign_in_at: string | null;
};

/** Everything toPerson needs, for a query that calls the users table `u`. */
export const PERSON_COLUMNS =
  "u.id, u.email, u.name, u.role, u.position, u.password_hash, u.google_sub, u.active, u.created_at, u.last_sign_in_at";

export function toPerson(r: PersonRow): Person {
  const pinned = isPinnedAdmin(r.email);
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    role: pinned ? "admin" : isRole(r.role) ? r.role : "ob",
    position: r.position,
    needsPassword: r.password_hash === null,
    googleLinked: r.google_sub !== null,
    active: pinned || r.active,
    createdAt: r.created_at,
    lastSignInAt: r.last_sign_in_at,
    pinned,
  };
}

/** Lower-cases and trims; returns null unless it is a single address at the club's domain. */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(email)) return null;
  return email.endsWith(`@${CLUB.emailDomain}`) ? email : null;
}

/** "Jenni Laire" from the name, or a readable guess from the e-mail ("jennilairene.29it" → "jennilairene"). */
export function displayName(p: Pick<Person, "name" | "email">): string {
  return p.name?.trim() || p.email.split("@")[0].split(".")[0];
}

// ---------------------------------------------------------------- reading

/** The account and its password hash, for checking a sign-in. Includes removed accounts. */
export async function findForSignIn(
  email: string,
): Promise<(Person & { passwordHash: string | null; googleSub: string | null }) | null> {
  const [r] = await (await getDb()).query<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM users u WHERE u.email = $1`, [email]);
  return r ? { ...toPerson(r), passwordHash: r.password_hash, googleSub: r.google_sub } : null;
}

export async function getPerson(id: number): Promise<Person | null> {
  const [r] = await (await getDb()).query<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM users u WHERE u.id = $1`, [id]);
  return r ? toPerson(r) : null;
}

export async function getPasswordHash(id: number): Promise<string | null> {
  const [r] = await (await getDb()).query<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = $1", [id]);
  return r?.password_hash ?? null;
}

export async function listPeople(): Promise<Person[]> {
  const rows = await (await getDb()).query<PersonRow>(
    `SELECT ${PERSON_COLUMNS} FROM users u ORDER BY u.active DESC, lower(COALESCE(u.name, u.email))`,
  );
  return rows.map(toPerson);
}

// ---------------------------------------------------------------- changing

export class PeopleError extends Error {}

const PINNED = "This admin is set in the hosting settings (ADMIN_EMAILS). Change it there, not here.";
const NEED_MANAGER = "Someone else must be President or System admin first.";

/** Changes that could leave no manager take this lock first, so two can't pass the check at once. */
const MANAGERS_LOCK = 7_311_002;

/**
 * SQL that is true when the change to user $1 still leaves someone able to
 * manage people: they stay (or aren't) a manager, or another active manager
 * exists. The manager roles are parameters from `from` on.
 */
function keepsAManager(from: number, staysManager: string): string {
  const roles = placeholders(MANAGER_ROLES.length, from);
  return `(${staysManager} OR role NOT IN ${roles}
    OR EXISTS (SELECT 1 FROM users o WHERE o.active AND o.id <> $1 AND o.role IN ${roles}))`;
}

export async function addPerson(input: { email: string; role: Role; position?: string | null }, actorId: number) {
  const role = isPinnedAdmin(input.email) ? "admin" : input.role;
  const rows = await (await getDb()).query<{ id: number }>(
    `INSERT INTO users (email, role, position, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)
     ON CONFLICT (email) DO NOTHING RETURNING id`,
    [input.email, role, input.position || null, now()],
  );
  if (rows.length === 0) throw new PeopleError("That address already has an account.");
  await logActivity(actorId, "people.add", `${input.email} as ${role}`);
}

export async function updatePerson(id: number, change: { role: Role; position: string | null }, actorId: number) {
  const before = await getPerson(id);
  if (!before) throw new PeopleError("That person no longer exists.");
  if (id === actorId && change.role !== before.role) throw new PeopleError("You can't change your own role. Ask another admin.");
  if (before.pinned && change.role !== before.role) throw new PeopleError(PINNED);

  const roles = MANAGER_ROLES.length;
  const [, updated] = await (await getDb()).batch([
    { text: "SELECT pg_advisory_xact_lock($1)", params: [MANAGERS_LOCK] },
    {
      text: `UPDATE users SET role = $2, position = $3, updated_at = $4
             WHERE id = $1 AND ${keepsAManager(5, `$2 IN ${placeholders(roles, 5)}`)} RETURNING id`,
      params: [id, change.role, change.position, now(), ...MANAGER_ROLES],
    },
  ]);
  if (updated.length === 0) throw new PeopleError(NEED_MANAGER);
  if (before.role !== change.role) await logActivity(actorId, "people.role", `${before.email}: ${before.role} → ${change.role}`);
  if ((before.position ?? null) !== change.position) await logActivity(actorId, "people.position", `${before.email}: ${change.position ?? "none"}`);
}

/**
 * Clears the password and signs them out everywhere. Their next sign-in has
 * to be with Google, and they choose a new password straight after.
 */
export async function resetPassword(id: number, actorId: number) {
  const p = await getPerson(id);
  if (!p) throw new PeopleError("That person no longer exists.");
  if (p.pinned) throw new PeopleError(PINNED);
  await (await getDb()).batch([
    { text: "UPDATE users SET password_hash = NULL, updated_at = $2 WHERE id = $1", params: [id, now()] },
    { text: "DELETE FROM sessions WHERE user_id = $1", params: [id] },
  ]);
  await logActivity(actorId, "people.reset", p.email);
}

/** Removing keeps the account (and its history) but blocks sign-in and ends its sessions. */
export async function setActive(id: number, active: boolean, actorId: number) {
  const p = await getPerson(id);
  if (!p) throw new PeopleError("That person no longer exists.");
  if (!active && id === actorId) throw new PeopleError("You can't remove yourself.");
  if (!active && p.pinned) throw new PeopleError(PINNED);

  const [, updated] = await (await getDb()).batch([
    { text: "SELECT pg_advisory_xact_lock($1)", params: [MANAGERS_LOCK] },
    {
      text: `UPDATE users SET active = $2, updated_at = $3 WHERE id = $1 AND ${keepsAManager(4, "$2::boolean")} RETURNING id`,
      params: [id, active, now(), ...MANAGER_ROLES],
    },
    // Runs after the update in the same transaction, so it only signs out someone who really was removed.
    { text: "DELETE FROM sessions WHERE user_id = $1 AND EXISTS (SELECT 1 FROM users WHERE id = $1 AND NOT active)", params: [id] },
  ]);
  if (updated.length === 0) throw new PeopleError(NEED_MANAGER);
  await logActivity(actorId, active ? "people.restore" : "people.remove", p.email);
}

/** Sets the password the person chose; on /welcome it also saves their name. */
export async function setOwnPassword(id: number, password: string, name: string | null) {
  const hash = await hashPassword(password);
  await (await getDb()).query("UPDATE users SET password_hash = $2, name = COALESCE($3, name), updated_at = $4 WHERE id = $1", [
    id,
    hash,
    name,
    now(),
  ]);
  await logActivity(id, "password.change", null);
}

/**
 * "Forgot your password?": Google has just confirmed it is them, so the old
 * password is cleared and every other session ends. /welcome asks for a new one.
 */
export async function clearOwnPassword(id: number) {
  await (await getDb()).batch([
    { text: "UPDATE users SET password_hash = NULL, updated_at = $2 WHERE id = $1", params: [id, now()] },
    { text: "DELETE FROM sessions WHERE user_id = $1", params: [id] },
  ]);
  await logActivity(id, "password.reset-google", null);
}

export async function setOwnName(id: number, name: string) {
  await (await getDb()).query("UPDATE users SET name = $2, updated_at = $3 WHERE id = $1", [id, name, now()]);
}

/** Links a Google account the first time someone signs in with it; fills in the name if we had none. */
export async function linkGoogle(id: number, sub: string, name: string | null) {
  await (await getDb()).query(
    "UPDATE users SET google_sub = $2, name = COALESCE(name, $3), updated_at = $4 WHERE id = $1 AND google_sub IS NULL",
    [id, sub, name, now()],
  );
}

export async function recordSignIn(id: number, method: "password" | "google") {
  await (await getDb()).query("UPDATE users SET last_sign_in_at = $2 WHERE id = $1", [id, now()]);
  await logActivity(id, "sign-in", method);
}

// ------------------------------------------------------------ sign-in limits

export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;

const minutesUntil = (iso: string | null | undefined) => {
  const ms = iso ? Date.parse(iso) - Date.now() : 0;
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
};

/** Minutes left on a lock for this address, or 0. */
export async function lockedFor(email: string): Promise<number> {
  const [r] = await (await getDb()).query<{ locked_until: string | null }>("SELECT locked_until FROM sign_in_limits WHERE email = $1", [
    email,
  ]);
  return minutesUntil(r?.locked_until);
}

/**
 * Call before checking a password (sign-in, and the Account page's current
 * password): counts this try first, so it counts even while scrypt runs.
 * Returns the minutes left when the address is already locked (and counts
 * nothing then). The fifth try in a row locks the address for 15 minutes; a
 * right password then calls clearFailures.
 *
 * One transaction, holding a lock on this address, so tries arriving at the
 * same moment are counted one by one and a burst can't get past the limit.
 */
export async function takeAttempt(email: string): Promise<number> {
  const at = new Date();
  const lockUntil = new Date(at.getTime() + LOCK_MINUTES * 60000).toISOString();
  // The count this try makes: a lock that has run out starts a fresh count.
  const next = "(CASE WHEN s.locked_until IS NULL THEN s.failures ELSE 0 END) + 1";
  const [, before] = await (await getDb()).batch([
    { text: "SELECT pg_advisory_xact_lock(hashtext($1))", params: [email] },
    { text: "SELECT locked_until FROM sign_in_limits WHERE email = $1", params: [email] },
    {
      text: `INSERT INTO sign_in_limits AS s (email, failures, locked_until) VALUES ($1, 1, NULL)
             ON CONFLICT (email) DO UPDATE SET
               failures = CASE WHEN s.locked_until > $2 THEN s.failures WHEN ${next} >= $4 THEN 0 ELSE ${next} END,
               locked_until = CASE WHEN s.locked_until > $2 THEN s.locked_until WHEN ${next} >= $4 THEN $3 ELSE NULL END`,
      params: [email, at.toISOString(), lockUntil, MAX_FAILURES],
    },
  ]);
  return minutesUntil((before as { locked_until: string | null }[])[0]?.locked_until);
}

export async function clearFailures(email: string) {
  await (await getDb()).query("DELETE FROM sign_in_limits WHERE email = $1", [email]);
}

/** Addresses locked right now after too many wrong passwords, newest lock first. */
export async function listLocked(): Promise<{ email: string; lockedUntil: string; name: string | null }[]> {
  const rows = await (await getDb()).query<{ email: string; locked_until: string; name: string | null }>(
    `SELECT s.email, s.locked_until, u.name FROM sign_in_limits s LEFT JOIN users u ON u.email = s.email
     WHERE s.locked_until > $1 ORDER BY s.locked_until DESC`,
    [now()],
  );
  return rows.map((r) => ({ email: r.email, lockedUntil: r.locked_until, name: r.name }));
}

// -------------------------------------------------------------- activity

export type Activity = { id: number; at: string; who: string | null; action: string; detail: string | null };

export async function logActivity(userId: number | null, action: string, detail: string | null) {
  await (await getDb()).query("INSERT INTO activity (at, user_id, action, detail) VALUES ($1, $2, $3, $4)", [now(), userId, action, detail]);
}

export async function recentActivity(limit = 25): Promise<Activity[]> {
  const rows = await (await getDb()).query<{
    id: number;
    at: string;
    action: string;
    detail: string | null;
    name: string | null;
    email: string | null;
  }>(
    `SELECT a.id, a.at, a.action, a.detail, u.name, u.email
     FROM activity a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    at: r.at,
    action: r.action,
    detail: r.detail,
    who: r.email ? displayName({ name: r.name, email: r.email }) : null,
  }));
}
