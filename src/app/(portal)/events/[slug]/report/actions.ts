"use server";

import { getCurrentUser } from "@/lib/auth";
import { displayName, listPeople } from "@/lib/people";
import { getPortal } from "@/lib/portal";
import { cleanDraft, type ReportDraft } from "@/lib/report/draft";
import { canEditReport, saveReportDraft } from "@/lib/reports";

export type SaveReportResult =
  | { ok: true; version: number; savedAt: string }
  | { ok: false; error: string }
  /** Someone saved after this page loaded: their draft, and who they are. */
  | { ok: false; conflict: { draft: ReportDraft; by: string | null } };

/**
 * Saves the report being written for event `slug`, if it is still at
 * `baseVersion` (null: nobody has saved one yet). Called by the editor a few
 * seconds after each change.
 */
export async function saveReportAction(slug: string, content: unknown, baseVersion: number | null): Promise<SaveReportResult> {
  if (typeof slug !== "string" || !(baseVersion === null || (Number.isInteger(baseVersion) && baseVersion > 0))) {
    return { ok: false, error: "Something went wrong. Reload the page and try again." };
  }
  // Not requireUser: its redirect would throw away what's in the editor.
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You've been signed out. Sign in again in another tab, then come back here; nothing is lost." };

  const portal = await getPortal();
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) return { ok: false, error: "This event isn't in the portal any more." };
  if (!canEditReport(user, slug, portal.layer)) {
    return {
      ok: false,
      error: "Only this event's chairpersons, the person the report is given to, the President, the Vice President and the Secretary can edit it.",
    };
  }
  const draft = cleanDraft(content);
  if (typeof draft === "string") return { ok: false, error: draft };

  const people = await listPeople();
  if (draft.preparedBy !== null && !people.some((p) => p.id === draft.preparedBy)) {
    return { ok: false, error: "The person under “Prepared by” isn't in the portal any more. Pick someone else." };
  }

  const saved = await saveReportDraft(slug, draft, baseVersion, user.id, event.name);
  if (saved.ok) return { ok: true, version: saved.version, savedAt: saved.updatedAt };
  const by = people.find((p) => p.id === saved.current.updatedBy);
  return { ok: false, conflict: { draft: saved.current, by: by ? displayName(by) : null } };
}
