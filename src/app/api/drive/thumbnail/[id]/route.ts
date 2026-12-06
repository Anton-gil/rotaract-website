import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { fetchThumbnail, isKnownFile } from "@/lib/drive";

const SIZES = [200, 400, 800, 1600];

/**
 * Read-only image proxy for Drive thumbnails. Only files from the scanned club
 * folder are served, and only Google's thumbnail host is ever fetched.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/drive/thumbnail/[id]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (user.mustChangePassword) return new Response("Choose your own password first", { status: 403 });
  const { id } = await ctx.params;
  if (!/^[\w-]{10,100}$/.test(id)) return new Response("Bad file id", { status: 400 });
  if (!(await isKnownFile(id))) return new Response("Not found", { status: 404 });

  const asked = Number(request.nextUrl.searchParams.get("s") ?? 400);
  const size = SIZES.find((s) => s >= asked) ?? SIZES[SIZES.length - 1];

  try {
    const image = await fetchThumbnail(id, size);
    if (!image?.body) return new Response("No preview", { status: 404 });
    return new Response(image.body, {
      headers: {
        "content-type": image.headers.get("content-type") ?? "image/jpeg",
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response("Preview unavailable", { status: 502 });
  }
}
