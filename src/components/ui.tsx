import Link from "next/link";
import type { ComponentType, ReactNode, SVGProps } from "react";
import {
  ArrowUpRight,
  AudioLines,
  ClipboardList,
  File,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Film,
  Folder,
  ImageIcon,
  Info,
  Link as LinkIcon,
  Presentation,
} from "lucide-react";
import { DOC_TYPES, SDGS, type DocType } from "@/config/club";
import type { Category, DriveItem, Ownership } from "@/lib/drive";
import { formatBytes, formatDate, formatDuration } from "@/lib/format";

type Icon = ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

/*
 * Shared pieces for the RAC LICET portal: a dark, sporty club app. Near-black
 * maroon surfaces, gold as the one bright accent, condensed display type for
 * names and numbers, round controls, and a gold tick for every document that
 * is filed. Rules are in docs/DESIGN.md.
 */

// ------------------------------------------------------------ page chrome

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
}: {
  /** Short context line above the title, e.g. "Academic year 2026–27". */
  eyebrow?: ReactNode;
  /** Set in condensed capitals. Keep it short: "Events", "Scores", an event name. */
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Adds a round back button before the title. */
  back?: { href: string; label: string };
}) {
  return (
    <header className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 items-start gap-4">
        {back && (
          <IconButton href={back.href} label={back.label} className="mt-1">
            <svg viewBox="0 0 16 16" aria-hidden className="size-4">
              <path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </IconButton>
        )}
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-sm text-fg-muted">{eyebrow}</p>}
          <h1 className="font-display text-[2.6rem] font-bold uppercase leading-[0.95] tracking-tight text-fg sm:text-6xl">
            {title}
          </h1>
          {description && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-fg-muted">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A titled block: "Top events ........ View all". No box of its own. */
export function Section({
  title,
  note,
  action,
  children,
  id,
  className = "",
}: {
  title: ReactNode;
  /** Short text after the title, e.g. a count ("12 files"). */
  note?: ReactNode;
  /** Usually a small link on the right, such as "View all". */
  action?: ReactNode;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={`scroll-mt-24 ${className}`}>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id={id ? `${id}-title` : undefined} className="min-w-0 text-lg font-semibold text-fg">
          {title}
          {note && <span className="ml-2 text-sm font-normal text-fg-faint">{note}</span>}
        </h2>
        {action && <div className="shrink-0 text-sm text-fg-muted">{action}</div>}
      </div>
      {children}
    </section>
  );
}

const CARD_TONE = {
  /** dark card */
  default: "border border-edge bg-surface",
  /** the one bright card on a page (like a featured match): gold with dark text */
  gold: "bg-gold-400 text-on-gold",
  /** a card for something owed or broken */
  alert: "border border-flame-600/40 bg-surface",
  /** a quiet inset row inside a card */
  inset: "bg-surface-2",
} as const;

export type CardTone = keyof typeof CARD_TONE;

export function cardClass(tone: CardTone = "default") {
  return `rounded-[var(--radius-card)] ${CARD_TONE[tone]}`;
}

/** A rounded card. Use tone="gold" for at most one featured card per page. */
export function Card({
  children,
  tone = "default",
  className = "",
  id,
}: {
  children: ReactNode;
  tone?: CardTone;
  className?: string;
  id?: string;
}) {
  return (
    <div id={id} className={`${cardClass(tone)} ${className}`}>
      {children}
    </div>
  );
}

/** A card with a title row. Kept for tables, forms and file lists. */
export function Panel({
  title,
  action,
  children,
  className = "",
  id,
  tone = "solid",
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  tone?: "solid" | "missing" | "muted";
}) {
  const t = { solid: "default", missing: "alert", muted: "default" } as const;
  return (
    <section id={id} className={`${cardClass(t[tone])} ${tone === "muted" ? "opacity-60" : ""} ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-4 px-5 pt-5 sm:px-6">
          {title && <h2 className="min-w-0 text-base font-semibold text-fg">{title}</h2>}
          {action && <div className="shrink-0 text-sm text-fg-muted">{action}</div>}
        </div>
      )}
      <div className="p-5 sm:px-6">{children}</div>
    </section>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl bg-surface-2 ${className}`} />;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode; icon?: Icon }) {
  return (
    <div className={`${cardClass()} px-6 py-10 text-center`}>
      <p className="font-display text-2xl font-bold uppercase text-fg">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-fg-muted">{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------ controls

type ButtonVariant = "primary" | "secondary" | "ghost";

export const BUTTON_STYLES: Record<ButtonVariant, string> = {
  /** gold, like "Get started" */
  primary: "bg-gold-400 text-on-gold hover:bg-gold-300",
  /** dark, like "Log in" */
  secondary: "bg-surface-2 text-fg hover:bg-surface-3",
  /** outline, for use on a gold card */
  ghost: "border border-current/30 hover:border-current",
};

export const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors";

export function LinkButton({
  href,
  children,
  variant = "primary",
  external = false,
}: {
  href: string;
  children: ReactNode;
  variant?: ButtonVariant;
  external?: boolean;
}) {
  const className = `${BUTTON_BASE} ${BUTTON_STYLES[variant]}`;
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/** A round icon button (back, search, open). Always give it a label. */
export function IconButton({
  href,
  label,
  children,
  external = false,
  tone = "dark",
  className = "",
}: {
  href: string;
  label: string;
  children: ReactNode;
  external?: boolean;
  /** dark on dark pages; onGold inside a gold card */
  tone?: "dark" | "onGold";
  className?: string;
}) {
  const cls = `grid size-11 shrink-0 place-items-center rounded-full transition-colors ${
    tone === "onGold" ? "bg-on-gold text-gold-300 hover:bg-surface-2" : "border border-edge-strong bg-surface text-fg hover:border-gold-400 hover:text-gold-300"
  } ${className}`;
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label} className={cls}>
      {children}
    </a>
  ) : (
    <Link href={href} aria-label={label} title={label} className={cls}>
      {children}
    </Link>
  );
}

/** The arrow used in round "open" buttons. */
export function ArrowIcon({ className = "size-4" }: { className?: string }) {
  return <ArrowUpRight aria-hidden strokeWidth={2} className={className} />;
}

/**
 * Pill tabs, like "Latest · Following · Top events". The active tab is a gold
 * pill. Counts are plain numbers after the label, never a bubble.
 */
export function PillTabs({
  items,
  label,
}: {
  items: { href: string; label: string; count?: number; active: boolean }[];
  label: string;
}) {
  return (
    <nav aria-label={label} className="scroll-row -mx-4 px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1.5">
        {items.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                t.active ? "bg-gold-400 text-on-gold" : "text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              {t.label}
              {t.count !== undefined && (
                <span className={`tabular font-normal ${t.active ? "text-on-gold/70" : "text-fg-faint"}`}>{t.count}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A round avatar with a gold ring and a name under it, for horizontal rows (albums, events, people). */
export function RingAvatar({
  href,
  name,
  children,
  active = false,
}: {
  href: string;
  name: string;
  /** The picture (an <img> filling the circle) or a short text such as initials or a number. */
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <Link href={href} className="group flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 text-center">
      <span
        className={`grid size-[4.25rem] place-items-center rounded-full border-2 p-[3px] transition-colors ${
          active ? "border-gold-400" : "border-gold-400/60 group-hover:border-gold-400"
        }`}
      >
        <span className="grid size-full place-items-center overflow-hidden rounded-full bg-surface-2 font-display text-lg font-bold uppercase text-gold-300">
          {children}
        </span>
      </span>
      <span className="w-full truncate text-xs text-fg-muted group-hover:text-fg">{name}</span>
    </Link>
  );
}

/** Text links in the house style. */
export const TEXT_LINK = "font-semibold text-gold-300 underline-offset-[3px] hover:underline";

// ------------------------------------------------------------ document ticks

export type DocState = "filed" | "waiting" | "missing" | "na";

/** `waiting` lists filed documents that an approver hasn't looked at yet. */
export function docState(
  type: DocType,
  present: readonly DocType[],
  expects: readonly DocType[],
  waiting: readonly DocType[] = [],
): DocState {
  if (present.includes(type)) return waiting.includes(type) ? "waiting" : "filed";
  return expects.includes(type) ? "missing" : "na";
}

const DOC_STATE_TEXT: Record<DocState, string> = {
  filed: "filed",
  waiting: "waiting for review",
  missing: "missing",
  na: "not needed",
};

/**
 * One document's state. filed = gold disc with a dark tick; waiting for
 * review = a gold ring with a gold dot; missing = an empty flame ring;
 * not needed = a faint dashed ring.
 */
export function DocMark({
  state,
  size = "md",
  label,
}: {
  state: DocState;
  size?: "sm" | "md" | "lg" | "xl";
  /** Accessible name, e.g. "Report filed". Leave out when visible text beside it already says it. */
  label?: string;
}) {
  const box = { sm: "size-4", md: "size-5", lg: "size-8", xl: "size-11" }[size];
  const a11y = label ? { role: "img" as const, "aria-label": label } : { "aria-hidden": true as const };
  if (state === "filed") {
    return (
      <svg viewBox="0 0 20 20" className={`${box} shrink-0`} {...a11y}>
        <circle cx="10" cy="10" r="10" className="fill-gold-400" />
        <path d="M5.6 10.4 8.6 13.2 14.4 7" fill="none" stroke="var(--color-on-gold)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (state === "waiting") {
    return (
      <svg viewBox="0 0 20 20" className={`${box} shrink-0 text-gold-400`} {...a11y}>
        <circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="10" cy="10" r="3" fill="currentColor" />
      </svg>
    );
  }
  if (state === "missing") {
    return (
      <svg viewBox="0 0 20 20" className={`${box} shrink-0 text-flame-500`} {...a11y}>
        <circle cx="10" cy="10" r="8.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" className={`${box} shrink-0 text-fg-faint/60`} {...a11y}>
      <circle cx="10" cy="10" r="8.75" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2.6" />
    </svg>
  );
}

/** The six documents as a list: mark plus name. Missing names are in flame. */
export function DocChecklist({
  present,
  expects,
  waiting,
  columns = 2,
}: {
  present: readonly DocType[];
  expects: readonly DocType[];
  waiting?: readonly DocType[];
  columns?: 2 | 3 | 6;
}) {
  const grid = { 2: "grid-cols-2", 3: "grid-cols-2 sm:grid-cols-3", 6: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6" }[columns];
  return (
    <ul className={`grid ${grid} gap-x-4 gap-y-2`}>
      {DOC_TYPES.map((d) => {
        const state = docState(d.key, present, expects, waiting);
        const text = { filed: "text-fg", waiting: "text-fg", missing: "font-medium text-flame-400", na: "text-fg-faint" }[state];
        return (
          <li key={d.key} className={`flex items-center gap-2 text-sm ${text}`}>
            <DocMark state={state} size="sm" />
            <span className="truncate">{d.label}</span>
            <span className="sr-only">: {DOC_STATE_TEXT[state]}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The six documents as a strip of round marks with short names underneath,
 * like the day picker in a sports app. Good inside cards.
 */
export function DocStrip({
  present,
  expects,
  waiting,
  size = "lg",
}: {
  present: readonly DocType[];
  expects: readonly DocType[];
  waiting?: readonly DocType[];
  size?: "lg" | "xl";
}) {
  const label = { filed: "text-fg-muted", waiting: "font-medium text-gold-300", missing: "font-medium text-flame-400", na: "text-fg-faint" };
  return (
    <ul className="grid grid-cols-6">
      {DOC_TYPES.map((d) => {
        const state = docState(d.key, present, expects, waiting);
        return (
          <li key={d.key} className="flex min-w-0 flex-col items-center gap-1.5">
            <DocMark state={state} size={size} />
            <span className={`w-full truncate text-center text-[10.5px] tracking-tight sm:text-[11px] ${label[state]}`}>
              {d.short}
            </span>
            <span className="sr-only">
              {d.label}: {DOC_STATE_TEXT[state]}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Filed against missing, set like a scoreboard: "4 : 2". Counts, not a
 * progress bar. The middle slot can hold a date, like a match clock.
 */
export function Scoreline({
  filed,
  missing,
  middle,
  size = "md",
}: {
  filed: number;
  missing: number;
  middle?: ReactNode;
  size?: "md" | "lg";
}) {
  const num = size === "lg" ? "text-6xl sm:text-7xl" : "text-5xl";
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <div className="text-center">
        <p className={`tabular font-display font-bold leading-none text-fg ${num}`}>{filed}</p>
        <p className="mt-1 text-xs font-medium uppercase tracking-wide text-fg-muted">Filed</p>
      </div>
      <div className="grid min-w-[4.5rem] place-items-center rounded-2xl bg-surface-2 px-3 py-2 text-center text-xs leading-tight text-fg-muted">
        {middle ?? <span className="font-display text-2xl font-bold text-fg-faint">:</span>}
      </div>
      <div className="text-center">
        <p className={`tabular font-display font-bold leading-none ${missing ? "text-flame-500" : "text-fg-faint"} ${num}`}>{missing}</p>
        <p className="mt-1 text-xs font-medium uppercase tracking-wide text-fg-muted">Missing</p>
      </div>
    </div>
  );
}

/** "Complete" with a gold tick, or a flame dot and "2 missing". Text, never a pill. */
export function EventStatus({ missing, onGold = false }: { missing: number; onGold?: boolean }) {
  if (missing === 0) {
    return (
      <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${onGold ? "text-on-gold" : "text-gold-300"}`}>
        <DocMark state="filed" size="sm" />
        Complete
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${onGold ? "text-on-gold" : "text-flame-400"}`}>
      <span aria-hidden className="size-2 rounded-full bg-flame-600" />
      {missing} missing
    </span>
  );
}

/**
 * A UN Sustainable Development Goal as its official coloured square with the
 * goal's number, the way the SDG icons look. The UN colours appear nowhere
 * else in the portal.
 */
export function SdgMark({ n, size = "md" }: { n: number; size?: "sm" | "md" }) {
  const goal = SDGS.find((g) => g.n === n);
  if (!goal) return null;
  return (
    <span
      aria-hidden
      style={{ backgroundColor: goal.color }}
      className={`grid shrink-0 place-items-center rounded-lg font-display font-bold leading-none text-white ${
        size === "sm" ? "size-8 text-base" : "size-11 text-xl"
      }`}
    >
      {goal.n}
    </span>
  );
}

// ------------------------------------------------------------ files

const FILE_ICON: Record<Category, Icon> = {
  folder: Folder,
  pdf: FileText,
  doc: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  form: ClipboardList,
  image: ImageIcon,
  video: Film,
  audio: AudioLines,
  archive: FileArchive,
  shortcut: LinkIcon,
  other: File,
};

/** A file-type icon in a dark round badge. Folders are gold. */
export function FileIcon({ category, size = "md" }: { category: Category; size?: "md" | "lg" }) {
  const I = FILE_ICON[category];
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-surface-2 ${size === "lg" ? "size-12" : "size-10"}`}>
      <I
        aria-hidden
        strokeWidth={1.6}
        className={`${size === "lg" ? "size-5" : "size-[18px]"} ${category === "folder" ? "text-gold-400" : "text-fg-muted"}`}
      />
    </span>
  );
}

/** Who owns a file, as coloured text. E-mail addresses are never shown. */
export function OwnerBadge({ owner }: { owner: Ownership }) {
  if (owner === "unknown") return null;
  return owner === "club" ? (
    <span title="Owned by the club account" className="relative shrink-0 text-xs font-medium text-navy-300">
      Club
    </span>
  ) : (
    <span
      title="Owned by a member's personal account. It leaves with them unless ownership is moved to the club."
      className="relative shrink-0 text-xs font-medium text-flame-400"
    >
      Member
    </span>
  );
}

export function FileRow({ item, badge, showPath = false }: { item: DriveItem; badge?: string; showPath?: boolean }) {
  const meta = [
    showPath ? item.parent || "Top level" : null,
    item.type,
    item.category === "video" ? formatDuration(item.durationMs) : null,
    item.size ? formatBytes(item.size) : null,
    item.modified ? formatDate(item.modified) : null,
  ].filter(Boolean);
  const body = (
    <>
      <FileIcon category={item.category} />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-sm font-medium text-fg">
          <span className="truncate">{item.name.trim()}</span>
          {badge && <span className="shrink-0 text-xs font-semibold text-gold-300">{badge}</span>}
        </p>
        <p className="truncate text-xs text-fg-faint">{meta.join(" · ")}</p>
      </div>
      <OwnerBadge owner={item.owner} />
      {item.link && (
        <span className="grid size-8 shrink-0 place-items-center rounded-full border border-edge-strong text-fg-muted group-hover:border-gold-400 group-hover:text-gold-300">
          <ArrowIcon className="size-3.5" />
        </span>
      )}
    </>
  );
  const cls = "group flex items-center gap-3 rounded-2xl px-2 py-2";
  return item.link ? (
    <a href={item.link} target="_blank" rel="noopener noreferrer" className={`${cls} hover:bg-surface-2`}>
      {body}
      <span className="sr-only">(opens in Google Drive)</span>
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** A row like "Key plays in this game ↗": says the data is a snapshot, links to Setup. */
export function SnapshotNote({ what }: { what: string }) {
  return (
    <div className="flex items-center gap-3 rounded-full bg-surface-2 py-1.5 pl-2 pr-1.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-3 text-gold-300">
        <Info aria-hidden strokeWidth={2} className="size-4" />
      </span>
      <p className="min-w-0 flex-1 text-sm text-fg-muted">
        Saved snapshot, so {what} aren&rsquo;t available. Connect Google Drive to see them.
      </p>
      <IconButton href="/setup" label="Connect Google Drive" className="size-9">
        <ArrowIcon />
      </IconButton>
    </div>
  );
}

export function docLabel(key: DocType) {
  return DOC_TYPES.find((d) => d.key === key)?.label ?? key;
}
