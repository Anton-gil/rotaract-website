import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { LogOut, Search } from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { CLUB } from "@/config/club";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { can, ROLES } from "@/lib/roles";
import { SideNav, SideNavLinks, TabBar, TabBarLinks } from "@/components/nav";
import { SourcePill, SourcePillSkeleton } from "@/components/source-pill";
import { IconButton } from "@/components/ui";
import { Avatar } from "./account/avatar";

/*
 * The portal's chrome: the side nav on desktop, the header and floating tab
 * bar on phones. Anything that reads the session sits in its own Suspense
 * boundary, so the rest of the layout and the page don't wait for it.
 */

function Emblem({ size }: { size: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full border-2 border-gold-400/70 p-0.5">
      <Image src="/brand/emblem.png" alt="" width={size} height={size} priority className="rounded-full" />
    </span>
  );
}

function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-display font-bold uppercase tracking-[0.08em] text-gold-400 ${className}`}>{CLUB.shortName}</span>;
}

/** The side nav, with People, Setup and Admin for those allowed to open them. */
async function SideNavForUser() {
  const user = await getCurrentUser();
  return (
    <SideNav
      people={user ? can(user.role, "people") : false}
      setup={user ? can(user.role, "setup") : false}
      admin={user ? can(user.role, "admin") : false}
    />
  );
}

/**
 * Who is signed in, at the foot of the side nav: links to Account, with a
 * round sign-out button. Uses requireUser, so a stale session goes to the
 * sign-in page and someone who has not chosen a password yet goes to /welcome.
 */
async function UserBlock() {
  const user = await requireUser();
  return (
    <div className="flex items-center gap-2">
      <Link
        href="/account"
        title="Your account"
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-full py-1 pl-1 pr-3 transition-colors hover:bg-surface-2"
      >
        <Avatar name={user.displayName} size="sm" />
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-sm font-semibold text-fg group-hover:text-gold-300">{user.displayName}</span>
          <span className="block truncate text-xs text-fg-faint">{user.position ?? ROLES[user.role].label}</span>
        </span>
      </Link>
      <form action={signOutAction}>
        <button
          type="submit"
          aria-label="Sign out"
          title="Sign out"
          className="grid size-9 shrink-0 place-items-center rounded-full border border-edge-strong bg-surface text-fg-muted transition-colors hover:border-gold-400 hover:text-gold-300"
        >
          <LogOut aria-hidden strokeWidth={2} className="size-4" />
        </button>
      </form>
    </div>
  );
}

function UserBlockSkeleton() {
  return (
    <div aria-hidden className="flex items-center gap-3 py-1 pl-1">
      <span className="size-10 shrink-0 rounded-full bg-surface-2" />
      <span className="flex-1 space-y-1.5">
        <span className="block h-3.5 w-28 rounded-full bg-surface-2" />
        <span className="block h-3 w-20 rounded-full bg-surface-2" />
      </span>
    </div>
  );
}

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="hidden h-dvh flex-col border-r border-edge bg-bg/60 lg:sticky lg:top-0 lg:flex">
          <Link href="/" className="flex items-center gap-3 px-6 pb-4 pt-6">
            <Emblem size={44} />
            <span className="min-w-0 leading-tight">
              <Wordmark className="block text-2xl" />
              <span className="block truncate text-xs text-fg-faint">{CLUB.name}</span>
            </span>
          </Link>
          <Suspense fallback={<SideNavLinks pathname={null} />}>
            <SideNavForUser />
          </Suspense>
          <div className="mt-auto">
            <div className="space-y-1.5 px-6 pb-5">
              <Suspense fallback={<SourcePillSkeleton />}>
                <SourcePill />
              </Suspense>
              <p className="text-xs text-fg-faint">
                {CLUB.district} · {CLUB.year}
              </p>
            </div>
            <div className="border-t border-edge px-4 py-4">
              <Suspense fallback={<UserBlockSkeleton />}>
                <UserBlock />
              </Suspense>
            </div>
          </div>
        </aside>

        <div className="flex min-h-dvh min-w-0 flex-col">
          <header className="sticky top-0 z-30 grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-bg/80 px-4 py-2.5 backdrop-blur-md lg:hidden">
            <Link href="/" aria-label={`${CLUB.name}, overview`} className="justify-self-start">
              <Emblem size={36} />
            </Link>
            <Link href="/" className="text-center">
              <Wordmark className="text-[1.65rem] leading-none" />
            </Link>
            <IconButton href="/library" label="Search the Drive" className="justify-self-end">
              <Search aria-hidden strokeWidth={2} className="size-[18px]" />
            </IconButton>
          </header>
          <main id="main" className="mx-auto w-full max-w-[80rem] flex-1 px-4 pb-32 pt-5 sm:px-8 lg:px-12 lg:pb-16 lg:pt-10">
            {children}
          </main>
        </div>
      </div>
      <Suspense fallback={<TabBarLinks pathname={null} />}>
        <TabBar />
      </Suspense>
    </>
  );
}
