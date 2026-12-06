"use server";

import { refresh } from "next/cache";
import { endOtherSessions, requireUser } from "@/lib/auth";
import { plural } from "@/lib/format";
import { PASSWORD_MAX, passwordProblem, verifyPassword } from "@/lib/password";
import { clearFailures, getPasswordHash, lockedFor, setOwnName, setOwnPassword, takeAttempt } from "@/lib/people";

/** What the Account forms get back. `values` refills the name field after an error. */
export type AccountState = { ok?: string; error?: string; values?: { name?: string } };

const RELOAD = "Something went wrong. Reload the page and try again.";
const NAME_MAX = 80;

/** Control characters become spaces, runs of spaces become one, ends are trimmed. */
function cleanText(value: string): string {
  return Array.from(value, (c) => (c < " " || c === "\u007f" ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

const lockedMessage = (minutes: number) => `Too many wrong passwords. Try again in ${plural(minutes, "minute")}.`;

export async function saveNameAction(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const user = await requireUser();
  const raw = formData.get("name");
  if (typeof raw !== "string") return { error: RELOAD };
  const name = cleanText(raw);
  if (!name) return { error: "Enter your name.", values: { name: raw.slice(0, 200) } };
  if (name.length > NAME_MAX) return { error: `Keep your name to ${NAME_MAX} characters.`, values: { name: raw.slice(0, 200) } };
  await setOwnName(user.id, name);
  refresh();
  return { ok: "Name saved.", values: { name } };
}

/**
 * Checks the current password first. Wrong guesses count towards the same
 * lock as the sign-in page, so a borrowed, signed-in phone can't be used to
 * guess it endlessly.
 */
export async function changePasswordAction(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const user = await requireUser();
  const current = formData.get("current");
  const next = formData.get("new");
  const confirm = formData.get("confirm");
  if (typeof current !== "string" || typeof next !== "string" || typeof confirm !== "string") return { error: RELOAD };

  if (!current) return { error: "Enter your current password." };
  const problem = passwordProblem(next, user.email);
  if (problem) return { error: problem };
  if (next !== confirm) return { error: "The two new passwords don't match." };
  if (next === current) return { error: "Choose a password different from your current one." };

  // The try is counted before the check, so parallel guesses can't get past the limit.
  const wait = await takeAttempt(user.email);
  if (wait > 0) return { error: lockedMessage(wait) };

  const hash = await getPasswordHash(user.id);
  const right = hash !== null && current.length <= PASSWORD_MAX && (await verifyPassword(current, hash));
  if (!right) {
    const locked = await lockedFor(user.email);
    return { error: locked > 0 ? lockedMessage(locked) : "That isn't your current password." };
  }

  await clearFailures(user.email);
  await setOwnPassword(user.id, next, null);
  await endOtherSessions(user.id);
  refresh();
  return { ok: "Password changed. You were signed out on your other devices." };
}

/** Ends every session of this person except the one in this browser. */
export async function signOutOthersAction(): Promise<AccountState> {
  const user = await requireUser();
  const ended = await endOtherSessions(user.id);
  return {
    ok: ended > 0 ? `Signed out on ${plural(ended, "other device")}. This one stays signed in.` : "You weren't signed in anywhere else.",
  };
}
