"use server";

import { redirect } from "next/navigation";
import { AVENUES, DOC_TYPES, EVENTS, normalize } from "@/config/club";
import { NotAllowedError, requirePermission, requireUser } from "@/lib/auth";
import { canEditEvent, EventError, removeEvent, saveEvent, type EventDetails } from "@/lib/events";
import { readDay, readId, readText, readTime, typed } from "@/lib/form-input";
import { listPeople } from "@/lib/people";
import { getPortal, type Portal, type PortalEvent } from "@/lib/portal";
import {
  CHAIR_SEATS,
  NAME_MAX,
  TAGLINE_MAX,
  VENUE_MAX,
  type EventFormState,
  type EventFormValues,
} from "./event-fields";

const RELOAD = "Something went wrong. Reload the page and try again.";
/** Taken by the "New event" page's address. */
const RESERVED = new Set(["new"]);
/** Old names kept per event, besides those its Drive folders still use (those are always kept). */
const ALIAS_MAX = 20;

/**
 * The old names to keep after `event` is renamed to `newName`. A name one of
 * the event's Drive folders still goes by is never dropped, however often the
 * event is renamed, or those folders would show up as an event of their own.
 * Other old names are capped, keeping the latest.
 */
function keptAliases(event: PortalEvent, newName: string): string[] {
  const next = normalize(newName);
  const names = [...(event.record?.aliases ?? []), event.name];
  const unique = names.filter(
    (a, i) => normalize(a) !== next && names.findIndex((b) => normalize(b) === normalize(a)) === i,
  );
  const inUse = new Set(
    [...DOC_TYPES.flatMap((d) => event.docs[d.key].folders), ...event.working].map((f) => normalize(f.name)),
  );
  const needed = unique.filter((a) => inUse.has(normalize(a)));
  const spare = unique.filter((a) => !inUse.has(normalize(a)));
  const room = ALIAS_MAX - needed.length;
  return [...needed, ...(room > 0 ? spare.slice(-room) : [])];
}

function readValues(formData: FormData): EventFormValues {
  return {
    name: typed(formData.get("name"), 200),
    tagline: typed(formData.get("tagline"), 300),
    number: typed(formData.get("number"), 10),
    avenue: typed(formData.get("avenue"), 40),
    date: typed(formData.get("date"), 20),
    time: typed(formData.get("time"), 10),
    venue: typed(formData.get("venue"), 300),
    chairs: Array.from({ length: CHAIR_SEATS }, (_, i) => typed(formData.get(`chair${i}`), 12)),
    sdgs: readSdgs(formData),
  };
}

function readSdgs(formData: FormData): number[] {
  const goals = formData.getAll("sdg").map((v) => (typeof v === "string" && /^\d{1,2}$/.test(v) ? Number(v) : 0));
  return [...new Set(goals.filter((n) => n >= 1 && n <= 17))].sort((a, b) => a - b);
}

/** The details from the form, or what's wrong with them. */
async function readDetails(formData: FormData): Promise<EventDetails | string> {
  const name = readText(formData.get("name"), NAME_MAX);
  if (name === undefined) return `Keep the name to ${NAME_MAX} characters.`;
  if (!name || name.length < 2) return "Give the event a name.";
  const tagline = readText(formData.get("tagline"), TAGLINE_MAX);
  if (tagline === undefined) return `Keep the short description to ${TAGLINE_MAX} characters.`;

  const rawNumber = formData.get("number");
  let number: number | null = null;
  if (typeof rawNumber === "string" && rawNumber.trim() !== "") {
    if (!/^\d{1,3}$/.test(rawNumber.trim()) || Number(rawNumber) < 1) return "The event number is a whole number from 1 to 999.";
    number = Number(rawNumber);
  }

  const rawAvenue = formData.get("avenue");
  const avenue = AVENUES.find((a) => a.key === rawAvenue)?.key ?? null;
  if (rawAvenue && !avenue) return "Choose an avenue from the list.";
  const date = readDay(formData.get("date"));
  if (date === undefined) return "That date doesn't look right.";
  const time = readTime(formData.get("time"));
  if (time === undefined) return "That time doesn't look right.";
  const venue = readText(formData.get("venue"), VENUE_MAX);
  if (venue === undefined) return `Keep the venue to ${VENUE_MAX} characters.`;

  const active = new Set((await listPeople()).filter((p) => p.active).map((p) => p.id));
  const chairs: number[] = [];
  for (let seat = 0; seat < CHAIR_SEATS; seat++) {
    const raw = formData.get(`chair${seat}`);
    if (raw === null || raw === "") continue;
    const id = readId(raw);
    if (id === null || !active.has(id)) return "One of the chairpersons isn't in the people list any more. Reload the page.";
    if (!chairs.includes(id)) chairs.push(id);
  }

  return { name, tagline, number, avenue, date, time, venue, chairs, sdgs: readSdgs(formData) };
}

/**
 * Why `name` can't be used for the event `slug` (null when adding one), or
 * null when it can. A name must not lead Drive folders to another event.
 */
function nameProblem(portal: Portal, name: string, slug: string | null): string | null {
  const target = portal.slugFor(name);
  if (!target) return `“${name}” is the name of a Drive folder that isn't an event. Pick another name.`;
  if (target === slug) return null;
  if (RESERVED.has(target)) return "Pick another name.";
  const other = portal.events.find((e) => e.slug === target);
  if (other) return `There's already an event called ${other.name}.`;
  if (portal.layer.records.has(target) || (slug !== null && Object.hasOwn(EVENTS, target))) {
    return "Another event goes by that name. Pick another.";
  }
  return null;
}

export async function createEventAction(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const values = readValues(formData);
  let actorId: number;
  try {
    actorId = (await requirePermission("events")).id;
  } catch (e) {
    if (e instanceof NotAllowedError) return { error: "Only the President, the Vice President and the Secretary can add events.", values };
    throw e;
  }
  const details = await readDetails(formData);
  if (typeof details === "string") return { error: details, values };
  const portal = await getPortal();
  const problem = nameProblem(portal, details.name, null);
  if (problem) return { error: problem, values };
  const slug = portal.slugFor(details.name)!;
  try {
    await saveEvent({ slug, details, aliases: [], create: true }, actorId);
  } catch (e) {
    if (e instanceof EventError) return { error: e.message, values };
    throw e;
  }
  redirect(`/events/${slug}`);
}

/** Saves the details of an event. A rename keeps the old name, so the event's Drive folders still count. */
export async function updateEventAction(slug: string, _prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const values = readValues(formData);
  if (typeof slug !== "string") return { error: RELOAD, values };
  const user = await requireUser();
  const portal = await getPortal();
  const event = portal.events.find((e) => e.slug === slug);
  if (!event) return { error: "That event isn't in the portal any more. Reload the page.", values };
  if (!canEditEvent(user, slug, portal.layer)) {
    return { error: "Only the President, the Vice President, the Secretary and this event's chairpersons can edit it.", values };
  }
  const details = await readDetails(formData);
  if (typeof details === "string") return { error: details, values };
  const problem = nameProblem(portal, details.name, slug);
  if (problem) return { error: problem, values };

  await saveEvent({ slug, details, aliases: keptAliases(event, details.name), create: false }, user.id);
  redirect(`/events/${slug}`);
}

/** Removes an event added by mistake. Only one with no Drive folders, so no files are left without an event. */
export async function removeEventAction(slug: string): Promise<EventFormState> {
  if (typeof slug !== "string") return { error: RELOAD };
  let actorId: number;
  try {
    actorId = (await requirePermission("events")).id;
  } catch (e) {
    if (e instanceof NotAllowedError) return { error: "Only the President, the Vice President and the Secretary can remove events." };
    throw e;
  }
  const event = (await getPortal()).events.find((e) => e.slug === slug);
  if (!event?.record) return { error: "That event isn't one added on the site. Reload the page." };
  if (DOC_TYPES.some((d) => event.docs[d.key].folders.length > 0) || event.working.length > 0) {
    return { error: "This event has folders on Drive, so it stays. Rename it instead." };
  }
  await removeEvent(slug, event.name, actorId);
  redirect("/events");
}
