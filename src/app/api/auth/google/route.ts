import { NextResponse, type NextRequest } from "next/server";
import { safeNext, siteOrigin } from "@/lib/auth";
import { googleConfig } from "@/lib/drive";
import { createSignInRequest, SIGNIN_COOKIE, signInCookieOptions } from "@/lib/google-signin";

/** Starts "Continue with Google" from the sign-in page. `?reset=1` is "Forgot your password?". */
export function GET(request: NextRequest) {
  if (!googleConfig().ready) return NextResponse.redirect(new URL("/login?error=google-config", request.url));

  // The cookie must be set on the same host Google sends the person back to.
  const origin = siteOrigin();
  if (request.nextUrl.origin !== origin) return NextResponse.redirect(new URL(`/api/auth/google${request.nextUrl.search}`, origin));

  const params = request.nextUrl.searchParams;
  const { url, cookie } = createSignInRequest(safeNext(params.get("next")), params.get("reset") === "1");
  const response = NextResponse.redirect(url);
  response.cookies.set(SIGNIN_COOKIE, cookie, signInCookieOptions());
  return response;
}
