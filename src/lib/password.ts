/**
 * Password hashing with scrypt from Node's own crypto module. A stored hash
 * looks like "scrypt$32768$8$1$<salt>$<hash>" so the cost can be raised
 * later without breaking old hashes. Server only.
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (password: string, salt: Buffer, keylen: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCallback(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))),
  );

const N = 32768;
const R = 8;
const P = 1;
const KEYLEN = 64;
// 128 * N * r bytes is needed; leave headroom.
const MAXMEM = 64 * 1024 * 1024;

/**
 * Every account starts with this password and must change it at the first
 * sign-in, whether that sign-in is with Google or with the password. It is
 * never shown on the site.
 */
export const STARTING_PASSWORD = "licet@123";

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  if (![n, r, p].every(Number.isSafeInteger)) return false;
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  const key = await scrypt(password.normalize("NFKC"), salt, expected.length, { N: n, r, p, maxmem: MAXMEM });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** A hash of a random password, used to spend the same time on unknown e-mails as on real ones. */
let dummy: Promise<string> | null = null;
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(18).toString("base64"));
  return dummy;
}

/** Why a new password can't be used, or null when it's fine. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  const lower = password.trim().toLowerCase();
  if (lower === STARTING_PASSWORD) return "Choose a password other than the starting one.";
  const local = email.split("@")[0].toLowerCase();
  if (lower === email.toLowerCase() || lower === local) return "Don't use your e-mail address as the password.";
  return null;
}
