import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { describeActivity } from "@/lib/activity-text";
import { requireUser } from "@/lib/auth";
import { formatDate, timeAgo } from "@/lib/format";
import { healthChecks, type Check } from "@/lib/health";
import { displayName, listLocked, listPeople, recentActivity } from "@/lib/people";
import { can } from "@/lib/roles";
import { Card, DocMark, PageHeader, Section, Skeleton, cardClass } from "@/components/ui";
import { SignOutEveryoneForm, UnlockForm } from "./forms";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <>
      <PageHeader
        title="Admin"
        description="For whoever looks after the portal: whether every part is working, what people did, and who is locked out."
      />
      <Suspense fallback={<AdminSkeleton />}>
        <Admin />
      </Suspense>
    </>
  );
}

/** Everything the page shows, and the time it was read. */
async function loadAdmin() {
  const now = Date.now();
  const [health, locked, activity, people] = await Promise.all([healthChecks(now), listLocked(), recentActivity(100), listPeople()]);
  return { now, health, locked, activity, people };
}

const CODE = "block rounded-xl bg-surface-2 px-3 py-2 font-mono text-[13px] text-fg [overflow-wrap:anywhere]";

async function Admin() {
  await connection();
  const user = await requireUser();
  if (!can(user.role, "admin")) {
    return (
      <Card className="max-w-2xl p-5 text-sm text-fg-muted sm:p-6">
        Only System admins can open this page. The President manages people and the Drive from People and Setup.
      </Card>
    );
  }

  const { now, health, locked, activity, people } = await loadAdmin();
  const names = new Map(people.map((p) => [p.email, displayName(p)]));
  const nameOf = (email: string) => names.get(email.toLowerCase()) ?? displayName({ name: null, email });
  const problems = health.checks.filter((c) => !c.ok).length;

  return (
    <div className="space-y-12">
      <div className="grid grid-cols-1 gap-x-4 gap-y-12 xl:grid-cols-2">
        <Section title="Health" note={problems === 0 ? "All working" : `${problems} to look at`}>
          <Card className="p-5 sm:p-6">
            <ul className="divide-y divide-edge">
              {health.checks.map((c) => (
                <CheckRow key={c.label} check={c} />
              ))}
            </ul>
            <div className="mt-5 border-t border-edge pt-5">
              <p className="mb-2 text-sm leading-relaxed text-fg-muted">
                In Google Cloud, the OAuth client&rsquo;s <span className="text-fg">Authorised redirect URIs</span> must list exactly
                these:
              </p>
              <ul className="space-y-1.5">
                {health.redirectUris.map((uri) => (
                  <li key={uri}>
                    <code className={CODE}>{uri}</code>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </Section>

        <div className="min-w-0 space-y-12">
          <Section title="Locked out" note={locked.length > 0 ? `${locked.length} now` : undefined}>
            <Card className="p-5 sm:p-6">
              {locked.length === 0 ? (
                <p className="text-sm text-fg-muted">No one is locked out. After 5 wrong passwords in a row, an address waits 15 minutes.</p>
              ) : (
                <ul className="divide-y divide-edge">
                  {locked.map((l) => {
                    const name = l.name?.trim() || nameOf(l.email);
                    return (
                      <li key={l.email} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-fg">{name}</p>
                          <p className="truncate text-xs text-fg-faint">{l.email}</p>
                          <p className="mt-1 text-xs text-flame-400">{minutesLeft(l.lockedUntil, now)}</p>
                        </div>
                        <UnlockForm email={l.email} name={name} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </Section>

          <Section title="Sign out everyone">
            <Card className="p-5 sm:p-6">
              <p className="mb-4 text-sm leading-relaxed text-fg-muted">
                If a password may have leaked, or a phone with the portal open was lost, end every session at once. People sign
                in again with Google or their password; nothing else changes.
              </p>
              <SignOutEveryoneForm />
            </Card>
          </Section>
        </div>
      </div>

      <Section title="Activity" note={activity.length > 0 ? `Last ${activity.length}` : undefined}>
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

/** "Can try again in 12 minutes": locks last 15 minutes, so a date would say nothing. */
function minutesLeft(lockedUntil: string, now: number): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(lockedUntil) - now) / 60_000));
  return `Can try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

/** A gold tick when the part works, a flame ring when it needs a look. */
function CheckRow({ check: c }: { check: Check }) {
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className="mt-0.5 shrink-0">
        <DocMark state={c.ok ? "filed" : "missing"} size="sm" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="text-sm font-semibold text-fg">{c.label}</span>
          <span className={`text-sm [overflow-wrap:anywhere] ${c.ok ? "text-fg-muted" : "font-semibold text-flame-400"}`}>{c.value}</span>
        </p>
        {c.detail && <p className="mt-0.5 text-xs leading-relaxed text-fg-faint [overflow-wrap:anywhere]">{c.detail}</p>}
      </div>
    </li>
  );
}

function AdminSkeleton() {
  return (
    <div aria-busy className="space-y-12">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Skeleton className="h-[28rem] rounded-[var(--radius-card)]" />
        <Skeleton className="h-72 rounded-[var(--radius-card)]" />
      </div>
      <Skeleton className="h-[32rem] rounded-[var(--radius-card)]" />
    </div>
  );
}
