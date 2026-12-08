/**
 * Who owes what, by when. Each document an event needs is owed by the person
 * it was given to, else (for an event planned on the site) its chairpersons,
 * or the Treasurer for bills. It is due on the date set by hand, else a fixed
 * number of days from the event date (DUE_OFFSETS). Also the list on the
 * overview of what the signed-in person owes or should review.
 *
 * Pure: no database.
 */
import { DOC_TYPES, DUE_OFFSETS, type DocType } from "@/config/club";
import { docKey, type EventLayer, type Task } from "@/lib/events";
import { addDays, daysBetween, formatDate, plural } from "@/lib/format";
import type { Portal, PortalEvent } from "@/lib/portal";
import { can, type Role } from "@/lib/roles";

export type Duty = {
  type: DocType;
  /** Who owes it. Empty when nobody is set. */
  owners: number[];
  /** Given to someone by hand, rather than the chairpersons or the Treasurer by default. */
  assigned: boolean;
  due: string | null;
  /** The due date was set by hand rather than worked out from the event date. */
  dueSet: boolean;
  /** Needed and not filed, or an approver asked for changes. */
  owed: boolean;
  /** Days past the due date while owed; 0 when not late. */
  late: number;
};

/** `treasurers` are the people with the Treasurer role; `day` is today (yyyy-mm-dd). */
export function dutyFor(
  event: PortalEvent,
  type: DocType,
  layer: EventLayer,
  treasurers: readonly number[],
  day: string,
): Duty {
  const plan = layer.plans.get(docKey(event.slug, type));
  const chairs = layer.chairs.get(event.slug) ?? [];
  // Events only on Drive (mostly past ones) owe nothing to anyone until someone gives a document out.
  const defaults = event.record ? (type === "bills" && treasurers.length > 0 ? treasurers : chairs) : [];
  const owners = plan?.assigneeId ? [plan.assigneeId] : [...defaults];
  const due = plan?.due ?? (event.date ? addDays(event.date, DUE_OFFSETS[type]) : null);
  const owed = event.missing.includes(type);
  const late = owed && due && due < day ? daysBetween(due, day) : 0;
  return { type, owners, assigned: Boolean(plan?.assigneeId), due, dueSet: Boolean(plan?.due), owed, late };
}

/** "3 days late", "Due today", "Due tomorrow", "Due 18 Oct". Null when there is no due date. */
export function dueText(due: string | null, late: number, day: string): string | null {
  if (late > 0) return `${plural(late, "day")} late`;
  if (!due) return null;
  const left = daysBetween(day, due);
  if (left === 0) return "Due today";
  if (left === 1) return "Due tomorrow";
  return `Due ${formatDate(due, due.slice(0, 4) === day.slice(0, 4))}`;
}

export type WorkItem = {
  key: string;
  /** owed: a document to file; changes: one to fix; review: one to approve; task: a one-off job. */
  kind: "owed" | "changes" | "review" | "task";
  title: string;
  /** The second line: when it's due, what the approver said, or when it was uploaded. */
  detail: string;
  late: number;
  due: string | null;
  href: string;
};

/** Late first, then changes asked, then reviews, then by due date. */
function rank(i: WorkItem) {
  if (i.late > 0) return 0;
  return { changes: 1, review: 2, owed: 3, task: 3 }[i.kind];
}

/** What this person owes, has to fix or should review, most urgent first. `tasks` are their open tasks. */
export function workFor(
  user: { id: number; role: Role },
  portal: Portal,
  tasks: readonly Task[],
  treasurers: readonly number[],
  day: string,
): WorkItem[] {
  const items: WorkItem[] = [];
  const reviewer = can(user.role, "review");
  const sameYear = (iso: string) => iso.slice(0, 4) === day.slice(0, 4);

  for (const e of portal.events) {
    for (const d of DOC_TYPES) {
      const title = `${e.name} ${d.label.toLowerCase()}`;
      const href = `/events/${e.slug}#doc-${d.key}`;
      if (e.missing.includes(d.key)) {
        const duty = dutyFor(e, d.key, portal.layer, treasurers, day);
        if (!duty.owners.includes(user.id)) continue;
        const changes = e.changes.includes(d.key);
        const note = changes ? portal.layer.reviews.get(docKey(e.slug, d.key))?.note : null;
        const when = dueText(duty.due, duty.late, day);
        items.push({
          key: `doc-${e.slug}-${d.key}`,
          kind: changes ? "changes" : "owed",
          title,
          detail:
            [changes ? `Changes asked${note ? `: ${note}` : ""}` : null, when].filter(Boolean).join(" · ") ||
            "No due date yet",
          late: duty.late,
          due: duty.due,
          href,
        });
      } else if (reviewer && e.waiting.includes(d.key)) {
        const at = portal.layer.uploads.get(docKey(e.slug, d.key));
        items.push({
          key: `review-${e.slug}-${d.key}`,
          kind: "review",
          title,
          detail: at ? `To review · uploaded ${formatDate(at, sameYear(at))}` : "To review",
          late: 0,
          due: null,
          href,
        });
      }
    }
  }

  const names = new Map(portal.events.map((e) => [e.slug, e.name]));
  for (const t of tasks) {
    const late = t.due && t.due < day ? daysBetween(t.due, day) : 0;
    const event = t.slug ? names.get(t.slug) : null;
    items.push({
      key: `task-${t.id}`,
      kind: "task",
      title: t.title,
      detail: [event, dueText(t.due, late, day)].filter(Boolean).join(" · ") || "One-off task",
      late,
      due: t.due,
      href: event ? `/events/${t.slug}#tasks` : "/",
    });
  }

  return items.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      b.late - a.late ||
      (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
      a.title.localeCompare(b.title),
  );
}
