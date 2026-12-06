import type { Metadata } from "next";
import { Suspense } from "react";
import { CLUB, EVENTS } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { formatDate, formatNumber, plural, timeAgo } from "@/lib/format";
import { displayName, listPeople, recentActivity, type Activity, type Person } from "@/lib/people";
import { can, isRole, ROLE_KEYS, ROLES } from "@/lib/roles";
import { Card, DocMark, PageHeader, Section, Skeleton, cardClass } from "@/components/ui";
import { Avatar } from "../account/avatar";
import { AddPersonForm, PersonControls, type RoleOption } from "./forms";

export const metadata: Metadata = { title: "People" };

const ROLE_OPTIONS: RoleOption[] = ROLE_KEYS.map((key) => ({ key, label: ROLES[key].label }));

export default function PeoplePage() {
  return (
    <>
      <PageHeader
        title="People"
        description="Who can sign in to the portal and what they can do. Every change is logged under Recent activity."
      />
      <Suspense fallback={<PeopleSkeleton />}>
        <People />
      </Suspense>
    </>
  );
}

/** The list, the log and the time they were read. */
async function loadPeople() {
  const [people, activity] = await Promise.all([listPeople(), recentActivity(25)]);
  return { people, activity, now: Date.now() };
}

async function People() {
  const user = await requireUser();
  if (!can(user.role, "people")) {
    return (
      <Card className="p-6">
        <p className="text-sm text-fg-muted">Only the President and the System admin can manage people.</p>
      </Card>
    );
  }

  const { people, activity, now } = await loadPeople();
  const active = people.filter((p) => p.active);
  const own = active.filter((p) => !p.mustChangePassword).length;
  const waiting = active.length - own;
  const removed = people.length - active.length;
  const names = new Map(people.map((p) => [p.email.toLowerCase(), displayName(p)]));
  const nameOf = (email: string) => names.get(email.toLowerCase()) ?? displayName({ name: null, email });

  const figures = [
    { label: "People with access", value: active.length, risk: false },
    { label: "Signed in with their own password", value: own, risk: false },
    { label: "Yet to sign in", value: waiting, risk: waiting > 0 },
  ];

  return (
    <div className="space-y-12">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <dl className="grid grid-cols-3 gap-4">
            {figures.map((f) => (
              <div key={f.label} className="flex min-w-0 flex-col-reverse justify-end gap-1.5">
                <dt className="text-xs leading-snug text-fg-muted">{f.label}</dt>
                <dd
                  className={`tabular font-display text-5xl font-bold leading-none sm:text-6xl ${f.risk ? "text-flame-500" : "text-fg"}`}
                >
                  {formatNumber(f.value)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-xs leading-relaxed text-fg-faint">
            Everyone starts on the club&rsquo;s starting password and must choose their own at their first sign-in, with
            the password or with Google.
            {removed > 0 && ` ${plural(removed, "removed account")} kept for the record.`}
          </p>
        </Card>

        <Card className="p-5 sm:p-6">
          <h2 className="text-base font-semibold text-fg">Add a person</h2>
          <p className="mb-5 mt-1 text-sm leading-relaxed text-fg-muted">
            They sign in with this address, using a password or Google. Both open the same account.
          </p>
          <AddPersonForm domain={CLUB.emailDomain} roles={ROLE_OPTIONS} />
          <details className="mt-6 border-t border-edge pt-4">
            <summary className="cursor-pointer text-sm font-semibold text-gold-300">What each role can do</summary>
            <dl className="mt-3 space-y-2">
              {ROLE_OPTIONS.map((r) => (
                <div key={r.key} className="text-sm">
                  <dt className="inline font-semibold text-fg">{r.label}: </dt>
                  <dd className="inline text-fg-muted">{ROLES[r.key].note}</dd>
                </div>
              ))}
            </dl>
          </details>
        </Card>
      </div>

      <Section title="Everyone" note={plural(people.length, "account")}>
        {people.length === 0 ? (
          <Card className="p-6">
            <p className="text-sm text-fg-muted">No one yet. Add the first person above.</p>
          </Card>
        ) : (
          <ul className={`${cardClass()} divide-y divide-edge px-5 sm:px-6`}>
            {people.map((p) => (
              <PersonRow key={p.id} person={p} self={p.id === user.id} now={now} />
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recent activity" note={activity.length > 0 ? `Last ${activity.length}` : undefined}>
        {activity.length === 0 ? (
          <Card className="p-6">
            <p className="text-sm text-fg-muted">Nothing yet.</p>
          </Card>
        ) : (
          <ol className={`${cardClass()} divide-y divide-edge px-5 sm:px-6`}>
            {activity.map((a) => (
              <li key={a.id} className="flex items-baseline justify-between gap-4 py-3">
                <p className="min-w-0 text-sm text-fg [overflow-wrap:anywhere]">{describe(a, nameOf)}</p>
                <time dateTime={a.at} title={formatDate(a.at)} className="tabular shrink-0 text-xs text-fg-faint">
                  {timeAgo(a.at, now)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}

function PersonRow({ person: p, self, now }: { person: Person; self: boolean; now: number }) {
  const name = displayName(p);
  return (
    <li className="py-5 xl:grid xl:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] xl:gap-8">
      <div className={`flex min-w-0 items-start gap-3 ${p.active ? "" : "opacity-60"}`}>
        <Avatar name={name} faint={!p.active} />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="truncate font-semibold text-fg">{name}</span>
            {!p.name && <span className="shrink-0 text-xs text-fg-faint">No name yet</span>}
            {self && <span className="shrink-0 text-xs font-semibold text-gold-300">You</span>}
          </p>
          <p className="truncate text-xs text-fg-faint" title={p.email}>
            {p.email}
          </p>
          <PersonStatus person={p} now={now} />
          <p className="mt-1 text-xs text-fg-faint">{p.googleLinked ? "Google sign-in linked" : "No Google sign-in yet"}</p>
        </div>
      </div>
      <div className="mt-4 min-w-0 sm:pl-[3.75rem] xl:mt-0 xl:pl-0">
        <PersonControls
          id={p.id}
          name={name}
          role={p.role}
          position={p.position}
          active={p.active}
          self={self}
          roles={ROLE_OPTIONS}
        />
      </div>
    </li>
  );
}

/** A gold tick for people on their own password, a flame ring for those still to sign in. */
function PersonStatus({ person: p, now }: { person: Person; now: number }) {
  if (!p.active) return <p className="mt-2 text-xs font-medium text-fg-faint">Removed</p>;
  if (!p.mustChangePassword) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-gold-300">
        <DocMark state="filed" size="sm" />
        <span className="min-w-0">
          Own password{p.lastSignInAt && ` · last signed in ${timeAgo(p.lastSignInAt, now)}`}
        </span>
      </p>
    );
  }
  return (
    <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-flame-400">
      <DocMark state="missing" size="sm" />
      <span className="min-w-0">{p.lastSignInAt ? "Must choose a new password at next sign-in" : "Hasn’t signed in yet"}</span>
    </p>
  );
}

// ---------------------------------------------------------------- activity

const roleLabel = (key: string) => (isRole(key) ? ROLES[key].label : key);
const possessive = (name: string) => `${name}’s`;
const eventName = (slug: string) => (Object.hasOwn(EVENTS, slug) ? EVENTS[slug].name : slug);

/** One line of the log in plain words: "Jenni changed Vibin’s role to Treasurer". */
function describe(a: Activity, nameOf: (email: string) => string): string {
  const who = a.who ?? "The portal";
  const d = a.detail ?? "";
  switch (a.action) {
    case "sign-in":
      return d === "google" ? `${who} signed in with Google` : `${who} signed in with their password`;
    case "password.change":
      return `${who} changed their password`;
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
      return `${who} reset ${possessive(nameOf(d))} password`;
    case "people.remove":
      return `${who} removed ${nameOf(d)}`;
    case "people.restore":
      return `${who} restored ${nameOf(d)}`;
    case "event.no-bills":
      return `${who} marked ${eventName(d)} as having no bills`;
    case "event.bills-needed":
      return `${who} said ${eventName(d)} needs bills again`;
    case "upload":
      return d ? `${who} uploaded ${d}` : `${who} uploaded a document`;
    default:
      return d ? `${who}: ${a.action} (${d})` : `${who}: ${a.action}`;
  }
}

function PeopleSkeleton() {
  return (
    <div aria-busy className="space-y-12">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Skeleton className="h-48 rounded-[var(--radius-card)]" />
        <Skeleton className="h-72 rounded-[var(--radius-card)]" />
      </div>
      <Skeleton className="h-[32rem] rounded-[var(--radius-card)]" />
    </div>
  );
}
