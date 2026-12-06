"use server";

import { redirect } from "next/navigation";
import { CLUB } from "@/config/club";
import { endOtherSessions, endSession, requireUser, safeNext, startSession } from "@/lib/auth";
import { googleConfig } from "@/lib/drive";
import { dummyHash, PASSWORD_MAX, passwordProblem, verifyPassword } from "@/lib/password";
import { clearFailures, findForSignIn, lockedFor, normalizeEmail, recordSignIn, setOwnPassword, takeAttempt } from "@/lib/people";

export type SignInState = { error?: string; email?: string };
export type WelcomeState = { error?: string; name?: string };

const EMAIL_MAX = 254;
const NAME_MAX = 80;
const NO_MATCH = "That e-mail and password don't match. First time here? Use Continue with Google.";

const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value : "");

const lockMessage = (minutes: number) =>
  `Too many wrong tries. Try again in ${minutes} min${googleConfig().ready ? ", or continue with Google" : ""}.`;

/** Sign-in with e-mail and password. Redirects on success; returns an error to show otherwise. */
export async function signInAction(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const typed = text(formData.get("email"));
  const password = text(formData.get("password"));
  const shown = typed.trim().slice(0, EMAIL_MAX);

  const email = typed.length <= EMAIL_MAX + 64 ? normalizeEmail(typed) : null;
  if (!email) return { error: `Use your @${CLUB.emailDomain} address.`, email: shown };
  if (password.length > PASSWORD_MAX) return { error: NO_MATCH, email };

  // The try is counted before the check, so parallel guesses can't get past the limit.
  const minutes = await takeAttempt(email);
  if (minutes > 0) return { error: lockMessage(minutes), email };

  const person = await findForSignIn(email);
  // Unknown addresses, and accounts with no password yet, are checked against a dummy
  // hash so they take as long as real ones and get the same answer.
  const ok = await verifyPassword(password, person?.passwordHash ?? (await dummyHash()));
  if (!person || !person.active || person.passwordHash === null || !ok) {
    const locked = await lockedFor(email);
    return { error: locked > 0 ? lockMessage(locked) : NO_MATCH, email };
  }

  await clearFailures(email);
  await startSession(person.id);
  await recordSignIn(person.id, "password");
  redirect(safeNext(text(formData.get("next"))));
}

/** Straight after the first Google sign-in (or a reset): their name, and a password for e-mail sign-in. */
export async function setFirstPasswordAction(_prev: WelcomeState, formData: FormData): Promise<WelcomeState> {
  const user = await requireUser({ allowNoPassword: true });
  if (!user.needsPassword) redirect("/");

  const name = text(formData.get("name"))
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const password = text(formData.get("password"));
  const confirm = text(formData.get("confirm"));

  if (!name) return { error: "Enter your name.", name };
  if (name.length > NAME_MAX) return { error: `Use at most ${NAME_MAX} characters for your name.`, name: name.slice(0, NAME_MAX) };
  const problem = passwordProblem(password, user.email);
  if (problem) return { error: problem, name };
  if (password !== confirm) return { error: "The two passwords don't match.", name };

  await setOwnPassword(user.id, password, name);
  await endOtherSessions(user.id);
  redirect("/");
}

/** Signs this browser out. Use as `<form action={signOutAction}>`. */
export async function signOutAction() {
  await endSession();
  redirect("/login");
}
