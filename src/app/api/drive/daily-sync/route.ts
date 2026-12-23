import { connection } from "next/server";
import { claimDailySync, driveAccess, getFolderId, scanDrive } from "@/lib/drive";
import { logActivity } from "@/lib/people";

/**
 * The daily sync. Vercel opens this address once a day (vercel.json), with no
 * one signed in, so src/proxy.ts lets it through. Anyone else opening it can
 * do no harm: it does what the Sync button does, at most once every few
 * hours, and the answer says nothing about the club or its Drive.
 */
export async function GET() {
  await connection();
  const [access, folderId] = await Promise.all([driveAccess(), getFolderId()]);
  if (!access || !folderId || !(await claimDailySync())) return Response.json({ synced: false });

  try {
    const { count } = await scanDrive();
    await logActivity(null, "setup.sync", `${count} items`);
    return Response.json({ synced: true });
  } catch (e) {
    const reason = (e instanceof Error ? e.message : "Something went wrong.").slice(0, 200);
    console.error("The daily Drive sync failed.", reason);
    await logActivity(null, "setup.sync-failed", reason);
    return Response.json({ synced: false }, { status: 500 });
  }
}
