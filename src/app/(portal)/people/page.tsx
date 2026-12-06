import type { Metadata } from "next";
import { Suspense } from "react";
import { CLUB } from "@/config/club";
import { describeActivity } from "@/lib/activity-text";
import { requireUser } from "@/lib/auth";
import { formatDate, formatNumber, plural, timeAgo } from "@/lib/format";
import { displayName, listPeople, recentActivity, type Person } from "@/lib/people";
import { can, ROLE_KEYS, ROLES } from "@/lib/roles";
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
  const own = active.filter((p) => !p.needsPassword).length;
  const waiting = active.length - own;
  const removed = people.length - active.length;
  const names = new Map(people.map((p) => [p.email.toLowerCase(), displayName(p)]));
  const nameOf = (email: string) => names.get(email.toLowerCase()) ?? displayName({ name: null, email });

  const figures = [
    { label: "People with access", value: active.length, risk: false },
    { label: "Set up with their own password", value: own, risk: false },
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
            Everyone signs in with Google the first time, then chooses a password for signing in with their e-mail.
            {removed > 0 && ` ${plural(removed, "removed account")} kept for the record.`}
          </p>
        </Card>

        <Card className="p-5 sm:p-6">
          <h2 className="text-base font-semibold text-fg">Add a person</h2>
          <p className="mb-5 mt-1 text-sm leading-relaxed text-fg-muted">
            Their first sign-in is with Google on this address; then they choose a password. Both open the same account.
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
                <p className="min-w-0 text-sm text-fg [overflow-wrap:anywhere]">{describeActivity(a, nameOf)}</p>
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
          pinned={p.pinned}
          hasPassword={!p.needsPassword}
          roles={ROLE_OPTIONS}
        />
      </div>
    </li>
  );
}

/** A gold tick for people on their own password, a flame ring for those still to sign in. */
function PersonStatus({ person: p, now }: { person: Person; now: number }) {
  if (!p.active) return <p className="mt-2 text-xs font-medium text-fg-faint">Removed</p>;
  if (!p.needsPassword) {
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
      <span className="min-w-0">
        {p.lastSignInAt ? "Password cleared: signs in with Google next, then picks a new one" : "Hasn’t signed in yet"}
      </span>
    </p>
  );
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
