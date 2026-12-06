import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { completeAuth, getFolderId, scanDrive } from "@/lib/drive";
import { logActivity } from "@/lib/people";
import { can } from "@/lib/roles";

/** Google sends the user back here after the consent screen (connecting Drive, not signing in). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (user.mustChangePassword) return NextResponse.redirect(new URL("/welcome", request.url));
  if (!can(user.role, "setup")) return NextResponse.redirect(new URL("/setup", request.url));
  const params = request.nextUrl.searchParams;
  const [state, verifier] = (request.cookies.get("rac_oauth")?.value ?? "").split(".");
  const done = (query: string) => {
    const response = NextResponse.redirect(new URL(`/setup?${query}`, request.url));
    response.cookies.delete({ name: "rac_oauth", path: "/api/google" });
    return response;
  };

  if (params.get("error")) return done("error=denied");
  const code = params.get("code");
  if (!code || !state || !verifier || params.get("state") !== state) return done("error=state");

  try {
    await completeAuth(code, verifier);
    await logActivity(user.id, "setup.connect", null);
  } catch (e) {
    return done(`error=${encodeURIComponent((e as Error).message.slice(0, 200))}`);
  }

  // First sync straight away when the folder is already known; Setup has a button otherwise.
  if (await getFolderId()) {
    try {
      await scanDrive();
    } catch (e) {
      return done(`error=${encodeURIComponent(`Connected, but the first sync failed: ${(e as Error).message}`.slice(0, 200))}`);
    }
  }
  return done("connected=1");
}
