/**
 * Admins named in the hosting settings: the ADMIN_EMAILS environment variable,
 * one or more @licet.ac.in addresses separated by commas. Each is always an
 * active System admin. The portal creates the account if it is missing, and
 * no one can demote, reset or remove it from the People page. That way
 * whoever maintains the portal can't be locked out of it. To hand over, change
 * the variable and redeploy.
 *
 * Kept out of the code (and so out of the public repository) on purpose.
 *
 * Server only.
 */
import { CLUB } from "@/config/club";

let memo: { raw: string; emails: ReadonlySet<string> } | null = null;

export function adminEmails(): ReadonlySet<string> {
  const raw = process.env.ADMIN_EMAILS ?? "";
  if (memo?.raw === raw) return memo.emails;
  const emails = new Set(
    raw
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length <= 254 && /^[^@\s]+@[^@\s]+$/.test(e) && e.endsWith(`@${CLUB.emailDomain}`)),
  );
  memo = { raw, emails };
  return emails;
}

export function isPinnedAdmin(email: string): boolean {
  return adminEmails().has(email.toLowerCase());
}
