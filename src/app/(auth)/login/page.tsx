import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CLUB } from "@/config/club";
import { getCurrentUser, safeNext } from "@/lib/auth";
import { googleConfig } from "@/lib/drive";
import { TEXT_LINK } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/** Messages for ?error= from the Google sign-in (see api/auth/google/callback). */
const GOOGLE_ERRORS = new Map([
  ["google-denied", "Google sign-in was cancelled or blocked. Try again, or use your e-mail and password."],
  ["google-state", "That Google sign-in took too long or started in another tab. Try again."],
  ["google-failed", "Google sign-in didn't work. Try again, or use your e-mail and password."],
  ["google-unknown", `That Google account has no portal account. Use your @${CLUB.emailDomain} account, or ask the President to add you.`],
  ["google-mismatch", "Your portal account is linked to a different Google account. Use your e-mail and password instead."],
  ["google-config", "Google sign-in isn't set up yet. Use your e-mail and password."],
]);

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <>
      <h1 className="mb-6 text-center font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight text-fg sm:text-6xl">Sign in</h1>
      <Suspense fallback={<div aria-busy className="h-96 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
        <Login searchParams={props.searchParams} />
      </Suspense>
      <div className="mt-6 space-y-2 text-center text-sm leading-relaxed text-fg-muted">
        <p>
          First time here? Continue with Google using your @{CLUB.emailDomain} account. You&rsquo;ll choose a password straight
          after, for signing in with your e-mail next time.
        </p>
        <p>
          Forgot your password?{" "}
          <a href="/api/auth/google?reset=1" className={TEXT_LINK}>
            Reset it with Google
          </a>
          .
        </p>
      </div>
    </>
  );
}

async function Login({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const one = (key: string) => (typeof sp[key] === "string" ? (sp[key] as string) : "");
  const next = safeNext(one("next"));

  const user = await getCurrentUser();
  if (user) redirect(user.needsPassword ? "/welcome" : next);

  const googleHref = googleConfig().ready ? `/api/auth/google${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}` : null;
  return <LoginForm next={next} googleHref={googleHref} notice={GOOGLE_ERRORS.get(one("error"))} />;
}
