/**
 * Per-event choices made on the site, on top of what Drive shows. For now
 * just one: "No bills for this event", which takes Bills off the list of
 * documents that event needs.
 *
 * Server only.
 */
import { getDb, now } from "@/lib/db";
import { displayName, logActivity } from "@/lib/people";

export type EventSettings = {
  /** Slugs of events marked "no bills". */
  noBills: ReadonlySet<string>;
};

export async function getEventSettings(): Promise<EventSettings> {
  const rows = await (await getDb()).query<{ slug: string }>("SELECT slug FROM event_settings WHERE no_bills");
  return { noBills: new Set(rows.map((r) => r.slug)) };
}

/** Who marked this event as having no bills, and when; null when it isn't marked. */
export async function noBillsMark(slug: string): Promise<{ by: string | null; at: string } | null> {
  const [r] = await (await getDb()).query<{ updated_at: string; name: string | null; email: string | null }>(
    `SELECT s.updated_at, u.name, u.email FROM event_settings s LEFT JOIN users u ON u.id = s.updated_by
     WHERE s.slug = $1 AND s.no_bills`,
    [slug],
  );
  if (!r) return null;
  return { at: r.updated_at, by: r.email ? displayName({ name: r.name, email: r.email }) : null };
}

export async function setNoBills(slug: string, noBills: boolean, actorId: number) {
  await (await getDb()).query(
    `INSERT INTO event_settings (slug, no_bills, updated_by, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (slug) DO UPDATE SET no_bills = excluded.no_bills, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [slug, noBills, actorId, now()],
  );
  await logActivity(actorId, noBills ? "event.no-bills" : "event.bills-needed", slug);
}
