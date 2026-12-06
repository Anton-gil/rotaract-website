import { NextResponse, type NextRequest } from "next/server";
import { createSession, SESSION_COOKIE, sessionCookieOptions, siteOrigin } from "@/lib/auth";
import { readSignInCookie, SIGNIN_COOKIE, SIGNIN_COOKIE_PATH, verifyGoogleSignIn } from "@/lib/google-signin";
import { clearOwnPassword, findForSignIn, linkGoogle, recordSignIn } from "@/lib/people";

/** Google sends the person back here after they pick an account. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const saved = readSignInCookie(request.cookies.get(SIGNIN_COOKIE)?.value);
  const next = saved?.next ?? "/";

  const go = (path: string, session?: { token: string; expires: Date }) => {
    const response = NextResponse.redirect(new URL(path, siteOrigin()));
    response.cookies.delete({ name: SIGNIN_COOKIE, path: SIGNIN_COOKIE_PATH });
    if (session) response.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expires));
    return response;
  };
  const fail = (error: string) => go(`/login?error=${error}${next === "/" ? "" : `&next=${encodeURIComponent(next)}`}`);

  // Cancelled on Google's screen, or blocked there by the college's Google admin.
  if (params.get("error")) return fail("google-denied");
  const code = params.get("code");
  if (!saved || !code || code.length > 2048 || params.get("state") !== saved.state) return fail("google-state");

  const result = await verifyGoogleSignIn(code, saved.verifier, saved.nonce);
  if (!result.ok) {
    console.warn(`Google sign-in refused: ${result.reason}`);
    return fail(result.error);
  }

  const { email, sub, name } = result.identity;
  const person = await findForSignIn(email);
  if (!person || !person.active) return fail("google-unknown");
  if (person.googleSub && person.googleSub !== sub) return fail("google-mismatch");
  try {
    await linkGoogle(person.id, sub, name);
  } catch {
    // google_sub is unique: this Google account is already linked to another portal account.
    return fail("google-mismatch");
  }

  // "Forgot your password?": Google has just confirmed it is them, so the old one goes
  // (and every other session with it) and /welcome asks for a new one.
  const reset = saved.reset && !person.needsPassword;
  if (reset) await clearOwnPassword(person.id);

  const session = await createSession(person.id);
  await recordSignIn(person.id, "google");
  // The first Google sign-in is followed by choosing a password, before anything else.
  return go(person.needsPassword || reset ? "/welcome" : next, session);
}
