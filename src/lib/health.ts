/**
 * The Admin page's health checks: is each part the portal needs set up and
 * answering? Every check catches its own failure, so one broken part never
 * hides the others. The details are for System admins only.
 *
 * Server only.
 */
import { adminEmails } from "@/lib/admins";
import { siteOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { driveJson, getStatus, googleConfig } from "@/lib/drive";
import { formatNumber, plural, timeAgo } from "@/lib/format";
import { signInRedirectUri } from "@/lib/google-signin";

export type Check = { label: string; ok: boolean; value: string; detail?: string };

export type Health = {
  checks: Check[];
  /** The addresses that must be listed under the Google client's "Authorised redirect URIs". */
  redirectUris: string[];
};

const reason = (e: unknown) => (e instanceof Error ? e.message : "Unknown error").slice(0, 300);

async function database(): Promise<Check> {
  const started = performance.now();
  try {
    const d = await getDb();
    const [r] = await d.query<{ n: number }>("SELECT count(*)::int AS n FROM users");
    const ms = Math.round(performance.now() - started);
    return {
      label: "Database",
      ok: true,
      value: d.kind === "neon" ? "Online (Neon)" : "This computer (data/pglite)",
      detail: `${plural(r?.n ?? 0, "account")} · answered in ${ms} ms`,
    };
  } catch (e) {
    return { label: "Database", ok: false, value: "Not reachable", detail: reason(e) };
  }
}

function hosting(): Check {
  const origin = siteOrigin();
  const onVercel = Boolean(process.env.VERCEL);
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin);
  if (onVercel && (local || !origin.startsWith("https:"))) {
    return {
      label: "Site address",
      ok: false,
      value: origin,
      detail: "GOOGLE_REDIRECT_URI still points at this computer. Set it to https://<your site>/api/google/callback in Vercel, then redeploy.",
    };
  }
  return { label: "Site address", ok: true, value: origin, detail: onVercel ? "Running on Vercel" : "Running on this computer" };
}

function googleKeys(): Check {
  const cfg = googleConfig();
  return cfg.ready
    ? { label: "Google keys", ok: true, value: "Set", detail: "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_SECRET" }
    : { label: "Google keys", ok: false, value: `Missing: ${cfg.missing.join(", ")}`, detail: "Google sign-in and Drive stay off until these are set." };
}

function admins(): Check {
  const list = [...adminEmails()];
  return list.length > 0
    ? { label: "Admins in ADMIN_EMAILS", ok: true, value: plural(list.length, "address", "addresses"), detail: list.join(", ") }
    : {
        label: "Admins in ADMIN_EMAILS",
        ok: false,
        value: "None",
        detail: "Add the maintainer's @licet.ac.in address, so someone can always reach this page.",
      };
}

async function drive(now: number): Promise<Check[]> {
  let status: Awaited<ReturnType<typeof getStatus>>;
  try {
    status = await getStatus();
  } catch (e) {
    return [{ label: "Google Drive", ok: false, value: "Can't read the connection", detail: reason(e) }];
  }

  const items = `${formatNumber(status.itemCount)} items in “${status.rootName}”`;
  // Online the list syncs by itself every day (vercel.json), so an old one means that stopped working.
  const stopped = Boolean(process.env.VERCEL) && now - Date.parse(status.asOf ?? "") > 2 * 24 * 60 * 60 * 1000;
  const list: Check =
    status.source === "live"
      ? {
          label: "Drive list",
          ok: !stopped,
          value: `Synced ${timeAgo(status.asOf, now)}`,
          detail: stopped ? `${items}. The daily sync isn't working: look for the reason under Activity, or press Sync again on Setup.` : items,
        }
      : {
          label: "Drive list",
          ok: false,
          value: "Not synced yet",
          detail: status.folderId ? "Sync it on the Setup page." : "Choose the club folder on the Setup page first.",
        };

  if (!status.connected) {
    return [{ label: "Google Drive", ok: false, value: "Not connected", detail: "The President connects the club account on the Setup page." }, list];
  }

  const who = status.clubAccount === false ? "not the club account" : status.clubAccount ? "the club account" : "account not recorded";
  const since = status.connectedAt ? `connected ${timeAgo(status.connectedAt, now)}` : "connected";
  try {
    // A real request, so an expired or revoked connection shows up here and not in front of members.
    await driveJson("about?fields=user(displayName)");
    return [
      {
        label: "Google Drive",
        ok: status.access === "write",
        value: status.access === "write" ? "Working, can upload" : "Working, read-only",
        detail:
          status.access === "write"
            ? `${since}, ${who}`
            : `${since}, ${who}. Uploads need the President to reconnect with upload access on Setup.`,
      },
      list,
    ];
  } catch (e) {
    return [
      {
        label: "Google Drive",
        ok: false,
        value: "Not working",
        detail: `${reason(e)} If this happens about a week after connecting, the Google app is still in Testing: see docs/DEPLOY.md.`,
      },
      list,
    ];
  }
}

export async function healthChecks(now: number): Promise<Health> {
  const [db, driveChecks] = await Promise.all([database(), drive(now)]);
  return {
    checks: [db, hosting(), googleKeys(), admins(), ...driveChecks],
    redirectUris: [signInRedirectUri(), googleConfig().redirectUri],
  };
}
