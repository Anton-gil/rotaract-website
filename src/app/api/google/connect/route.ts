import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createAuthRequest, googleConfig } from "@/lib/drive";
import { can } from "@/lib/roles";

/** Starts connecting a Google account for Drive access. President and System admin only. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (user.mustChangePassword) return NextResponse.redirect(new URL("/welcome", request.url));
  if (!can(user.role, "setup")) return NextResponse.redirect(new URL("/setup", request.url));

  const cfg = googleConfig();
  if (!cfg.ready) return NextResponse.redirect(new URL("/setup?error=config", request.url));

  // The state cookie must be set on the same host Google sends the user back to.
  const origin = new URL(cfg.redirectUri).origin;
  if (request.nextUrl.origin !== origin) return NextResponse.redirect(new URL("/api/google/connect", origin));

  const { url, cookie } = createAuthRequest();
  const response = NextResponse.redirect(url);
  response.cookies.set("rac_oauth", cookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: "/api/google",
    maxAge: 600,
  });
  return response;
}
