"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { disconnect, extractFolderId, saveFolderId, scanDrive } from "@/lib/drive";
import { logActivity } from "@/lib/people";
import { setupNoteCookie } from "@/lib/setup-note";

// Setup actions: President and System admin only. requirePermission throws for anyone else.
// Each calls refresh() before it redirects: a redirect alone redraws the page but not the
// layout around it, so the side nav would keep showing the old "synced … ago".

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 200);

export async function saveFolderAction(formData: FormData) {
  const user = await requirePermission("setup");
  const id = extractFolderId(String(formData.get("folder") ?? ""));
  if (!id) redirect("/setup?error=folder");
  await saveFolderId(id);
  await logActivity(user.id, "setup.folder", null);
  refresh();
  redirect("/setup?saved=folder");
}

export async function syncAction() {
  const user = await requirePermission("setup");
  let query: string;
  try {
    const result = await scanDrive();
    await logActivity(user.id, "setup.sync", `${result.count} items`);
    query = `synced=${result.count}`;
  } catch (e) {
    // The reason goes in a short-lived cookie, never in the link.
    (await cookies()).set(setupNoteCookie(message(e)));
    query = "error=detail";
  }
  refresh();
  redirect(`/setup?${query}`);
}

export async function disconnectAction() {
  const user = await requirePermission("setup");
  await disconnect();
  await logActivity(user.id, "setup.disconnect", null);
  refresh();
  redirect("/setup?disconnected=1");
}
