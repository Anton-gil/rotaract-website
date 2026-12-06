import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ChevronRight, Settings2, ShieldCheck, Users } from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { requireUser } from "@/lib/auth";
import { PASSWORD_MIN } from "@/lib/password";
import { can, ROLES } from "@/lib/roles";
import { Card, DocMark, PageHeader, Section, Skeleton, cardClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Avatar } from "./avatar";
import { NameForm, PasswordForm, SignOutOthersForm } from "./forms";

export const metadata: Metadata = { title: "Account" };

const NAME_MAX = 80;

export default function AccountPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  const user = await requireUser();
  const role = ROLES[user.role].label;
  const admin = [
    can(user.role, "people") && {
      href: "/people",
      label: "People",
      note: "Add people, set roles and reset passwords",
      icon: Users,
    },
    can(user.role, "setup") && {
      href: "/setup",
      label: "Setup",
      note: "Connect Google Drive and sync the club folder",
      icon: Settings2,
    },
    can(user.role, "admin") && {
      href: "/admin",
      label: "Admin",
      note: "Health checks, the activity log and locked accounts",
      icon: ShieldCheck,
    },
  ].filter((x) => x !== false);

  return (
    <>
      <PageHeader eyebrow={user.position ? `${role} · ${user.position}` : role} title={user.name ?? "Your account"} />

      <div className="grid grid-cols-1 gap-10 xl:grid-cols-2 xl:gap-x-10">
        <div className="min-w-0 space-y-10">
          <Section title="Profile">
            <Card className="p-5 sm:p-6">
              <div className="flex min-w-0 items-center gap-4">
                <Avatar name={user.displayName} size="lg" />
                <div className="min-w-0">
                  <p className="truncate font-display text-3xl font-bold uppercase leading-none text-fg">{user.displayName}</p>
                  <p className="mt-1.5 truncate text-sm text-fg-muted">{role}</p>
                </div>
              </div>

              <dl className="mt-5 divide-y divide-edge border-y border-edge">
                <Row label="E-mail" value={user.email} />
                <Row label="Role" value={role} />
                <Row label="Position" value={user.position ?? <span className="font-normal text-fg-faint">None</span>} />
              </dl>

              {user.googleLinked ? (
                <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-fg">
                  <DocMark state="filed" size="sm" />
                  Google sign-in linked
                </p>
              ) : (
                <p className="mt-4 text-sm leading-relaxed text-fg-muted">
                  You haven&rsquo;t used Google sign-in yet. Sign in with Google using this address and it opens this same account.
                </p>
              )}

              <div className="mt-6 border-t border-edge pt-5">
                <NameForm name={user.name ?? ""} max={NAME_MAX} />
              </div>
            </Card>
          </Section>

          {admin.length > 0 && (
            <Section title="Club admin">
              <ul className={`${cardClass()} space-y-1 p-2`}>
                {admin.map(({ href, label, note, icon: Icon }) => (
                  <li key={href}>
                    <Link href={href} className="group flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-surface-2">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-gold-400 group-hover:bg-surface-3">
                        <Icon aria-hidden strokeWidth={1.8} className="size-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-fg">{label}</span>
                        <span className="block truncate text-xs text-fg-faint">{note}</span>
                      </span>
                      <span className="grid size-8 shrink-0 place-items-center rounded-full border border-edge-strong text-fg-muted group-hover:border-gold-400 group-hover:text-gold-300">
                        <ChevronRight aria-hidden strokeWidth={2} className="size-4" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <div className="min-w-0 space-y-10">
          <Section title="Password">
            <Card className="p-5 sm:p-6">
              <p className="mb-5 text-sm leading-relaxed text-fg-muted">
                Changing your password signs you out on your other devices. Google sign-in keeps working.
              </p>
              <PasswordForm email={user.email} min={PASSWORD_MIN} />
            </Card>
          </Section>

          <Section title="Signing out">
            <Card className="space-y-6 p-5 sm:p-6">
              <div>
                <p className="mb-3 text-sm leading-relaxed text-fg-muted">
                  Signed in on a phone or computer you no longer use? This signs you out everywhere except here.
                </p>
                <SignOutOthersForm />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-5">
                <p className="text-sm text-fg-muted">Sign out on this device.</p>
                <form action={signOutAction}>
                  <SubmitButton variant="secondary" busy="Signing out…">
                    Sign out
                  </SubmitButton>
                </form>
              </div>
            </Card>
          </Section>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="shrink-0 text-sm text-fg-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right text-sm font-semibold text-fg">{value}</dd>
    </div>
  );
}

function AccountSkeleton() {
  return (
    <div aria-busy>
      <Skeleton className="mb-2 h-4 w-28 rounded-full" />
      <Skeleton className="mb-8 h-12 w-72 max-w-full rounded-full" />
      <div className="grid grid-cols-1 gap-10 xl:grid-cols-2 xl:gap-x-10">
        <Skeleton className="h-[26rem] rounded-[var(--radius-card)]" />
        <Skeleton className="h-[26rem] rounded-[var(--radius-card)]" />
      </div>
    </div>
  );
}
