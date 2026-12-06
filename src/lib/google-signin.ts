/**
 * "Continue with Google" on the sign-in page (OpenID Connect). This is
 * separate from the Drive connection in drive.ts: it asks Google only for
 * "openid email profile", keeps no Google tokens, and lets someone in only
 * when Google confirms the exact @licet.ac.in address of an existing account.
 *
 * Server only.
 */
import { createHash, randomBytes } from "node:crypto";
import { CLUB } from "@/config/club";
import { safeNext, siteOrigin } from "@/lib/auth";
import { googleConfig } from "@/lib/drive";
import { normalizeEmail } from "@/lib/people";

/** Holds state, PKCE verifier, nonce and where to go next, for the 10 minutes the Google screen may take. */
export const SIGNIN_COOKIE = "rac_signin";
export const SIGNIN_COOKIE_PATH = "/api/auth/google";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/** Always on the site's own origin, so the cookie set at the start comes back on the callback. */
export function signInRedirectUri(): string {
  return `${siteOrigin()}/api/auth/google/callback`;
}

export function signInCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: siteOrigin().startsWith("https:"),
    path: SIGNIN_COOKIE_PATH,
    maxAge: 600,
  };
}

const random = (bytes: number) => randomBytes(bytes).toString("base64url");

/**
 * The Google consent URL, and the cookie value to keep until Google sends the
 * person back. `reset` is "Forgot your password?": once Google confirms who
 * it is, their password is cleared and they choose a new one.
 */
export function createSignInRequest(next: string, reset = false): { url: string; cookie: string } {
  const cfg = googleConfig();
  const state = random(16);
  const verifier = random(32);
  const nonce = random(16);
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: signInRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
    // Only narrows Google's account picker; the domain is checked again on the way back.
    hd: CLUB.emailDomain,
  }).toString();
  const cookie = [state, verifier, nonce, Buffer.from(safeNext(next)).toString("base64url"), reset ? "1" : "0"].join(".");
  return { url: url.toString(), cookie };
}

export function readSignInCookie(
  value: string | undefined,
): { state: string; verifier: string; nonce: string; next: string; reset: boolean } | null {
  const parts = (value ?? "").split(".");
  if (parts.length !== 5 || parts.slice(0, 3).some((p) => !p)) return null;
  const [state, verifier, nonce, next, reset] = parts;
  return { state, verifier, nonce, next: safeNext(Buffer.from(next, "base64url").toString("utf8")), reset: reset === "1" };
}

export type GoogleIdentity = { email: string; sub: string; name: string | null };

/** "google-failed": something went wrong with Google. "google-unknown": not a club Google account. */
export type GoogleSignInResult =
  | { ok: true; identity: GoogleIdentity }
  | { ok: false; error: "google-failed" | "google-unknown"; reason: string };

const fail = (error: "google-failed" | "google-unknown", reason: string): GoogleSignInResult => ({ ok: false, error, reason });

function decodePayload(idToken: string): Record<string, unknown> | null {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Exchanges the code for Google's ID token and checks its claims. The token
 * comes straight from Google's token endpoint over TLS, so its signature is
 * not checked, but every claim the portal relies on is. `reason` is for the
 * server log and never contains tokens or e-mail addresses.
 */
export async function verifyGoogleSignIn(code: string, verifier: string, nonce: string): Promise<GoogleSignInResult> {
  const cfg = googleConfig();
  let json: Record<string, unknown>;
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        code_verifier: verifier,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: signInRedirectUri(),
        grant_type: "authorization_code",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return fail("google-failed", `token endpoint answered ${res.status} (${String(json.error ?? "no error code")})`);
  } catch {
    return fail("google-failed", "token endpoint could not be reached");
  }

  const claims = typeof json.id_token === "string" ? decodePayload(json.id_token) : null;
  if (!claims) return fail("google-failed", "no readable ID token");

  const aud = claims.aud;
  const audOk = aud === cfg.clientId || (Array.isArray(aud) && aud.includes(cfg.clientId) && claims.azp === cfg.clientId);
  if (typeof claims.iss !== "string" || !ISSUERS.has(claims.iss)) return fail("google-failed", "wrong issuer");
  if (!audOk) return fail("google-failed", "wrong audience");
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) return fail("google-failed", "ID token expired");
  if (claims.nonce !== nonce) return fail("google-failed", "nonce mismatch");
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255) return fail("google-failed", "no subject");

  if (claims.email_verified !== true) return fail("google-unknown", "e-mail not verified by Google");
  if (claims.hd !== CLUB.emailDomain) return fail("google-unknown", "not a club Workspace account");
  const email = normalizeEmail(claims.email);
  if (!email || !email.endsWith(`@${CLUB.emailDomain}`)) return fail("google-unknown", "e-mail outside the club domain");

  const name = typeof claims.name === "string" ? claims.name.replace(/\s+/g, " ").trim().slice(0, 80) || null : null;
  return { ok: true, identity: { email, sub: claims.sub, name } };
}
