import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FolderOpen, ImageIcon } from "lucide-react";
import { getPortal, type Album, type Portal } from "@/lib/portal";
import { formatBytes, formatDuration, formatNumber, plural } from "@/lib/format";
import { MediaGrid, type MediaItem } from "@/components/media-grid";
import {
  ArrowIcon,
  EmptyState,
  LinkButton,
  PageHeader,
  RingAvatar,
  Section,
  SnapshotNote,
  TEXT_LINK,
  cardClass,
} from "@/components/ui";

export const metadata: Metadata = { title: "Media" };

const SECTIONS: {
  key: Album["section"];
  id: string;
  /** Fits under a ring avatar. */
  short: string;
  blurb?: string;
  /** One album per person: shown as a row of ring avatars, like a team sheet. */
  people?: boolean;
}[] = [
  { key: "Events", id: "media-events", short: "Events" },
  { key: "Club hours", id: "media-club-hours", short: "Club hours" },
  { key: "OB photoshoot", id: "media-ob-photoshoot", short: "Photoshoot", blurb: "The office bearers' introductory photoshoot.", people: true },
  { key: "Meetings", id: "media-meetings", short: "Meetings", blurb: "General and board meetings." },
];

const albumHref = (path: string) => `/media?album=${encodeURIComponent(path)}`;
const thumb = (id: string, size: number) => `/api/drive/thumbnail/${encodeURIComponent(id)}?s=${size}`;
const coverOf = (albums: Album[]) => albums.flatMap((a) => a.media).find((m) => m.id && m.thumb)?.id ?? null;
const sum = (albums: Album[], key: "images" | "videos" | "bytes") => albums.reduce((s, a) => s + a[key], 0);

export default function MediaPage(props: PageProps<"/media">) {
  return (
    <Suspense fallback={<MediaSkeleton />}>
      <Media searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Media({ searchParams }: { searchParams: PageProps<"/media">["searchParams"] }) {
  const { album } = await searchParams;
  const portal = await getPortal();
  if (typeof album === "string" && album) return <AlbumView portal={portal} path={album} />;

  const live = portal.data.source === "live";
  const sections = SECTIONS.map((s) => ({ ...s, albums: portal.albums.filter((a) => a.section === s.key) })).filter(
    (s) => s.albums.length > 0,
  );
  const { images, videos } = portal.totals;

  return (
    <>
      <PageHeader
        title="Media"
        description="Photos and videos on the club Drive, by album."
        actions={
          <Figures
            items={[
              { value: formatNumber(images), label: images === 1 ? "Photo" : "Photos" },
              { value: formatNumber(videos), label: videos === 1 ? "Video" : "Videos" },
              { value: formatNumber(portal.albums.length), label: portal.albums.length === 1 ? "Album" : "Albums" },
            ]}
          />
        }
      />

      {sections.length === 0 ? (
        <EmptyState title="No photos or videos yet">Albums appear here once the Drive has photos or videos in its media folders.</EmptyState>
      ) : (
        <div className="space-y-10">
          <nav aria-label="Media sections" className="scroll-row -mx-4 px-4 sm:mx-0 sm:px-0">
            <ul className="flex w-max gap-3">
              {sections.map((s) => {
                const cover = live ? coverOf(s.albums) : null;
                return (
                  <li key={s.id}>
                    <RingAvatar href={`#${s.id}`} name={s.short}>
                      {cover ? <Cover id={cover} /> : <PhotoCount n={sum(s.albums, "images")} />}
                    </RingAvatar>
                  </li>
                );
              })}
            </ul>
          </nav>

          {!live && <SnapshotNote what="photo previews" />}

          {sections.map((s) => (
            <Section
              key={s.key}
              id={s.id}
              title={s.key}
              note={`${plural(s.albums.length, "album")} · ${plural(sum(s.albums, "images"), "photo")} · ${formatBytes(sum(s.albums, "bytes"))}`}
            >
              {s.blurb && <p className="mb-4 text-sm text-fg-muted">{s.blurb}</p>}
              {s.people ? <PeopleRow albums={s.albums} live={live} /> : live ? <CoverCards albums={s.albums} /> : <CountCards albums={s.albums} />}
            </Section>
          ))}
        </div>
      )}
    </>
  );
}

/** Big condensed figures with a small label under each, like a scoreboard. */
function Figures({ items, size = "md" }: { items: { value: ReactNode; label: string; faint?: boolean }[]; size?: "md" | "lg" }) {
  return (
    <dl className="flex flex-wrap gap-x-7 gap-y-4">
      {items.map((f) => (
        <div key={f.label} className="flex flex-col-reverse">
          <dt className="mt-1.5 text-xs font-medium uppercase tracking-wide text-fg-muted">{f.label}</dt>
          <dd
            className={`tabular font-display font-bold leading-none ${f.faint ? "text-fg-faint" : "text-fg"} ${
              size === "lg" ? "text-5xl sm:text-6xl" : "text-4xl sm:text-5xl"
            }`}
          >
            {f.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A cover photo filling a ring avatar. */
function Cover({ id }: { id: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- served by our own Drive proxy
  return <img src={thumb(id, 200)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />;
}

/** Snapshot mode has no previews, so a ring avatar shows the photo count. */
function PhotoCount({ n }: { n: number }) {
  return (
    <span className="tabular relative">
      {formatNumber(n)}
      <span className="sr-only"> {n === 1 ? "photo" : "photos"},</span>
    </span>
  );
}

/** One album per person, as ring avatars: a swipe row on phones, wrapped on wider screens. */
function PeopleRow({ albums, live }: { albums: Album[]; live: boolean }) {
  return (
    <div className="scroll-row -mx-4 px-4 sm:mx-0 sm:overflow-visible sm:px-0">
      <ul className="flex w-max gap-3 sm:w-auto sm:flex-wrap sm:gap-x-4 sm:gap-y-5">
        {albums.map((a) => {
          const cover = live ? coverOf([a]) : null;
          return (
            <li key={a.path}>
              <RingAvatar href={albumHref(a.path)} name={a.name.trim()}>
                {cover ? <Cover id={cover} /> : <PhotoCount n={a.images} />}
              </RingAvatar>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The round "open" arrow in a card corner. Decorative: the whole card is the link. */
function OpenMark() {
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-full border border-edge-strong text-fg-muted transition-colors group-hover:border-gold-400 group-hover:text-gold-300"
    >
      <ArrowIcon />
    </span>
  );
}

/** Live mode: album cards with covers from the Drive thumbnails. */
function CoverCards({ albums }: { albums: Album[] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {albums.map((a) => {
        const covers = a.media.filter((m) => m.id && m.thumb);
        const mosaic = covers.length >= 3;
        const shown = covers.slice(0, mosaic ? 3 : 1);
        return (
          <li key={a.path} className="min-w-0">
            <Link href={albumHref(a.path)} className={`${cardClass()} group block overflow-hidden transition-colors hover:border-edge-strong`}>
              <div className="aspect-[4/3] bg-surface-2">
                {shown.length > 0 ? (
                  <div className={`grid h-full gap-0.5 ${mosaic ? "grid-cols-[2fr_1fr] grid-rows-2" : ""}`}>
                    {shown.map((m, i) => (
                      // eslint-disable-next-line @next/next/no-img-element -- served by our own Drive proxy
                      <img
                        key={m.id}
                        src={thumb(m.id!, i === 0 ? 800 : 400)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className={`size-full object-cover ${i === 0 && mosaic ? "row-span-2" : ""}`}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid h-full place-items-center text-fg-faint">
                    <ImageIcon aria-hidden strokeWidth={1.5} className="size-8" />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 p-4 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-xl font-bold uppercase leading-tight text-fg">{a.name.trim()}</p>
                  <p className="truncate text-xs text-fg-faint">
                    {[a.group, plural(a.images, "photo"), a.videos ? plural(a.videos, "video") : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <OpenMark />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Snapshot mode: no previews, so each album is a dark card led by its photo count. */
function CountCards({ albums }: { albums: Album[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {albums.map((a) => {
        // Lead with photos; an album of only videos leads with videos instead.
        const byVideos = a.images === 0 && a.videos > 0;
        const n = byVideos ? a.videos : a.images;
        const label = byVideos ? (n === 1 ? "video" : "videos") : n === 1 ? "photo" : "photos";
        const meta = [!byVideos && a.videos ? plural(a.videos, "video") : null, formatBytes(a.bytes)].filter(Boolean).join(" · ");
        return (
          <li key={a.path} className="min-w-0">
            <Link
              href={albumHref(a.path)}
              className={`${cardClass()} group flex h-full flex-col p-4 transition-colors hover:border-edge-strong sm:p-5`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0">
                  <span className="tabular block font-display text-[2.6rem] font-bold leading-none text-fg sm:text-5xl">{formatNumber(n)}</span>
                  <span className="mt-1 block text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</span>
                </p>
                <OpenMark />
              </div>
              <div className="mt-auto min-w-0 pt-6">
                <p className="truncate font-display text-lg font-bold uppercase leading-tight text-fg">{a.name.trim()}</p>
                {a.group && <p className="truncate text-xs text-fg-muted">{a.group.trim()}</p>}
                <p className="truncate text-xs text-fg-faint">{meta}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function AlbumView({ portal, path }: { portal: Portal; path: string }) {
  const album = portal.albums.find((a) => a.path === path);
  const back = { href: "/media", label: "All albums" };
  const libraryHref = `/library?path=${encodeURIComponent(path)}`;
  if (!album) {
    return (
      <>
        <PageHeader back={back} title="Album" />
        <EmptyState title="No photos or videos in that folder">
          <Link href={libraryHref} className={TEXT_LINK}>
            Open it in the library
          </Link>
        </EmptyState>
      </>
    );
  }
  const live = portal.data.source === "live";
  const items: MediaItem[] = album.media.flatMap((m) =>
    m.id && (m.category === "image" || m.category === "video")
      ? [{ id: m.id, name: m.name.trim(), category: m.category, duration: formatDuration(m.durationMs), link: m.link }]
      : [],
  );
  const [size, unit] = formatBytes(album.bytes).split(" ");
  return (
    <>
      <PageHeader
        back={back}
        eyebrow={
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">
            {[album.section, album.group?.trim()].filter(Boolean).join(" · ")}
          </span>
        }
        title={<span className="[overflow-wrap:anywhere]">{album.name.trim()}</span>}
        actions={
          album.eventSlug ? (
            <LinkButton href={`/events/${album.eventSlug}`} variant="secondary">
              Event documents
            </LinkButton>
          ) : null
        }
      />
      <div className="mb-8">
        <Figures
          size="lg"
          items={[
            { value: formatNumber(album.images), label: album.images === 1 ? "Photo" : "Photos", faint: album.images === 0 },
            { value: formatNumber(album.videos), label: album.videos === 1 ? "Video" : "Videos", faint: album.videos === 0 },
            {
              value: (
                <>
                  {size}
                  {unit && <span className="ml-1 text-2xl text-fg-muted sm:text-3xl">{unit}</span>}
                </>
              ),
              label: "On Drive",
            },
          ]}
        />
      </div>
      {live ? (
        <MediaGrid items={items} columns="wide" />
      ) : (
        <div className="max-w-2xl space-y-4">
          <SnapshotNote what="photo previews" />
          <LinkButton href={libraryHref} variant="secondary">
            <FolderOpen aria-hidden strokeWidth={2} className="size-4" />
            Open the folder in the library
          </LinkButton>
        </div>
      )}
    </>
  );
}

/** A pulsing placeholder in any shape. */
function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse bg-surface-2 ${className}`} />;
}

function MediaSkeleton() {
  return (
    <div className="space-y-10" aria-busy>
      <div className="space-y-3">
        <Bone className="h-12 w-48 rounded-2xl" />
        <Bone className="h-4 max-w-sm rounded-full" />
      </div>
      <div className="flex gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <Bone key={i} className="size-[4.25rem] rounded-full" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Bone key={i} className="h-44 rounded-[var(--radius-card)]" />
        ))}
      </div>
    </div>
  );
}
