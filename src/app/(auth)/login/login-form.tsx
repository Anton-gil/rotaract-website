"use client";

import { useActionState } from "react";
import { CLUB } from "@/config/club";
import { BUTTON_STYLES, cardClass } from "@/components/ui";
import { signInAction, type SignInState } from "../actions";

const BIG_BUTTON =
  "inline-flex w-full items-center justify-center gap-3 rounded-full px-6 py-3.5 text-base font-semibold transition-colors";
// text-base keeps phones from zooming in on focus.
const INPUT =
  "w-full min-w-0 rounded-full border border-edge bg-surface-2 px-5 py-3 text-base text-fg placeholder:text-fg-faint focus:border-gold-400";
const LABEL = "mb-1.5 block pl-5 text-sm font-medium text-fg-muted";

export function LoginForm({ next, googleHref, notice }: { next: string; googleHref: string | null; notice?: string }) {
  // A message from the Google flow shows until the form is first sent.
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, { error: notice });

  return (
    <div className={`${cardClass()} p-5 sm:p-6`}>
      <div role="alert">
        {state.error && (
          <p className="mb-5 flex items-start gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-fg">
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{state.error}</span>
          </p>
        )}
      </div>

      {googleHref && (
        <>
          {/* A plain link, not next/link: this starts a full-page redirect to Google. */}
          <a href={googleHref} className={`${BIG_BUTTON} ${BUTTON_STYLES.secondary}`}>
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-fg">
              <GoogleMark />
            </span>
            Continue with Google
          </a>
          <div className="my-5 flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.14em] text-fg-faint">
            <span aria-hidden className="h-px flex-1 bg-edge" />
            or
            <span aria-hidden className="h-px flex-1 bg-edge" />
          </div>
        </>
      )}

      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div>
          <label htmlFor="email" className={LABEL}>
            College e-mail
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            placeholder={`you@${CLUB.emailDomain}`}
            defaultValue={state.email}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor="password" className={LABEL}>
            Password
          </label>
          <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={128} className={INPUT} />
        </div>
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className={`${BIG_BUTTON} mt-2 disabled:cursor-wait disabled:opacity-70 ${BUTTON_STYLES.primary}`}
        >
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-4">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z" />
      <path fill="#FBBC05" d="M10.4 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.8-6z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
