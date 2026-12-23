import { NextResponse, type NextRequest } from "next/server";

/*
 * An optimistic check only: it looks for the session cookie, not at the
 * database. Every page, server action and route handler checks the session
 * itself (src/lib/auth.ts), so a stale cookie gets through here and is
 * stopped there.
 */

// Same name as SESSION_COOKIE in src/lib/auth.ts. Not imported, so the proxy doesn't pull in the database.
const SESSION_COOKIE = "rac_session";
// The daily sync is opened by Vercel's schedule, which has no session (src/app/api/drive/daily-sync).
const PUBLIC = new Set(["/login", "/api/auth/google", "/api/auth/google/callback", "/api/drive/daily-sync"]);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC.has(pathname) || request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  // Server actions are POSTs to the page; they check the session themselves and
  // redirect to /login in a way the client understands, which an HTTP redirect here would break.
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except Next's own files, the brand images and any request for a file with an extension.
  matcher: ["/((?!_next/|__nextjs|brand/|favicon\\.ico$|.*\\.[^/]+$).*)"],
};
