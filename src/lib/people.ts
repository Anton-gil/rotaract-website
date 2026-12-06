/**
 * People (accounts), sign-in limits and the activity log. Every function here
 * trusts its caller to have checked permissions; the server actions do that.
 *
 * Server only.
 */
import type { DatabaseSync } from "node:sqlite";
import { CLUB } from "@/config/club";
import { getDb, now } from "@/lib/db";
import { hashPassword, STARTING_PASSWORD } from "@/lib/password";
import { isRole, MANAGER_ROLES, type Role } from "@/lib/roles";

export type Person = {
  id: number;
  email: string;
  name: string | null;
  role: Role;
  position: string | null;
  mustChangePassword: boolean;
  googleLinked: boolean;
  active: boolean;
  createdAt: string;
  lastSignInAt: string | null;
};

type Row = {
  id: number;
  email: string;
  name: string | null;
  role: string;
  position: string | null;
  password_hash: string;
  must_change_password: number;
  google_sub: string | null;
  active: number;
  created_at: string;
  last_sign_in_at: string | null;
};

const COLUMNS =
  "id, email, name, role, position, password_hash, must_change_password, google_sub, active, created_at, last_sign_in_at";

function toPerson(r: Row): Person {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    role: isRole(r.role) ? r.role : "ob",
    position: r.position,
    mustChangePassword: r.must_change_password === 1,
    googleLinked: r.google_sub !== null,
    active: r.active === 1,
    createdAt: r.created_at,
    lastSignInAt: r.last_sign_in_at,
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
export async function findForSignIn(email: string): Promise<(Person & { passwordHash: string; googleSub: string | null }) | null> {
  const d = await getDb();
  const r = d.prepare(`SELECT ${COLUMNS} FROM users WHERE email = ?`).get(email) as Row | undefined;
  return r ? { ...toPerson(r), passwordHash: r.password_hash, googleSub: r.google_sub } : null;
}

export async function getPerson(id: number): Promise<Person | null> {
  const d = await getDb();
  const r = d.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(id) as Row | undefined;
  return r ? toPerson(r) : null;
}

export async function getPasswordHash(id: number): Promise<string | null> {
  const d = await getDb();
  const r = d.prepare("SELECT password_hash FROM users WHERE id = ?").get(id) as { password_hash: string } | undefined;
  return r?.password_hash ?? null;
}

export async function listPeople(): Promise<Person[]> {
  const d = await getDb();
  const rows = d.prepare(`SELECT ${COLUMNS} FROM users ORDER BY active DESC, COALESCE(name, email) COLLATE NOCASE`).all() as Row[];
  return rows.map(toPerson);
}

/**
 * How many active people could manage people if `exceptId` lost that right.
 * Synchronous on purpose: callers run it and their UPDATE with no await in
 * between, so two managers demoting each other at once can't both pass.
 */
function otherManagers(d: DatabaseSync, exceptId: number): number {
  const marks = MANAGER_ROLES.map(() => "?").join(", ");
  const r = d
    .prepare(`SELECT COUNT(*) AS n FROM users WHERE active = 1 AND id != ? AND role IN (${marks})`)
    .get(exceptId, ...MANAGER_ROLES) as { n: number };
  return r.n;
}

// ---------------------------------------------------------------- changing

export class PeopleError extends Error {}

export async function addPerson(input: { email: string; role: Role; position?: string | null }, actorId: number) {
  const d = await getDb();
  const exists = d.prepare("SELECT id FROM users WHERE email = ?").get(input.email);
  if (exists) throw new PeopleError("That address already has an account.");
  const hash = await hashPassword(STARTING_PASSWORD);
  const at = now();
  d.prepare(
    "INSERT INTO users (email, role, position, password_hash, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)",
  ).run(input.email, input.role, input.position || null, hash, at, at);
  await logActivity(actorId, "people.add", `${input.email} as ${input.role}`);
}

export async function updatePerson(id: number, change: { role: Role; position: string | null }, actorId: number) {
  const d = await getDb();
  const before = await getPerson(id);
  if (!before) throw new PeopleError("That person no longer exists.");
  if (id === actorId && change.role !== before.role) throw new PeopleError("You can't change your own role. Ask another admin.");
  if (MANAGER_ROLES.includes(before.role) && !MANAGER_ROLES.includes(change.role) && otherManagers(d, id) === 0) {
    throw new PeopleError("Someone else must be President or System admin first.");
  }
  d.prepare("UPDATE users SET role = ?, position = ?, updated_at = ? WHERE id = ?").run(change.role, change.position, now(), id);
  if (before.role !== change.role) await logActivity(actorId, "people.role", `${before.email}: ${before.role} → ${change.role}`);
  if ((before.position ?? null) !== change.position) await logActivity(actorId, "people.position", `${before.email}: ${change.position ?? "none"}`);
}

/** Back to the starting password; they must choose a new one at the next sign-in. Signs them out everywhere. */
export async function resetPassword(id: number, actorId: number) {
  const d = await getDb();
  const p = await getPerson(id);
  if (!p) throw new PeopleError("That person no longer exists.");
  const hash = await hashPassword(STARTING_PASSWORD);
  d.prepare("UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?").run(hash, now(), id);
  d.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  await logActivity(actorId, "people.reset", p.email);
}

/** Removing keeps the account (and its history) but blocks sign-in and ends its sessions. */
export async function setActive(id: number, active: boolean, actorId: number) {
  const d = await getDb();
  const p = await getPerson(id);
  if (!p) throw new PeopleError("That person no longer exists.");
  if (!active && id === actorId) throw new PeopleError("You can't remove yourself.");
  if (!active && MANAGER_ROLES.includes(p.role) && otherManagers(d, id) === 0) {
    throw new PeopleError("Someone else must be President or System admin first.");
  }
  d.prepare("UPDATE users SET active = ?, updated_at = ? WHERE id = ?").run(active ? 1 : 0, now(), id);
  if (!active) d.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  await logActivity(actorId, active ? "people.restore" : "people.remove", p.email);
}

/** Sets a new password chosen by the person; clears the must-change flag. */
export async function setOwnPassword(id: number, password: string, name: string | null) {
  const d = await getDb();
  const hash = await hashPassword(password);
  if (name !== null) {
    d.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, name = ?, updated_at = ? WHERE id = ?").run(hash, name, now(), id);
  } else {
    d.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?").run(hash, now(), id);
  }
  await logActivity(id, "password.change", null);
}

export async function setOwnName(id: number, name: string) {
  const d = await getDb();
  d.prepare("UPDATE users SET name = ?, updated_at = ? WHERE id = ?").run(name, now(), id);
}

/** Links a Google account the first time someone signs in with it; fills in the name if we had none. */
export async function linkGoogle(id: number, sub: string, name: string | null) {
  const d = await getDb();
  d.prepare("UPDATE users SET google_sub = ?, name = COALESCE(name, ?), updated_at = ? WHERE id = ? AND google_sub IS NULL").run(
    sub,
    name,
    now(),
    id,
  );
}

export async function recordSignIn(id: number, method: "password" | "google") {
  const d = await getDb();
  d.prepare("UPDATE users SET last_sign_in_at = ? WHERE id = ?").run(now(), id);
  await logActivity(id, "sign-in", method);
}

// ------------------------------------------------------------ sign-in limits

export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;

/** Minutes left on a lock for this address, or 0. */
export async function lockedFor(email: string): Promise<number> {
  const d = await getDb();
  const r = d.prepare("SELECT locked_until FROM sign_in_limits WHERE email = ?").get(email) as { locked_until: string | null } | undefined;
  if (!r?.locked_until) return 0;
  const ms = Date.parse(r.locked_until) - Date.now();
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
}

/**
 * Counts one try against this address, or returns the minutes left if it is
 * locked (and counts nothing). The fifth try in a row locks the address for
 * 15 minutes. Synchronous, so tries running at the same moment are counted
 * one by one and a burst can't get past the limit.
 */
function countTry(d: DatabaseSync, email: string): number {
  const r = d.prepare("SELECT failures, locked_until FROM sign_in_limits WHERE email = ?").get(email) as
    | { failures: number; locked_until: string | null }
    | undefined;
  const lockedMs = r?.locked_until ? Date.parse(r.locked_until) - Date.now() : 0;
  if (lockedMs > 0) return Math.ceil(lockedMs / 60000);
  // A lock that has run out starts a fresh count.
  const failures = (r?.locked_until ? 0 : (r?.failures ?? 0)) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null;
  d.prepare(
    "INSERT INTO sign_in_limits (email, failures, locked_until) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until",
  ).run(email, lockedUntil ? 0 : failures, lockedUntil);
  return 0;
}

/**
 * Call before checking a password (sign-in, and the Account page's current
 * password): counts this try first, so it counts even while scrypt runs.
 * Returns the minutes left when the address is already locked. A right
 * password then calls clearFailures.
 */
export async function takeAttempt(email: string): Promise<number> {
  return countTry(await getDb(), email);
}

export async function clearFailures(email: string) {
  const d = await getDb();
  d.prepare("DELETE FROM sign_in_limits WHERE email = ?").run(email);
}

// -------------------------------------------------------------- activity

export type Activity = { id: number; at: string; who: string | null; action: string; detail: string | null };

export async function logActivity(userId: number | null, action: string, detail: string | null) {
  const d = await getDb();
  d.prepare("INSERT INTO activity (at, user_id, action, detail) VALUES (?, ?, ?, ?)").run(now(), userId, action, detail);
}

export async function recentActivity(limit = 25): Promise<Activity[]> {
  const d = await getDb();
  const rows = d
    .prepare(
      `SELECT a.id, a.at, a.action, a.detail, u.name, u.email
       FROM activity a LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.id DESC LIMIT ?`,
    )
    .all(limit) as { id: number; at: string; action: string; detail: string | null; name: string | null; email: string | null }[];
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action,
    detail: r.detail,
    who: r.email ? displayName({ name: r.name, email: r.email }) : null,
  }));
}
