/**
 * Report drafts: the report being written for each event, one per event.
 * Every function here trusts its caller to have checked permissions; the
 * server actions do that. Server only.
 */
import { getDb, now } from "@/lib/db";
import { canEditEvent, docKey, type EventLayer } from "@/lib/events";
import { logActivity } from "@/lib/people";
import { readSections, type DraftContent, type ReportDraft } from "@/lib/report/draft";
import type { Role } from "@/lib/roles";

type DraftRow = {
  title: string | null;
  subtitle: string | null;
  prepared_by: number | null;
  prepared_name: string | null;
  prepared_position: string | null;
  sdgs: string | null;
  notes: string | null;
  sections: string;
  version: number;
  created_by: number | null;
  updated_by: number | null;
  updated_at: string;
};

const COLUMNS =
  "title, subtitle, prepared_by, prepared_name, prepared_position, sdgs, notes, sections, version, created_by, updated_by, updated_at";

function parse(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toDraft(r: DraftRow): ReportDraft {
  const sections = readSections(parse(r.sections));
  const sdgs = parse(r.sdgs);
  return {
    title: r.title,
    subtitle: r.subtitle,
    preparedBy: r.prepared_by,
    preparedName: r.prepared_name,
    preparedPosition: r.prepared_position,
    sdgs: Array.isArray(sdgs) ? sdgs.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 17) : null,
    notes: r.notes,
    // Stored by this code after the same check, so this only guards against hand edits.
    sections: typeof sections === "string" ? [] : sections,
    version: r.version,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
  };
}

/** When the event's report draft was last saved, or null if nobody has started one. */
export async function reportDraftSavedAt(slug: string): Promise<string | null> {
  const [r] = await (await getDb()).query<{ updated_at: string }>("SELECT updated_at FROM report_drafts WHERE slug = $1", [slug]);
  return r?.updated_at ?? null;
}

export async function getReportDraft(slug: string): Promise<ReportDraft | null> {
  const [r] = await (await getDb()).query<DraftRow>(`SELECT ${COLUMNS} FROM report_drafts WHERE slug = $1`, [slug]);
  return r ? toDraft(r) : null;
}

export type DraftSave = { ok: true; version: number; updatedAt: string } | { ok: false; current: ReportDraft };

/**
 * Saves the draft if it is still at `baseVersion` (null: there is none yet).
 * If someone saved in between, nothing is written and their draft comes back.
 */
export async function saveReportDraft(
  slug: string,
  content: DraftContent,
  baseVersion: number | null,
  actorId: number,
  eventName: string,
): Promise<DraftSave> {
  const db = await getDb();
  const at = now();
  const values = [
    slug,
    content.title,
    content.subtitle,
    content.preparedBy,
    content.sdgs === null ? null : JSON.stringify(content.sdgs),
    JSON.stringify(content.sections),
    actorId,
    at,
    content.preparedName,
    content.preparedPosition,
    content.notes,
  ];
  type Saved = { version: number; updated_at: string };
  const rows =
    baseVersion === null
      ? await db.query<Saved>(
          `INSERT INTO report_drafts (slug, title, subtitle, prepared_by, sdgs, sections, version, created_by, created_at,
             updated_by, updated_at, prepared_name, prepared_position, notes)
           VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $7, $8, $9, $10, $11)
           ON CONFLICT (slug) DO NOTHING RETURNING version, updated_at`,
          values,
        )
      : await db.query<Saved>(
          `UPDATE report_drafts SET title = $2, subtitle = $3, prepared_by = $4, sdgs = $5, sections = $6,
             version = version + 1, updated_by = $7, updated_at = $8,
             prepared_name = $9, prepared_position = $10, notes = $11
           WHERE slug = $1 AND version = $12 RETURNING version, updated_at`,
          [...values, baseVersion],
        );
  if (rows.length > 0) {
    if (baseVersion === null) await logActivity(actorId, "report.start", eventName);
    return { ok: true, version: rows[0].version, updatedAt: rows[0].updated_at };
  }
  const current = await getReportDraft(slug);
  if (current) return { ok: false, current };
  // Saved against a draft that has since gone (its event was removed and added again): start afresh.
  return saveReportDraft(slug, content, null, actorId, eventName);
}

/**
 * Who can write an event's report: whoever can edit the event (the
 * President, the Vice President, the Secretary, its chairpersons) and the person the report is
 * given to.
 */
export function canEditReport(user: { id: number; role: Role }, slug: string, layer: EventLayer): boolean {
  return canEditEvent(user, slug, layer) || layer.plans.get(docKey(slug, "report"))?.assigneeId === user.id;
}
