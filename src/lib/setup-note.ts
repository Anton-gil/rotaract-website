/**
 * A one-off message for the Setup page (why connecting or syncing failed).
 * It travels in a short-lived httpOnly cookie instead of the link, so a
 * crafted link can't put its own words on the page: only this server can set
 * the cookie. The link only says `?error=detail`.
 *
 * Server only.
 */
import { siteOrigin } from "@/lib/auth";

export const SETUP_NOTE_COOKIE = "rac_setup_note";

/** The cookie to set before redirecting to /setup?error=detail. */
export function setupNoteCookie(text: string) {
  return {
    name: SETUP_NOTE_COOKIE,
    value: encodeURIComponent(text.slice(0, 300)),
    httpOnly: true,
    sameSite: "lax" as const,
    secure: siteOrigin().startsWith("https:"),
    path: "/setup",
    maxAge: 60,
  };
}

/** The message in the cookie, or null when there is none or it can't be read. */
export function readSetupNote(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value).slice(0, 300) || null;
  } catch {
    return null;
  }
}
