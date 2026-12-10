"use server";

import { refresh } from "next/cache";
import { DOC_TYPES, REVIEWED_DOCS, type DocType } from "@/config/club";
import { NotAllowedError, requirePermission, requireUser, type SessionUser } from "@/lib/auth";
import { addReview, addTask, canEditEvent, getTask, removeTask, setDocPlan, setTaskDone } from "@/lib/events";
import { setNoBills } from "@/lib/event-settings";
import { readDay, readId, readText } from "@/lib/form-input";
import { formatDate } from "@/lib/format";
import { displayName, listPeople } from "@/lib/people";
import { getPortal, type Portal, type PortalEvent } from "@/lib/portal";
import type { FormState } from "../../account/form-bits";
import { NOTE_MAX, TASK_MAX } from "../event-fields";

const RELOAD = "Something went wrong. Reload the page and try again.";
const EDITORS_ONLY = "Only the President, the Vice President, the Secretary and this event's chairpersons can change this.";

const labelOf = (type: DocType) => DOC_TYPES.find((d) => d.key === type)!.label.toLowerCase();
const isDocType = (v: unknown): v is DocType => DOC_TYPES.some((d) => d.key === v);

/** The signed-in person, the portal and the event, or a message when the event is gone. */
async function load(slug: unknown): Promise<{ user: SessionUser; portal: Portal; event: PortalEvent } | { error: string }> {
  if (typeof slug !== "string") return { error: RELOAD };
  const [user, portal] = await Promise.all([requireUser(), getPortal()]);
  const event = portal.events.find((e) => e.slug === slug);
  return event ? { user, portal, event } : { error: "That event isn't in the portal any more. Reload the page." };
}

/** An active person's id and name from a field, null for "nobody / the default", or undefined when it can't be right. */
async function readPerson(value: FormDataEntryValue | null): Promise<{ id: number; name: string } | null | undefined> {
  if (value === null || value === "") return null;
  const id = readId(value);
  const person = id === null ? undefined : (await listPeople()).find((p) => p.id === id && p.active);
  return person ? { id: person.id, name: displayName(person) } : undefined;
}

/**
 * Who owes one document and by when, and whether the event needs it at all.
 * Empty fields go back to the defaults: the chairpersons (the Treasurer for
 * bills), and a due date counted from the event date.
 */
export async function saveDocPlanAction(slug: string, type: DocType, _prev: FormState, formData: FormData): Promise<FormState> {
  if (!isDocType(type)) return { error: RELOAD };
  const loaded = await load(slug);
  if ("error" in loaded) return loaded;
  const { user, portal, event } = loaded;
  if (!canEditEvent(user, event.slug, portal.layer)) return { error: EDITORS_ONLY };

  const person = await readPerson(formData.get("assignee"));
  if (person === undefined) return { error: "That person isn't in the people list any more. Reload the page." };
  const due = readDay(formData.get("due"));
  if (due === undefined) return { error: "That date doesn't look right." };
  // Bills have their own switch, for the Treasurer; documents the event never needed have nothing to mark.
  const notNeeded = type !== "bills" && event.asked.includes(type) && formData.get("notNeeded") === "on";

  const what = `the ${event.name} ${labelOf(type)}`;
  const detail = notNeeded
    ? `${what}: not needed`
    : `${what}: ${person ? person.name : "the default"}${due ? `, due ${formatDate(due)}` : ""}`;
  await setDocPlan(event.slug, type, { assigneeId: person?.id ?? null, due, notNeeded }, user.id, detail);
  refresh();
  return { ok: notNeeded ? "Saved. This event doesn't need it now." : "Saved." };
}

/** Approve a filed document, or send it back with a note. President, faculty coordinator and System admin only. */
export async function reviewDocAction(slug: string, type: DocType, _prev: FormState, formData: FormData): Promise<FormState> {
  if (!isDocType(type) || !REVIEWED_DOCS.includes(type)) return { error: RELOAD };
  let user: SessionUser;
  try {
    user = await requirePermission("review");
  } catch (e) {
    if (e instanceof NotAllowedError) return { error: "Only the President, the Vice President and the faculty coordinator review documents." };
    throw e;
  }
  const loaded = await load(slug);
  if ("error" in loaded) return loaded;
  const { event } = loaded;
  if (event.docs[type].files.length === 0) return { error: "There's nothing filed to review yet." };

  const decision = formData.get("decision");
  if (decision !== "approved" && decision !== "changes") return { error: RELOAD };
  const note = readText(formData.get("note"), NOTE_MAX);
  if (note === undefined) return { error: `Keep the note to ${NOTE_MAX} characters.` };
  if (decision === "changes" && !note) return { error: "Say what needs to change." };

  await addReview(event.slug, type, decision, decision === "changes" ? note : null, user.id, `the ${event.name} ${labelOf(type)}`);
  refresh();
  return { ok: decision === "approved" ? "Approved." : "Sent back with your note. It shows as owed until a new file is uploaded." };
}

/**
 * Tasks on an event, by the hidden "intent" field: add (editors), done and
 * reopen (the person it's for, or editors), remove (editors).
 */
export async function taskAction(slug: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const loaded = await load(slug);
  if ("error" in loaded) return loaded;
  const { user, portal, event } = loaded;
  const editor = canEditEvent(user, event.slug, portal.layer);
  const intent = formData.get("intent");

  if (intent === "add") {
    if (!editor) return { error: EDITORS_ONLY };
    const title = readText(formData.get("title"), TASK_MAX);
    if (title === undefined) return { error: `Keep the task to ${TASK_MAX} characters.` };
    if (!title) return { error: "Say what needs doing." };
    const person = await readPerson(formData.get("assignee"));
    if (person === undefined) return { error: "That person isn't in the people list any more. Reload the page." };
    const due = readDay(formData.get("due"));
    if (due === undefined) return { error: "That date doesn't look right." };
    await addTask({ slug: event.slug, title, assigneeId: person?.id ?? null, due }, user.id);
    refresh();
    return { ok: person ? `Added, for ${person.name}.` : "Added." };
  }

  const id = readId(formData.get("id"));
  const task = id === null ? null : await getTask(id);
  if (!task || task.slug !== event.slug) return { error: "That task is gone. Reload the page." };
  switch (intent) {
    case "done":
    case "reopen":
      if (!editor && task.assigneeId !== user.id) return { error: "Only the person it's for, or the event's organisers, can tick it off." };
      await setTaskDone(task, intent === "done", user.id);
      break;
    case "remove":
      if (!editor) return { error: EDITORS_ONLY };
      await removeTask(task, user.id);
      break;
    default:
      return { error: RELOAD };
  }
  refresh();
  return {};
}

/** Marks an event as having no bills (or needing them again). Treasurer, President and System admin only. */
export async function setNoBillsAction(slug: string, noBills: boolean): Promise<{ error?: string }> {
  if (typeof slug !== "string" || typeof noBills !== "boolean") return { error: "Something went wrong. Reload and try again." };
  let userId: number;
  try {
    userId = (await requirePermission("bills")).id;
  } catch (e) {
    if (e instanceof NotAllowedError) return { error: "Only the Treasurer and the President can change this." };
    throw e;
  }
  const event = (await getPortal()).events.find((e) => e.slug === slug);
  if (!event?.billsAsked) return { error: "That event doesn't track bills." };
  await setNoBills(slug, noBills, userId);
  refresh();
  return {};
}
