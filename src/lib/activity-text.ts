/**
 * One activity-log entry in plain words: "Jenni changed Vibin’s role to
 * Treasurer". Used by the People page and the Admin page. Pure: no database.
 */
import { EVENTS } from "@/config/club";
import type { Activity } from "@/lib/people";
import { isRole, ROLES } from "@/lib/roles";

const roleLabel = (key: string) => (isRole(key) ? ROLES[key].label : key);
const possessive = (name: string) => `${name}’s`;
const eventName = (slug: string) => (Object.hasOwn(EVENTS, slug) ? EVENTS[slug].name : slug);

/** `nameOf` turns an e-mail in the log into the person's name. */
export function describeActivity(a: Activity, nameOf: (email: string) => string): string {
  const who = a.who ?? "The portal";
  const d = a.detail ?? "";
  switch (a.action) {
    case "sign-in":
      return d === "google" ? `${who} signed in with Google` : `${who} signed in with their password`;
    case "password.change":
      return `${who} set a new password`;
    case "password.reset-google":
      return `${who} reset their password with Google`;
    case "people.import":
      return d ? `Imported ${d}` : "Imported the people list";
    case "people.add": {
      const m = /^(.+) as (\w+)$/.exec(d);
      return m ? `${who} added ${nameOf(m[1])} as ${roleLabel(m[2])}` : `${who} added ${d}`;
    }
    case "people.role": {
      const m = /^(.+): (\w+) → (\w+)$/.exec(d);
      return m ? `${who} changed ${possessive(nameOf(m[1]))} role to ${roleLabel(m[3])}` : `${who} changed a role`;
    }
    case "people.position": {
      const i = d.indexOf(": ");
      if (i < 0) return `${who} changed a position`;
      const person = possessive(nameOf(d.slice(0, i)));
      const position = d.slice(i + 2);
      return position === "none" ? `${who} cleared ${person} position` : `${who} set ${person} position to ${position}`;
    }
    case "people.reset":
      return `${who} cleared ${possessive(nameOf(d))} password`;
    case "people.remove":
      return `${who} removed ${nameOf(d)}`;
    case "people.restore":
      return `${who} restored ${nameOf(d)}`;
    case "people.unlock":
      return `${who} unlocked ${nameOf(d)} after too many wrong passwords`;
    case "admin.sign-out-all":
      return `${who} signed everyone else out`;
    case "event.no-bills":
      return `${who} marked ${eventName(d)} as having no bills`;
    case "event.bills-needed":
      return `${who} said ${eventName(d)} needs bills again`;
    case "event.add":
      return `${who} added the event ${d}`;
    case "event.edit":
      return `${who} edited ${d}`;
    case "event.remove":
      return `${who} removed the event ${d}`;
    case "doc.plan":
      return `${who} set who owes ${d}`;
    case "review.approved":
      return `${who} approved ${d}`;
    case "review.changes":
      return `${who} asked for changes to ${d}`;
    case "task.add":
      return `${who} added the task “${d}”`;
    case "task.done":
      return `${who} finished “${d}”`;
    case "task.reopen":
      return `${who} reopened “${d}”`;
    case "task.remove":
      return `${who} removed the task “${d}”`;
    case "report.start":
      return `${who} started writing the ${d} report`;
    case "upload":
      return d ? `${who} uploaded ${d}` : `${who} uploaded a document`;
    case "setup.connect":
      return `${who} connected Google Drive`;
    case "setup.disconnect":
      return `${who} disconnected Google Drive`;
    case "setup.folder":
      return `${who} changed the club folder`;
    case "setup.sync":
      return d ? `${who} synced the Drive (${d})` : `${who} synced the Drive`;
    case "setup.sync-failed":
      return `The daily Drive sync failed: ${d}`;
    default:
      return d ? `${who}: ${a.action} (${d})` : `${who}: ${a.action}`;
  }
}
