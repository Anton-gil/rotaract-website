/**
 * Turns the raw Drive listing into what the portal shows: events with their
 * six documents, what is missing, Drive health, storage and photo albums.
 */
import { cache } from "react";
import { connection } from "next/server";
import {
  CLUB,
  DOC_TYPES,
  EVENTS,
  NEWSLETTER_FOLDER,
  WORKING_FOLDER,
  displayName,
  eventForArticle,
  eventSlugFor,
  normalize,
  type DocType,
} from "@/config/club";
import { requireUser } from "@/lib/auth";
import { loadDriveData, type DriveData, type DriveItem } from "@/lib/drive";
import { getEventSettings, type EventSettings } from "@/lib/event-settings";
import { listJoin } from "@/lib/format";

export type DocSlot = { folders: DriveItem[]; files: DriveItem[] };

export type PortalEvent = {
  slug: string;
  name: string;
  tagline: string | null;
  /** Documents this event needs: all six, minus any the config leaves out, minus Bills when marked "no bills". */
  expects: DocType[];
  /** Marked on the site as having no bills. */
  noBills: boolean;
  /** Whether Bills would be needed without that mark (so the switch is worth showing). */
  billsAsked: boolean;
  docs: Record<DocType, DocSlot>;
  working: DriveItem[];
  articles: DriveItem[];
  present: DocType[];
  missing: DocType[];
  complete: boolean;
  firstDate: string | null;
  lastDate: string | null;
  photos: number;
  videos: number;
  mediaBytes: number;
};

export type Attention = {
  key: string;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  href: string;
};

export type FolderStats = { files: number; bytes: number; images: number; videos: number; latest: string | null };

export type Album = {
  path: string;
  name: string;
  group: string | null;
  section: "Events" | "Club hours" | "OB photoshoot" | "Meetings";
  eventSlug: string | null;
  media: DriveItem[];
  images: number;
  videos: number;
  bytes: number;
};

export type Portal = {
  data: DriveData;
  events: PortalEvent[];
  attention: Attention[];
  albums: Album[];
  folders: Map<string, DriveItem>;
  children: Map<string, DriveItem[]>;
  stats: Map<string, FolderStats>;
  totals: {
    files: number;
    folders: number;
    bytes: number;
    images: number;
    videos: number;
    mediaBytes: number;
    videoBytes: number;
    complete: number;
    filed: number;
    expected: number;
  };
  health: {
    memberFiles: number;
    memberAccounts: number;
    copies: number;
    heic: number;
    untitled: number;
    emptyFolders: DriveItem[];
  };
  storage: { name: string; bytes: number }[];
  recent: DriveItem[];
};

const isMedia = (i: DriveItem) => i.category === "image" || i.category === "video";
const isFile = (i: DriveItem) => i.kind !== "folder";

const NO_SETTINGS: EventSettings = { noBills: new Set() };

export function buildPortal(data: DriveData, settings: EventSettings = NO_SETTINGS): Portal {
  const folders = new Map<string, DriveItem>();
  const children = new Map<string, DriveItem[]>();
  for (const item of data.items) {
    if (item.kind === "folder") folders.set(item.path, item);
    const list = children.get(item.parent);
    if (list) list.push(item);
    else children.set(item.parent, [item]);
  }

  // Totals for every folder, including everything below it.
  const stats = new Map<string, FolderStats>();
  const statFor = (p: string) => {
    let s = stats.get(p);
    if (!s) stats.set(p, (s = { files: 0, bytes: 0, images: 0, videos: 0, latest: null }));
    return s;
  };
  for (const item of data.items) {
    if (!isFile(item)) {
      statFor(item.path);
      continue;
    }
    let cur: string | undefined = item.parent;
    while (cur !== undefined) {
      const s = statFor(cur);
      s.files++;
      s.bytes += item.size ?? 0;
      if (item.category === "image") s.images++;
      if (item.category === "video") s.videos++;
      if (item.modified && (!s.latest || item.modified > s.latest)) s.latest = item.modified;
      cur = cur === "" ? undefined : (folders.get(cur)?.parent ?? undefined);
    }
  }

  const findFolder = (segments: string[]): DriveItem | null => {
    let parent = "";
    let found: DriveItem | null = null;
    for (const seg of segments) {
      found =
        (children.get(parent) ?? []).find((c) => c.kind === "folder" && normalize(c.name) === normalize(seg)) ?? null;
      if (!found) return null;
      parent = found.path;
    }
    return found;
  };

  const filesUnder = (folderPath: string): DriveItem[] => {
    const out: DriveItem[] = [];
    const walk = (p: string) => {
      for (const c of children.get(p) ?? []) {
        if (c.kind === "folder") walk(c.path);
        else out.push(c);
      }
    };
    walk(folderPath);
    return out;
  };

  // ---- events
  const events = new Map<string, PortalEvent>();
  const eventFor = (slug: string, folderName: string) => {
    let e = events.get(slug);
    if (!e) {
      const cfg = EVENTS[slug];
      const asked: DocType[] = cfg?.expects ?? DOC_TYPES.map((d) => d.key);
      const noBills = settings.noBills.has(slug);
      e = {
        slug,
        name: cfg?.name ?? displayName(folderName),
        tagline: cfg?.tagline ?? null,
        expects: noBills ? asked.filter((k) => k !== "bills") : asked,
        noBills,
        billsAsked: asked.includes("bills"),
        docs: Object.fromEntries(DOC_TYPES.map((d) => [d.key, { folders: [], files: [] }])) as unknown as Record<
          DocType,
          DocSlot
        >,
        working: [],
        articles: [],
        present: [],
        missing: [],
        complete: false,
        firstDate: null,
        lastDate: null,
        photos: 0,
        videos: 0,
        mediaBytes: 0,
      };
      events.set(slug, e);
    }
    return e;
  };

  for (const dt of DOC_TYPES) {
    const root = findFolder(dt.folder.split("/"));
    if (!root) continue;
    for (const sub of children.get(root.path) ?? []) {
      if (sub.kind !== "folder") continue;
      const slug = eventSlugFor(sub.name);
      if (!slug) continue;
      const slot = eventFor(slug, sub.name).docs[dt.key];
      slot.folders.push(sub);
      slot.files.push(...filesUnder(sub.path).filter((f) => dt.key !== "photos" || isMedia(f)));
    }
  }
  const working = findFolder([WORKING_FOLDER]);
  for (const sub of working ? (children.get(working.path) ?? []) : []) {
    const slug = sub.kind === "folder" ? eventSlugFor(sub.name) : null;
    if (slug) eventFor(slug, sub.name).working.push(...filesUnder(sub.path));
  }
  const newsletter = findFolder([NEWSLETTER_FOLDER]);
  for (const file of newsletter ? filesUnder(newsletter.path) : []) {
    const slug = eventForArticle(file.name);
    if (slug && events.has(slug)) events.get(slug)!.articles.push(file);
  }

  for (const e of events.values()) {
    e.present = DOC_TYPES.map((d) => d.key).filter((k) => e.docs[k].files.length > 0);
    e.missing = e.expects.filter((k) => !e.present.includes(k));
    e.complete = e.missing.length === 0;
    const all = [...DOC_TYPES.flatMap((d) => e.docs[d.key].files), ...e.working];
    for (const f of all) {
      const d = f.created ?? f.modified;
      if (d && (!e.firstDate || d < e.firstDate)) e.firstDate = d;
      if (f.modified && (!e.lastDate || f.modified > e.lastDate)) e.lastDate = f.modified;
    }
    for (const f of e.docs.photos.files) {
      if (f.category === "image") e.photos++;
      else e.videos++;
      e.mediaBytes += f.size ?? 0;
    }
    for (const slot of Object.values(e.docs)) slot.files.sort((a, b) => a.name.localeCompare(b.name));
  }
  const eventList = [...events.values()].sort(
    (a, b) => (a.firstDate ?? "9999").localeCompare(b.firstDate ?? "9999") || a.name.localeCompare(b.name),
  );

  // ---- health
  const files = data.items.filter(isFile);
  const emptyFolders = [...folders.values()].filter((f) => (stats.get(f.path)?.files ?? 0) === 0);
  const health = {
    memberFiles: files.filter((f) => f.owner === "member").length,
    memberAccounts: data.memberAccounts,
    copies: files.filter((f) => /^copy of /i.test(f.name.trim())).length,
    heic: files.filter((f) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name.trim())).length,
    untitled: data.items.filter((f) => /^(untitled|new folder)/i.test(f.name.trim())).length,
    emptyFolders,
  };

  // ---- attention
  const label = (k: DocType) => DOC_TYPES.find((d) => d.key === k)!.label.toLowerCase();
  const attention: Attention[] = [];
  const byUrgency = [...eventList].sort(
    (a, b) =>
      Number(b.missing.includes("report")) - Number(a.missing.includes("report")) || b.missing.length - a.missing.length,
  );
  for (const e of byUrgency) {
    if (e.missing.length > 0) {
      const emptyFolder = e.missing.filter((k) => e.docs[k].folders.length > 0);
      attention.push({
        key: `missing-${e.slug}`,
        severity: e.missing.includes("report") ? "high" : "medium",
        title: e.name,
        detail:
          `No ${listJoin(e.missing.map(label))} yet` +
          (emptyFolder.length ? ` · ${listJoin(emptyFolder.map(label))} folder is empty` : ""),
        href: `/events/${e.slug}`,
      });
    }
  }
  for (const e of eventList) {
    for (const dt of DOC_TYPES) {
      if (e.docs[dt.key].folders.length > 1) {
        attention.push({
          key: `dup-${e.slug}-${dt.key}`,
          severity: "low",
          title: `${e.name}: ${e.docs[dt.key].folders.length} ${dt.label.toLowerCase()} folders`,
          detail: `Merge ${listJoin(e.docs[dt.key].folders.map((f) => `“${f.name.trim()}”`))} in ${dt.folder}`,
          href: `/library?path=${encodeURIComponent(e.docs[dt.key].folders[0].parent)}`,
        });
      }
    }
  }
  if (emptyFolders.length > 0) {
    attention.push({
      key: "empty-folders",
      severity: "low",
      title: `${emptyFolders.length} empty ${emptyFolders.length === 1 ? "folder" : "folders"}`,
      detail: listJoin(emptyFolders.slice(0, 3).map((f) => f.path.trim())) + (emptyFolders.length > 3 ? " …" : ""),
      href: `/library?path=${encodeURIComponent(emptyFolders[0].parent)}`,
    });
  }

  // ---- albums
  const albums: Album[] = [];
  const mediaRoots: { root: DriveItem | null; meetings: boolean }[] = [
    { root: findFolder(["MEDIA"]), meetings: false },
    { root: findFolder(["MEETINGS MEDIA"]), meetings: true },
  ];
  for (const { root, meetings } of mediaRoots) {
    if (!root) continue;
    const walk = (folder: DriveItem, top: DriveItem | null) => {
      const kids = children.get(folder.path) ?? [];
      const media = kids.filter(isMedia).sort((a, b) => a.name.localeCompare(b.name));
      if (media.length > 0 && top) {
        const topKey = normalize(top.name);
        const section: Album["section"] = meetings
          ? "Meetings"
          : topKey === "clubhours"
            ? "Club hours"
            : topKey === "introductoryphotoshootobs"
              ? "OB photoshoot"
              : "Events";
        const parentFolder = folders.get(folder.parent);
        albums.push({
          path: folder.path,
          name:
            section === "Events" && folder === top
              ? (events.get(eventSlugFor(top.name) ?? "")?.name ?? folder.name.trim())
              : folder.name.trim(),
          group: parentFolder && parentFolder !== root ? parentFolder.name.trim() : null,
          section,
          eventSlug: section === "Events" ? eventSlugFor(top.name) : null,
          media,
          images: media.filter((m) => m.category === "image").length,
          videos: media.filter((m) => m.category === "video").length,
          bytes: media.reduce((sum, m) => sum + (m.size ?? 0), 0),
        });
      }
      for (const k of kids) if (k.kind === "folder") walk(k, top ?? k);
    };
    walk(root, null);
  }

  // ---- totals, storage, recent
  const mediaBytes = (["MEDIA", "MEETINGS MEDIA"] as const).reduce(
    (sum, n) => sum + (stats.get(findFolder([n])?.path ?? "\u0000")?.bytes ?? 0),
    0,
  );
  const tracked = eventList.flatMap((e) => e.expects.map((k) => e.docs[k].files.length > 0));
  const totals = {
    files: files.length,
    folders: folders.size,
    bytes: stats.get("")?.bytes ?? 0,
    images: files.filter((f) => f.category === "image").length,
    videos: files.filter((f) => f.category === "video").length,
    mediaBytes,
    videoBytes: files.filter((f) => f.category === "video").reduce((s, f) => s + (f.size ?? 0), 0),
    complete: eventList.filter((e) => e.complete).length,
    filed: tracked.filter(Boolean).length,
    expected: tracked.length,
  };
  const storage = (children.get("") ?? [])
    .filter((c) => c.kind === "folder")
    .map((c) => ({ name: c.name.trim(), bytes: stats.get(c.path)?.bytes ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes);
  const recent = files
    .filter((f) => !isMedia(f) && f.modified)
    .sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? ""))
    .slice(0, 8);

  return { data, events: eventList, attention, albums, folders, children, stats, totals, health, storage, recent };
}

const built = new WeakMap<DriveData, { key: string; portal: Portal }>();

/**
 * The portal for this request, for a signed-in person only (others are sent
 * to /login). Rebuilt when the scan or snapshot file changes, or when an
 * event's "no bills" mark changes.
 */
export const getPortal = cache(async (): Promise<Portal> => {
  await connection();
  await requireUser();
  const [data, settings] = await Promise.all([loadDriveData(), getEventSettings()]);
  const key = [...settings.noBills].sort().join(",");
  let entry = built.get(data);
  if (!entry || entry.key !== key) {
    entry = { key, portal: buildPortal(data, settings) };
    built.set(data, entry);
  }
  return entry.portal;
});

/** Breadcrumb trail from the top folder to `folderPath`, walking parents (paths can contain "/"). */
export function breadcrumb(portal: Portal, folderPath: string): { name: string; path: string }[] {
  const trail: { name: string; path: string }[] = [];
  let cur = portal.folders.get(folderPath);
  while (cur) {
    trail.unshift({ name: cur.name.trim(), path: cur.path });
    cur = portal.folders.get(cur.parent);
  }
  return [{ name: portal.data.rootName || CLUB.shortName, path: "" }, ...trail];
}

export function searchItems(portal: Portal, query: string, limit = 120): DriveItem[] {
  const phrase = query.toLowerCase().trim();
  const words = phrase.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  // 3: the name contains the whole phrase; 2: every word is in the name; 1: words spread over name and folder.
  const score = (i: DriveItem) => {
    const name = i.name.toLowerCase();
    if (name.includes(phrase)) return 3;
    if (words.every((w) => name.includes(w))) return 2;
    const hay = `${name} ${i.parent.toLowerCase()}`;
    return words.every((w) => hay.includes(w)) ? 1 : 0;
  };
  return portal.data.items
    .map((item) => ({ item, s: score(item) }))
    .filter((r) => r.s > 0)
    .sort(
      (a, b) =>
        b.s - a.s ||
        Number(b.item.kind === "folder") - Number(a.item.kind === "folder") ||
        a.item.name.localeCompare(b.item.name),
    )
    .slice(0, limit)
    .map((r) => r.item);
}
