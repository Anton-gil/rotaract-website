import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight, Images, Search } from "lucide-react";
import type { DriveItem } from "@/lib/drive";
import { breadcrumb, getPortal, searchItems, type Portal } from "@/lib/portal";
import { formatBytes, formatDate, formatNumber, plural } from "@/lib/format";
import {
  BUTTON_BASE,
  BUTTON_STYLES,
  Card,
  EmptyState,
  FileIcon,
  FileRow,
  LinkButton,
  PageHeader,
  Section,
  SnapshotNote,
  TEXT_LINK,
  cardClass,
} from "@/components/ui";

export const metadata: Metadata = { title: "Library" };

const MAX_FILES = 200;
const MAX_RESULTS = 120;

const folderHref = (path: string) => (path ? `/library?path=${encodeURIComponent(path)}` : "/library");
const byName = (a: DriveItem, b: DriveItem) => a.name.trim().localeCompare(b.name.trim());

export default function LibraryPage(props: PageProps<"/library">) {
  return (
    <>
      <PageHeader title="Library" description="Every folder and file in the club Drive, in the same order as the Drive. Read-only, so nothing here can change it." />
      <Suspense fallback={<LibrarySkeleton />}>
        <Library searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Library({ searchParams }: { searchParams: PageProps<"/library">["searchParams"] }) {
  const sp = await searchParams;
  const path = typeof sp.path === "string" ? sp.path : "";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const portal = await getPortal();

  return (
    <div className="space-y-8">
      <Form action="/library" role="search" className="flex max-w-xl items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden strokeWidth={2} className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-fg-faint" />
          <label htmlFor="library-search" className="sr-only">
            Search the Drive by name
          </label>
          <input
            id="library-search"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Search files and folders"
            className="h-12 w-full rounded-full border border-edge bg-surface-2 pl-11 pr-4 text-sm text-fg placeholder:text-fg-faint focus:border-gold-400"
          />
        </div>
        <button type="submit" className={`${BUTTON_BASE} ${BUTTON_STYLES.primary} h-12 shrink-0`}>
          Search
        </button>
      </Form>

      {portal.data.source === "snapshot" && <SnapshotNote what="file links" />}

      {q ? <Results portal={portal} q={q} /> : <FolderView portal={portal} path={path} />}
    </div>
  );
}

function Results({ portal, q }: { portal: Portal; q: string }) {
  const results = searchItems(portal, q, MAX_RESULTS);
  return (
    <Section
      title={
        <>
          Results for <span className="[overflow-wrap:anywhere]">&ldquo;{q}&rdquo;</span>
        </>
      }
      note={results.length === MAX_RESULTS ? `first ${MAX_RESULTS} matches` : plural(results.length, "match", "matches")}
      action={
        <Link href="/library" className={TEXT_LINK}>
          Clear
        </Link>
      }
    >
      {results.length === 0 ? (
        <EmptyState title="No matches">Nothing in the Drive has that in its name. Try a shorter word, such as the event name or the document type.</EmptyState>
      ) : (
        <Card className="p-2 sm:p-3">
          <ul className="space-y-0.5">
            {results.map((item) => (
              <li key={item.path}>
                {item.kind === "folder" ? <FolderRow portal={portal} path={item.path} name={item.name} /> : <FileRow item={item} showPath />}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Section>
  );
}

function FolderView({ portal, path }: { portal: Portal; path: string }) {
  if (path && !portal.folders.has(path)) {
    return (
      <EmptyState title="Folder not found">
        It may have been renamed or moved.{" "}
        <Link href="/library" className={TEXT_LINK}>
          Go to the top of the Drive
        </Link>
      </EmptyState>
    );
  }
  const crumbs = breadcrumb(portal, path);
  const kids = portal.children.get(path) ?? [];
  const folders = kids.filter((k) => k.kind === "folder").sort(byName);
  const files = kids.filter((k) => k.kind !== "folder").sort(byName);
  const here = portal.stats.get(path);
  const mediaHere = files.filter((f) => f.category === "image" || f.category === "video").length;

  return (
    <>
      <div className="space-y-2">
        <Breadcrumb crumbs={crumbs} />
        {here && (
          <p className="text-xs text-fg-faint">
            {plural(here.files, "file")} · {formatBytes(here.bytes)}
            {here.latest ? ` · last change ${formatDate(here.latest)}` : ""}
          </p>
        )}
      </div>

      {folders.length > 0 && (
        <Section title="Folders" note={formatNumber(folders.length)}>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {folders.map((f) => (
              <li key={f.path} className="min-w-0">
                <FolderCard portal={portal} folder={f} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {files.length > 0 && (
        <Section
          title="Files"
          note={formatNumber(files.length)}
          action={
            mediaHere > 0 ? (
              <LinkButton href={`/media?album=${encodeURIComponent(path)}`} variant="secondary">
                <Images aria-hidden strokeWidth={2} className="size-4" />
                View as album
              </LinkButton>
            ) : null
          }
        >
          <Card className="p-2 sm:p-3">
            <ul className="space-y-0.5">
              {files.slice(0, MAX_FILES).map((f) => (
                <li key={f.path}>
                  <FileRow item={f} />
                </li>
              ))}
            </ul>
          </Card>
          {files.length > MAX_FILES && (
            <p className="mt-3 text-xs text-fg-faint">
              Showing the first {MAX_FILES} of {formatNumber(files.length)}. Use search or the album view to find the rest.
            </p>
          )}
        </Section>
      )}

      {folders.length === 0 && files.length === 0 && <EmptyState title="This folder is empty" />}
    </>
  );
}

/**
 * The folder path as a row of pills: parents are dark, the current folder is
 * gold. The row scrolls sideways on phones and starts at its end, so the
 * current folder is always in view.
 */
function Breadcrumb({ crumbs }: { crumbs: { name: string; path: string }[] }) {
  const pill = "inline-flex max-w-[14rem] items-center rounded-full px-4 py-2 text-sm font-semibold sm:max-w-sm";
  return (
    <nav aria-label="Folder path" dir="rtl" className="scroll-row -mx-4 px-4 sm:mx-0 sm:px-0">
      <ol dir="ltr" className="flex w-max min-w-full items-center gap-1">
        {crumbs.map((c, i) => {
          const current = i === crumbs.length - 1;
          return (
            <li key={c.path} className="flex shrink-0 items-center gap-1">
              {i > 0 && <ChevronRight aria-hidden strokeWidth={2} className="size-4 text-fg-faint" />}
              {current ? (
                <span aria-current="page" className={`${pill} bg-gold-400 text-on-gold`}>
                  <span className="truncate">{c.name}</span>
                </span>
              ) : (
                <Link href={folderHref(c.path)} className={`${pill} bg-surface-2 text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg`}>
                  <span className="truncate">{c.name}</span>
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** A folder as a dark card: gold folder badge, the name, and what's inside. */
function FolderCard({ portal, folder }: { portal: Portal; folder: DriveItem }) {
  const s = portal.stats.get(folder.path);
  const empty = !s || s.files === 0;
  return (
    <Link
      href={folderHref(folder.path)}
      className={`${cardClass()} group flex items-center gap-3 p-4 transition-colors hover:border-edge-strong hover:bg-surface-2/60`}
    >
      <FileIcon category="folder" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-fg">{folder.name.trim()}</span>
        <span className="block truncate text-xs text-fg-faint">{empty ? "Empty" : `${plural(s.files, "file")} · ${formatBytes(s.bytes)}`}</span>
      </span>
      <ChevronRight aria-hidden strokeWidth={2} className="size-4 shrink-0 text-fg-faint transition-colors group-hover:text-gold-300" />
    </Link>
  );
}

/** A folder in search results, laid out like a FileRow with its path. */
function FolderRow({ portal, path, name }: { portal: Portal; path: string; name: string }) {
  const s = portal.stats.get(path);
  const parent = portal.folders.get(path)?.parent ?? "";
  return (
    <Link href={folderHref(path)} className="group flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-surface-2">
      <FileIcon category="folder" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-fg">{name.trim()}</span>
        <span className="block truncate text-xs text-fg-faint">
          {[parent || "Top level", "Folder", s ? plural(s.files, "file") : null].filter(Boolean).join(" · ")}
        </span>
      </span>
      <ChevronRight aria-hidden strokeWidth={2} className="size-4 shrink-0 text-fg-faint transition-colors group-hover:text-gold-300" />
    </Link>
  );
}

/** A pulsing placeholder in any shape (the shared Skeleton is always rounded-2xl). */
function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse bg-surface-2 ${className}`} />;
}

function LibrarySkeleton() {
  return (
    <div className="space-y-8" aria-busy>
      <div className="flex max-w-xl gap-2">
        <Bone className="h-12 flex-1 rounded-full" />
        <Bone className="h-12 w-24 rounded-full" />
      </div>
      <div className="flex gap-2">
        <Bone className="h-9 w-28 rounded-full" />
        <Bone className="h-9 w-36 rounded-full" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 9 }, (_, i) => (
          <Bone key={i} className="h-[4.5rem] rounded-[var(--radius-card)]" />
        ))}
      </div>
    </div>
  );
}
