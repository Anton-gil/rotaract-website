"use server";

import { refresh } from "next/cache";
import { CLUB } from "@/config/club";
import { NotAllowedError, requirePermission } from "@/lib/auth";
import { addPerson, displayName, getPerson, normalizeEmail, PeopleError, resetPassword, setActive, updatePerson } from "@/lib/people";
import { isRole, ROLES, type Role } from "@/lib/roles";

/**
 * What the People forms get back. `values` refills the fields after an
 * error (React clears a form after every submit), and keeps a saved row
 * showing what was saved.
 */
export type PeopleState = {
  ok?: string;
  error?: string;
  values?: { email?: string; role?: Role; position?: string };
};

const RELOAD = "Something went wrong. Reload the page and try again.";
const POSITION_MAX = 80;

/** Control characters become spaces, runs of spaces become one, ends are trimmed. */
function cleanText(value: string): string {
  return Array.from(value, (c) => (c < " " || c === "\u007f" ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** A positive whole number from a form field, or null. */
function readId(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 ? id : null;
}

/** An empty position is null; anything over 80 characters is refused. */
function readPosition(value: FormDataEntryValue | null): { position: string | null } | { error: string } {
  if (value === null) return { position: null };
  if (typeof value !== "string") return { error: RELOAD };
  const position = cleanText(value);
  if (position.length > POSITION_MAX) return { error: `Keep the position to ${POSITION_MAX} characters.` };
  return { position: position || null };
}

/** What was typed, cut short, for refilling the form. */
const typed = (value: FormDataEntryValue | null, max = 254) => (typeof value === "string" ? value.slice(0, max) : undefined);

/**
 * Runs a change as the signed-in President or System admin. Their own
 * mistakes come back as messages; anything else, including the redirect to
 * the sign-in page, is thrown on.
 */
async function asManager(values: PeopleState["values"], work: (actorId: number) => Promise<PeopleState>): Promise<PeopleState> {
  try {
    const actor = await requirePermission("people");
    const result = await work(actor.id);
    if (result.ok) refresh();
    return result;
  } catch (e) {
    if (e instanceof NotAllowedError || e instanceof PeopleError) return { error: e.message, values };
    throw e;
  }
}

export async function addPersonAction(_prev: PeopleState, formData: FormData): Promise<PeopleState> {
  const rawRole = formData.get("role");
  const values = {
    email: typed(formData.get("email")),
    role: isRole(rawRole) ? rawRole : undefined,
    position: typed(formData.get("position"), 200),
  };
  return asManager(values, async (actorId) => {
    const email = normalizeEmail(formData.get("email"));
    if (!email) return { error: `Enter a college address ending in @${CLUB.emailDomain}.`, values };
    if (!isRole(rawRole)) return { error: "Choose a role.", values };
    const read = readPosition(formData.get("position"));
    if ("error" in read) return { error: read.error, values };
    await addPerson({ email, role: rawRole, position: read.position }, actorId);
    return {
      ok: `Added ${email} as ${ROLES[rawRole].label}. They can sign in now with the starting password or Google, and choose their own password the first time.`,
    };
  });
}

/** One action for every button on a person's row; the hidden "intent" field says which. */
export async function managePersonAction(_prev: PeopleState, formData: FormData): Promise<PeopleState> {
  const intent = formData.get("intent");
  const id = readId(formData.get("id"));
  const rawRole = formData.get("role");
  const values =
    intent === "save" ? { role: isRole(rawRole) ? rawRole : undefined, position: typed(formData.get("position"), 200) } : undefined;

  return asManager(values, async (actorId) => {
    if (id === null) return { error: RELOAD };
    const person = await getPerson(id);
    if (!person) return { error: "That person no longer exists. Reload the page." };
    const name = displayName(person);

    switch (intent) {
      case "save": {
        if (!isRole(rawRole)) return { error: "Choose a role.", values };
        const read = readPosition(formData.get("position"));
        if ("error" in read) return { error: read.error, values };
        await updatePerson(id, { role: rawRole, position: read.position }, actorId);
        return { ok: `Saved. ${name} is ${ROLES[rawRole].label}${read.position ? `, ${read.position}` : ""}.`, values: { role: rawRole, position: read.position ?? "" } };
      }
      case "reset": {
        if (id === actorId) return { error: "Change your own password on your Account page." };
        if (!person.active) return { error: `Restore ${name} first.` };
        await resetPassword(id, actorId);
        return {
          ok: `${name}’s password is back to the starting password and they were signed out. They must choose a new one at their next sign-in. The portal can’t send e-mails yet, so tell them yourself.`,
        };
      }
      case "remove": {
        await setActive(id, false, actorId);
        return { ok: `Removed ${name}. They can’t sign in any more. Their history stays, and you can restore them later.` };
      }
      case "restore": {
        await setActive(id, true, actorId);
        return { ok: `Restored ${name}. They can sign in again.` };
      }
      default:
        return { error: RELOAD };
    }
  });
}
