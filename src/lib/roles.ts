/**
 * Who can do what. Safe to import from client components: no server code here.
 *
 * A role is an access level. A position ("Director – Club Service") is a
 * free-text title the President sets separately; it does not change access.
 */

export const ROLES = {
  admin: { label: "System admin", note: "Everything, plus the Admin page: health checks, the full activity log and locked accounts" },
  president: { label: "President", note: "Everything, including people and setup" },
  vicepresident: {
    label: "Vice President",
    note: "Uploads documents, adds and edits events, says who owes what by when, approves documents or asks for changes",
  },
  secretary: { label: "Secretary", note: "Uploads documents, adds and edits events, says who owes what by when" },
  treasurer: { label: "Treasurer", note: "Uploads documents and bills, decides when an event has no bills" },
  director: { label: "Director", note: "Sees everything and uploads documents" },
  ob: { label: "Office bearer", note: "Sees everything and uploads documents" },
  faculty: { label: "Faculty coordinator", note: "Uploads documents, approves them or asks for changes" },
} as const;

export type Role = keyof typeof ROLES;

export const ROLE_KEYS = Object.keys(ROLES) as Role[];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && value in ROLES;
}

export type Permission =
  /** add and remove people, change roles, reset passwords */
  | "people"
  /** connect Google Drive, choose the folder, sync */
  | "setup"
  /** switch "No bills for this event" on or off, and upload bills */
  | "bills"
  /** upload reports, posters, attendance, feedback and photos */
  | "upload"
  /**
   * add events, edit any event, say who owes each document by when, add tasks.
   * An event's chairpersons can do this for their own event without it.
   */
  | "events"
  /** approve a filed document, or ask for changes */
  | "review"
  /** the Admin page: health checks, the full activity log, unlocking accounts, signing everyone out */
  | "admin";

const CLUB_LEAD: Permission[] = ["people", "setup", "bills", "upload", "events", "review"];

const PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: [...CLUB_LEAD, "admin"],
  president: CLUB_LEAD,
  vicepresident: ["upload", "events", "review"],
  treasurer: ["bills", "upload"],
  secretary: ["upload", "events"],
  director: ["upload"],
  ob: ["upload"],
  faculty: ["upload", "review"],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}

/** Roles that can manage people; at least one active person must keep one of these. */
export const MANAGER_ROLES: readonly Role[] = ROLE_KEYS.filter((r) => can(r, "people"));
