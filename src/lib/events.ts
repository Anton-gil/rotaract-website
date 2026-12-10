/**
 * Events as the club plans them, on top of what Drive shows: details (number,
 * avenue, date, time, venue, SDGs), chairpersons, who owes each document and
 * by when, reviews, and one-off tasks.
 *
 * Every function here trusts its caller to have checked permissions; the
 * server actions do that. Server only.
 */
import { cache } from "react";
import { AVENUES, normalize, type Avenue, type DocType } from "@/config/club";
import { getDb, now } from "@/lib/db";
import { logActivity } from "@/lib/people";
import { can, type Role } from "@/lib/roles";

export type EventRecord = {
  slug: string;
  name: string;
  tagline: string | null;
  number: number | null;
  avenue: Avenue | null;
  /** yyyy-mm-dd */
  date: string | null;
  /** HH:MM, 24-hour */
  time: string | null;
  venue: string | null;
  sdgs: number[];
  /** Earlier names, so Drive folders named after them still count as this event. */
  aliases: string[];
};

/** What can be set on the event form. */
export type EventDetails = Omit<EventRecord, "slug" | "aliases"> & {
  /** Chairperson first, then co-chairs. */
  chairs: number[];
};

/** Set by hand for one document of one event; anything null falls back to the defaults. */
export type DocPlan = { assigneeId: number | null; due: string | null; notNeeded: boolean };

export type Review = { decision: "approved" | "changes"; note: string | null; by: number | null; at: string };

export type EventLayer = {
  records: ReadonlyMap<string, EventRecord>;
  /** Chairperson first, then co-chairs. */
  chairs: ReadonlyMap<string, readonly number[]>;
  /** Keyed by docKey(slug, type). */
  plans: ReadonlyMap<string, DocPlan>;
  /** The latest review of each document, keyed by docKey(slug, type). */
  reviews: ReadonlyMap<string, Review>;
  /** When the latest upload through the portal finished, keyed by docKey(slug, type). */
  uploads: ReadonlyMap<string, string>;
  /** Slugs of events marked "no bills". */
  noBills: ReadonlySet<string>;
  /** Every name a record has had, normalized, → its slug: how Drive folders find it. */
  names: ReadonlyMap<string, string>;
  /** Changes whenever anything above does, so a built portal can be reused. */
  key: string;
};

export const docKey = (slug: string, type: string) => `${slug}/${type}`;

export const EMPTY_LAYER: EventLayer = {
  records: new Map(),
  chairs: new Map(),
  plans: new Map(),
  reviews: new Map(),
  uploads: new Map(),
  noBills: new Set(),
  names: new Map(),
  key: "",
};

export class EventError extends Error {}

// ---------------------------------------------------------------- reading

type EventRow = {
  slug: string;
  name: string;
  tagline: string | null;
  number: number | null;
  avenue: string | null;
  date: string | null;
  time: string | null;
  venue: string | null;
  sdgs: string;
  aliases: string;
};
type ChairRow = { slug: string; user_id: number };
type PlanRow = { slug: string; doc_type: string; assignee_id: number | null; due: string | null; not_needed: boolean };
type ReviewRow = { slug: string; doc_type: string; decision: string; note: string | null; user_id: number | null; at: string };
type UploadRow = { slug: string; doc_type: string; at: string };

/** The items of a JSON array that pass `ok`; an empty list for anything else. */
function jsonList<T>(text: string, ok: (v: unknown) => v is T): T[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v.filter(ok) : [];
  } catch {
    return [];
  }
}

const isSdg = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 17;
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isAvenue = (v: unknown): v is Avenue => AVENUES.some((a) => a.key === v);

function toRecord(r: EventRow): EventRecord {
  return {
    slug: r.slug,
    name: r.name,
    tagline: r.tagline,
    number: r.number,
    avenue: isAvenue(r.avenue) ? r.avenue : null,
    date: r.date,
    time: r.time,
    venue: r.venue,
    sdgs: jsonList(r.sdgs, isSdg),
    aliases: jsonList(r.aliases, isText),
  };
}

/** Everything the site adds to the Drive's events, in one round trip. */
export async function loadEventLayer(): Promise<EventLayer> {
  const rows = (await (await getDb()).batch([
    { text: "SELECT slug, name, tagline, number, avenue, date, time, venue, sdgs, aliases FROM events ORDER BY slug" },
    { text: "SELECT slug, user_id FROM event_chairs ORDER BY slug, seat, user_id" },
    { text: "SELECT slug, doc_type, assignee_id, due, not_needed FROM event_docs ORDER BY slug, doc_type" },
    {
      text: `SELECT DISTINCT ON (slug, doc_type) slug, doc_type, decision, note, user_id, at
             FROM reviews ORDER BY slug, doc_type, at DESC, id DESC`,
    },
    {
      text: `SELECT event_slug AS slug, doc_type, max(finished_at) AS at FROM uploads
             WHERE finished_at IS NOT NULL GROUP BY event_slug, doc_type ORDER BY 1, 2`,
    },
    { text: "SELECT slug FROM event_settings WHERE no_bills ORDER BY slug" },
  ])) as [EventRow[], ChairRow[], PlanRow[], ReviewRow[], UploadRow[], { slug: string }[]];
  const [eventRows, chairRows, planRows, reviewRows, uploadRows, noBillRows] = rows;

  const records = new Map(eventRows.map((r) => [r.slug, toRecord(r)]));
  const names = new Map<string, string>();
  for (const r of records.values()) {
    for (const n of [r.slug, r.name, ...r.aliases]) {
      const key = normalize(n);
      if (key && !names.has(key)) names.set(key, r.slug);
    }
  }
  const chairs = new Map<string, number[]>();
  for (const c of chairRows) chairs.set(c.slug, [...(chairs.get(c.slug) ?? []), c.user_id]);

  return {
    records,
    chairs,
    plans: new Map(
      planRows.map((p) => [docKey(p.slug, p.doc_type), { assigneeId: p.assignee_id, due: p.due, notNeeded: p.not_needed }]),
    ),
    reviews: new Map(
      reviewRows.map((r) => [
        docKey(r.slug, r.doc_type),
        { decision: r.decision === "approved" ? "approved" : "changes", note: r.note, by: r.user_id, at: r.at },
      ]),
    ),
    uploads: new Map(uploadRows.map((u) => [docKey(u.slug, u.doc_type), u.at])),
    noBills: new Set(noBillRows.map((r) => r.slug)),
    names,
    key: JSON.stringify(rows),
  };
}

/** The layer for this request. */
export const getEventLayer = cache(loadEventLayer);

/** The President, the Vice President, the Secretary and the System admin edit any event; chairpersons edit their own. */
export function canEditEvent(user: { id: number; role: Role }, slug: string, layer: EventLayer): boolean {
  return can(user.role, "events") || (layer.chairs.get(slug)?.includes(user.id) ?? false);
}

// ---------------------------------------------------------------- events

/**
 * Adds an event (`create`) or saves the details of one, replacing its
 * chairpersons. `aliases` are the names it had before.
 */
export async function saveEvent(
  input: { slug: string; details: EventDetails; aliases: string[]; create: boolean },
  actorId: number,
) {
  const d = input.details;
  const at = now();
  const params = [
    input.slug,
    d.name,
    d.tagline,
    d.number,
    d.avenue,
    d.date,
    d.time,
    d.venue,
    JSON.stringify(d.sdgs),
    JSON.stringify(input.aliases),
    actorId,
    at,
  ];
  const insert = `INSERT INTO events (slug, name, tagline, number, avenue, date, time, venue, sdgs, aliases, created_by, created_at, updated_by, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $11, $12)`;
  const db = await getDb();
  if (input.create) {
    const added = await db.query(`${insert} ON CONFLICT (slug) DO NOTHING RETURNING slug`, params);
    if (added.length === 0) throw new EventError("Someone added an event with that name just now. Pick it from the list.");
  }
  await db.batch([
    ...(input.create
      ? []
      : [
          {
            text: `${insert} ON CONFLICT (slug) DO UPDATE SET name = excluded.name, tagline = excluded.tagline,
              number = excluded.number, avenue = excluded.avenue, date = excluded.date, time = excluded.time,
              venue = excluded.venue, sdgs = excluded.sdgs, aliases = excluded.aliases,
              updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
            params,
          },
        ]),
    { text: "DELETE FROM event_chairs WHERE slug = $1", params: [input.slug] },
    ...d.chairs.map((id, seat) => ({
      text: "INSERT INTO event_chairs (slug, user_id, seat) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      params: [input.slug, id, seat],
    })),
  ]);
  await logActivity(actorId, input.create ? "event.add" : "event.edit", d.name);
}

/** Removes an event added on the site, with its plans, reviews, tasks and report draft. Only for events with no Drive folders. */
export async function removeEvent(slug: string, name: string, actorId: number) {
  await (await getDb()).batch(
    ["events", "event_chairs", "event_docs", "reviews", "tasks", "event_settings", "report_drafts"].map((table) => ({
      text: `DELETE FROM ${table} WHERE slug = $1`,
      params: [slug],
    })),
  );
  await logActivity(actorId, "event.remove", name);
}

// ---------------------------------------------------------------- documents

/** `detail` is the log line, e.g. "the Pattasu report: Asha, due 18 Oct". */
export async function setDocPlan(slug: string, type: DocType, plan: DocPlan, actorId: number, detail: string) {
  await (await getDb()).query(
    `INSERT INTO event_docs (slug, doc_type, assignee_id, due, not_needed, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (slug, doc_type) DO UPDATE SET assignee_id = excluded.assignee_id, due = excluded.due,
       not_needed = excluded.not_needed, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [slug, type, plan.assigneeId, plan.due, plan.notNeeded, actorId, now()],
  );
  await logActivity(actorId, "doc.plan", detail);
}

/** `what` is the log line, e.g. "the Pattasu report". */
export async function addReview(
  slug: string,
  type: DocType,
  decision: Review["decision"],
  note: string | null,
  actorId: number,
  what: string,
) {
  await (await getDb()).query(
    "INSERT INTO reviews (slug, doc_type, decision, note, user_id, at) VALUES ($1, $2, $3, $4, $5, $6)",
    [slug, type, decision, note, actorId, now()],
  );
  await logActivity(actorId, decision === "approved" ? "review.approved" : "review.changes", what);
}

// ---------------------------------------------------------------- tasks

export type Task = {
  id: number;
  slug: string | null;
  title: string;
  assigneeId: number | null;
  due: string | null;
  doneAt: string | null;
  doneBy: number | null;
};

type TaskRow = {
  id: number;
  slug: string | null;
  title: string;
  assignee_id: number | null;
  due: string | null;
  done_at: string | null;
  done_by: number | null;
};

const TASK_COLUMNS = "id, slug, title, assignee_id, due, done_at, done_by";

const toTask = (r: TaskRow): Task => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  assigneeId: r.assignee_id,
  due: r.due,
  doneAt: r.done_at,
  doneBy: r.done_by,
});

/** Open tasks first, soonest due first; then finished ones. */
export async function listTasks(filter: { slug: string } | { assigneeId: number; open: true }): Promise<Task[]> {
  const [where, param] =
    "slug" in filter ? ["slug = $1", filter.slug] : ["assignee_id = $1 AND done_at IS NULL", filter.assigneeId];
  const rows = await (await getDb()).query<TaskRow>(
    `SELECT ${TASK_COLUMNS} FROM tasks WHERE ${where}
     ORDER BY done_at IS NOT NULL, due NULLS LAST, id`,
    [param],
  );
  return rows.map(toTask);
}

export async function getTask(id: number): Promise<Task | null> {
  const [r] = await (await getDb()).query<TaskRow>(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = $1`, [id]);
  return r ? toTask(r) : null;
}

export async function addTask(
  input: { slug: string | null; title: string; assigneeId: number | null; due: string | null },
  actorId: number,
) {
  await (await getDb()).query(
    "INSERT INTO tasks (slug, title, assignee_id, due, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
    [input.slug, input.title, input.assigneeId, input.due, actorId, now()],
  );
  await logActivity(actorId, "task.add", input.title);
}

export async function setTaskDone(task: Task, done: boolean, actorId: number) {
  await (await getDb()).query("UPDATE tasks SET done_at = $2, done_by = $3 WHERE id = $1", [
    task.id,
    done ? now() : null,
    done ? actorId : null,
  ]);
  await logActivity(actorId, done ? "task.done" : "task.reopen", task.title);
}

export async function removeTask(task: Task, actorId: number) {
  await (await getDb()).query("DELETE FROM tasks WHERE id = $1", [task.id]);
  await logActivity(actorId, "task.remove", task.title);
}
