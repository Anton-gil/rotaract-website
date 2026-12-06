"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, CircleUser, FolderOpen, Home, Images, Settings2, ShieldCheck, Users, type LucideIcon } from "lucide-react";

type Item = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other pages that light this item up. */
  also?: readonly string[];
};

const MAIN: readonly Item[] = [
  { href: "/", label: "Overview", icon: Home },
  { href: "/events", label: "Events", icon: CalendarDays },
  { href: "/library", label: "Library", icon: FolderOpen },
  { href: "/media", label: "Media", icon: Images },
];

const PEOPLE: Item = { href: "/people", label: "People", icon: Users };
const SETUP: Item = { href: "/setup", label: "Setup", icon: Settings2 };
const ADMIN: Item = { href: "/admin", label: "Admin", icon: ShieldCheck };
/** Phones reach People, Setup and Admin from the Account page, so Account stays lit there too. */
const ACCOUNT: Item = { href: "/account", label: "Account", icon: CircleUser, also: ["/people", "/setup", "/admin"] };

const TABS: readonly Item[] = [...MAIN, ACCOUNT];

function matches(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function isActive(pathname: string | null, item: Item) {
  if (pathname === null) return false;
  return matches(pathname, item.href) || (item.also ?? []).some((href) => matches(pathname, href));
}

/** Which admin pages the signed-in person can open. All default to false. */
export type NavAccess = { people?: boolean; setup?: boolean; admin?: boolean };

/** Desktop: pill links down the side; the current page is a gold pill. People, Setup and Admin only for those allowed. */
export function SideNavLinks({ pathname, people = false, setup = false, admin = false }: { pathname: string | null } & NavAccess) {
  const items = [...MAIN, ...(people ? [PEOPLE] : []), ...(setup ? [SETUP] : []), ...(admin ? [ADMIN] : [])];
  return (
    <nav aria-label="Main" className="flex flex-col gap-1 px-4 py-4">
      {items.map((item) => {
        const { href, label, icon: Icon } = item;
        const active = isActive(pathname, item);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors ${
              active ? "bg-gold-400 text-on-gold" : "text-fg-muted hover:bg-surface-2 hover:text-fg"
            }`}
          >
            <Icon aria-hidden strokeWidth={active ? 2.2 : 1.8} className="size-[18px]" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function SideNav({ people = false, setup = false, admin = false }: NavAccess) {
  return <SideNavLinks pathname={usePathname()} people={people} setup={setup} admin={admin} />;
}

/**
 * Phones: a floating pill of five round icon buttons; the current page is a
 * gold disc. The same for everyone: People, Setup and Admin are on the Account page.
 */
export function TabBarLinks({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] lg:hidden">
      <ul className="flex gap-1 rounded-full border border-edge-strong bg-surface/95 p-1.5 shadow-[0_10px_30px_rgb(0_0_0/0.5)] backdrop-blur-md">
        {TABS.map((item) => {
          const { href, label, icon: Icon } = item;
          const active = isActive(pathname, item);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-label={label}
                title={label}
                aria-current={active ? "page" : undefined}
                className={`grid size-12 place-items-center rounded-full transition-colors ${
                  active ? "bg-gold-400 text-on-gold" : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Icon aria-hidden strokeWidth={active ? 2.2 : 1.8} className="size-5" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function TabBar() {
  return <TabBarLinks pathname={usePathname()} />;
}
