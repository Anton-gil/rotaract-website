"use client";

import { useActionState } from "react";
import { BUTTON_STYLES, cardClass } from "@/components/ui";
import { setFirstPasswordAction, type WelcomeState } from "../actions";

const BIG_BUTTON =
  "inline-flex w-full items-center justify-center gap-3 rounded-full px-6 py-3.5 text-base font-semibold transition-colors";
// text-base keeps phones from zooming in on focus.
const FIELD = "w-full min-w-0 rounded-full border border-edge bg-surface-2 px-5 py-3 text-base placeholder:text-fg-faint focus:border-gold-400";
const INPUT = `${FIELD} text-fg`;
const LABEL = "mb-1.5 block pl-5 text-sm font-medium text-fg-muted";
const HINT = "mt-1.5 pl-5 text-xs text-fg-faint";

export function WelcomeForm({ email, name, minLength }: { email: string; name: string; minLength: number }) {
  const [state, action, pending] = useActionState<WelcomeState, FormData>(setFirstPasswordAction, {});

  return (
    <form action={action} className={`${cardClass()} space-y-4 p-5 sm:p-6`}>
      <div role="alert">
        {state.error && (
          <p className="mb-1 flex items-start gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-fg">
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{state.error}</span>
          </p>
        )}
      </div>

      <div>
        <label htmlFor="email" className={LABEL}>
          College e-mail
        </label>
        {/* Read-only; it tells password managers which account the new password is for. */}
        <input id="email" name="email" type="email" autoComplete="username" value={email} readOnly className={`${FIELD} text-fg-muted`} />
      </div>

      <div>
        <label htmlFor="name" className={LABEL}>
          Your name
        </label>
        <input
          id="name"
          name="name"
          autoComplete="name"
          required
          maxLength={80}
          defaultValue={state.name ?? name}
          aria-describedby="name-hint"
          className={INPUT}
        />
        <p id="name-hint" className={HINT}>
          As it should appear on reports.
        </p>
      </div>

      <div>
        <label htmlFor="password" className={LABEL}>
          New password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={minLength}
          maxLength={128}
          aria-describedby="password-hint"
          className={INPUT}
        />
        <p id="password-hint" className={HINT}>
          At least {minLength} characters, and not the starting password.
        </p>
      </div>

      <div>
        <label htmlFor="confirm" className={LABEL}>
          Type it again
        </label>
        <input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={minLength}
          maxLength={128}
          className={INPUT}
        />
      </div>

      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={`${BIG_BUTTON} mt-2 disabled:cursor-wait disabled:opacity-70 ${BUTTON_STYLES.primary}`}
      >
        {pending ? "Saving…" : "Save and continue"}
      </button>
    </form>
  );
}
