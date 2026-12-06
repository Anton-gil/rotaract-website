"use server";

import { refresh } from "next/cache";
import { NotAllowedError, requirePermission } from "@/lib/auth";
import { setNoBills } from "@/lib/event-settings";
import { getPortal } from "@/lib/portal";

/** Marks an event as having no bills (or needing them again). Treasurer, President and System admin only. */
export async function setNoBillsAction(slug: string, noBills: boolean): Promise<{ error?: string }> {
  if (typeof slug !== "string" || typeof noBills !== "boolean") return { error: "Something went wrong. Reload and try again." };
  let userId: number;
  try {
    userId = (await requirePermission("bills")).id;
  } catch (e) {
    if (e instanceof NotAllowedError) return { error: "Only the Treasurer and the President can change this." };
    throw e;
  }
  const event = (await getPortal()).events.find((e) => e.slug === slug);
  if (!event?.billsAsked) return { error: "That event doesn't track bills." };
  await setNoBills(slug, noBills, userId);
  refresh();
  return {};
}
