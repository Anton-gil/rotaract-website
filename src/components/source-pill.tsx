import Link from "next/link";
import { connection } from "next/server";
import { getStatus } from "@/lib/drive";
import { formatDate, timeAgo } from "@/lib/format";

/**
 * Where the data comes from: live Drive (a red "live" dot, like a broadcast)
 * or the saved snapshot. Links to Setup.
 */
export async function SourcePill({ compact = false }: { compact?: boolean }) {
  await connection();
  const status = await getStatus();
  const live = status.source === "live";
  const label = live ? "Live" : status.source === "snapshot" ? "Snapshot" : "No data";
  const when = live ? `synced ${timeAgo(status.asOf, status.checkedAt)}` : status.asOf ? formatDate(status.asOf) : "";

  return (
    <Link
      href="/setup"
      title={live ? "Reading the club Drive through your Google account" : "Showing the saved Drive inventory. Connect Google Drive for live data."}
      className="inline-flex max-w-full items-center gap-2 text-xs text-fg-muted hover:text-fg"
    >
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${live ? "bg-flame-600" : "bg-fg-faint"}`} />
      <span className="truncate">
        <span className={`font-semibold ${live ? "text-flame-400" : "text-fg"}`}>{label}</span>
        {!compact && when && <span className="text-fg-faint"> · {when}</span>}
      </span>
    </Link>
  );
}

export function SourcePillSkeleton({ compact = false }: { compact?: boolean }) {
  return <span className={`inline-block h-4 rounded-full bg-surface-2 ${compact ? "w-16" : "w-36"}`} />;
}
