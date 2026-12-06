"use server";

import { refresh } from "next/cache";
import { endAllOtherSessions, NotAllowedError, requirePermission } from "@/lib/auth";
import { plural } from "@/lib/format";
import { clearFailures, logActivity, normalizeEmail } from "@/lib/people";

/** What the Admin forms get back. */
export type AdminState = { ok?: string; error?: string };

const RELOAD = "Something went wrong. Reload the page and try again.";

/** Runs the work as a System admin; anyone else gets a message instead. */
async function asAdmin(work: (actorId: number) => Promise<AdminState>): Promise<AdminState> {
  try {
    const actor = await requirePermission("admin");
    const result = await work(actor.id);
    if (result.ok) refresh();
    return result;
  } catch (e) {
    if (e instanceof NotAllowedError) return { error: "Only System admins can do that." };
    throw e;
  }
}

/** Lifts the 15-minute lock after too many wrong passwords. */
export async function unlockAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  return asAdmin(async (actorId) => {
    const email = normalizeEmail(formData.get("email"));
    if (!email) return { error: RELOAD };
    await clearFailures(email);
    await logActivity(actorId, "people.unlock", email);
    return { ok: `Unlocked. They can try their password again now.` };
  });
}

/** Ends every session on every device except the admin's own, for when a password may have leaked. */
export async function signOutEveryoneAction(): Promise<AdminState> {
  return asAdmin(async (actorId) => {
    const ended = await endAllOtherSessions();
    await logActivity(actorId, "admin.sign-out-all", String(ended));
    return {
      ok:
        ended > 0
          ? `Ended ${plural(ended, "session")}. Everyone signs in again; you stay signed in here.`
          : "No one else was signed in.",
    };
  });
}
