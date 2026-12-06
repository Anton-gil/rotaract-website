/**
 * Sessions. Signing in (with the password or with Google) creates a random
 * token: the browser keeps it in an httpOnly cookie, the database keeps only
 * its SHA-256 hash. Every page, server action and route handler checks the
 * session itself; the proxy only sends visitors without a cookie to /login.
 *
 * Server only.
 */
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { getDb, now } from "@/lib/db";
import { displayName, PERSON_COLUMNS, toPerson, type Person, type PersonRow } from "@/lib/people";
import { can, type Permission } from "@/lib/roles";

export const SESSION_COOKIE = "rac_session";
const SESSION_DAYS = 30;

export type SessionUser = Person & { displayName: string };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The site's own address, taken from the Google redirect URI (http://localhost:3000 by default). */
export function siteOrigin(): string {
  try {
    return new URL(process.env.GOOGLE_REDIRECT_URI?.trim() || "http://localhost:3000").origin;
  } catch {
    return "http://localhost:3000";
  }
}

export function sessionCookieOptions(expires: Date) {
  return { httpOnly: true, sameSite: "lax" as const, secure: siteOrigin().startsWith("https:"), path: "/", expires };
}

/** Creates a session for this person and returns the cookie to set. */
export async function createSession(userId: number): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("base64url");
  const at = now();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await (await getDb()).batch([
    { text: "DELETE FROM sessions WHERE expires_at < $1", params: [at] },
    {
      text: "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES ($1, $2, $3, $4, $3)",
      params: [hashToken(token), userId, at, expires.toISOString()],
    },
  ]);
  return { token, expires };
}

/** For server actions: creates the session and sets the cookie. */
export async function startSession(userId: number) {
  const { token, expires } = await createSession(userId);
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(expires));
}

async function currentTokenHash(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token && token.length <= 128 ? hashToken(token) : null;
}

/** The signed-in person for this request, or null. Removed accounts and expired sessions count as signed out. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const tokenHash = await currentTokenHash();
  if (!tokenHash) return null;
  const d = await getDb();
  // The session and its person in one query: every page asks this first.
  const [row] = await d.query<PersonRow & { expires_at: string; last_seen_at: string }>(
    `SELECT s.expires_at, s.last_seen_at, ${PERSON_COLUMNS}
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1`,
    [tokenHash],
  );
  if (!row || Date.parse(row.expires_at) <= Date.now()) return null;
  const person = toPerson(row);
  if (!person.active) return null;
  if (Date.now() - Date.parse(row.last_seen_at) > 60 * 60 * 1000) {
    await d.query("UPDATE sessions SET last_seen_at = $2 WHERE token_hash = $1", [tokenHash, now()]);
  }
  return { ...person, displayName: displayName(person) };
});

/**
 * The signed-in person, or a redirect to /login. Someone who hasn't chosen a
 * password yet goes to /welcome first, unless the page is /welcome.
 */
export async function requireUser(options: { allowNoPassword?: boolean } = {}): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.needsPassword && !options.allowNoPassword) redirect("/welcome");
  return user;
}

export class NotAllowedError extends Error {
  constructor() {
    super("You don't have permission to do that.");
  }
}

/** For server actions and route handlers: the signed-in person, if they have this permission. */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, permission)) throw new NotAllowedError();
  return user;
}

/** Signs this browser out. */
export async function endSession() {
  const tokenHash = await currentTokenHash();
  if (tokenHash) await (await getDb()).query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
  (await cookies()).delete({ name: SESSION_COOKIE, path: "/" });
}

/** Signs this person out everywhere except this browser. Returns how many sessions ended. */
export async function endOtherSessions(userId: number): Promise<number> {
  const tokenHash = (await currentTokenHash()) ?? "";
  const [r] = await (await getDb()).query<{ n: number }>(
    "WITH gone AS (DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2 RETURNING 1) SELECT count(*)::int AS n FROM gone",
    [userId, tokenHash],
  );
  return r?.n ?? 0;
}

/** Signs everyone out on every device, except this browser. Returns how many sessions ended. */
export async function endAllOtherSessions(): Promise<number> {
  const tokenHash = (await currentTokenHash()) ?? "";
  const [r] = await (await getDb()).query<{ n: number }>(
    "WITH gone AS (DELETE FROM sessions WHERE token_hash <> $1 RETURNING 1) SELECT count(*)::int AS n FROM gone",
    [tokenHash],
  );
  return r?.n ?? 0;
}

/** Only same-site paths, so a crafted link can't send someone elsewhere after sign-in. */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || value.length > 500 || !value.startsWith("/")) return "/";
  // Browsers drop tabs and line breaks and read "\" as "/", so "/\t/evil.com" would leave the site.
  if (/[\u0000- \u007f\\]/.test(value) || value.startsWith("//")) return "/";
  const base = "http://portal.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return "/";
  }
  if (url.origin !== base) return "/";
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (path.startsWith("/login") || path.startsWith("/welcome") || path.startsWith("/api/")) return "/";
  return path;
}
