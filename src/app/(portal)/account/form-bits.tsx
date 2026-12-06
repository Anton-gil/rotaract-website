/**
 * Small form pieces shared by the Account and People pages: round inputs and
 * selects, and the one-line message a server action sends back. No hooks, so
 * they work in server and client components.
 */
import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { DocMark } from "@/components/ui";

/** What the Account and People server actions return to useActionState. */
export type FormState = { ok?: string; error?: string };

export const INPUT =
  "w-full min-w-0 rounded-full border border-edge bg-surface-2 px-4 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-gold-400 disabled:cursor-not-allowed disabled:opacity-60";

export const LABEL = "mb-1.5 block text-sm font-medium text-fg-muted";

/** The outline flame button, matching SubmitButton's "danger" variant, for buttons that aren't submit buttons. */
export const DANGER_BUTTON = "border border-flame-600/50 text-flame-400 hover:border-flame-500 hover:bg-flame-600/10";

/** A round native select with a chevron. `className` sizes the wrapper. */
export function Select({ className = "", children, ...props }: ComponentProps<"select">) {
  return (
    <span className={`relative block min-w-0 ${className}`}>
      <select {...props} className={`${INPUT} cursor-pointer appearance-none pr-10`}>
        {children}
      </select>
      <ChevronDown
        aria-hidden
        strokeWidth={2}
        className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
      />
    </span>
  );
}

/** "Saved." with a gold tick, or an error after a flame dot. The live region is always there, so screen readers hear changes. */
export function FormMessage({ state, className = "" }: { state: FormState; className?: string }) {
  return (
    <div aria-live="polite" className={className}>
      {state.error ? (
        <p className="flex items-start gap-2 text-sm font-medium text-flame-400">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-flame-600" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{state.error}</span>
        </p>
      ) : state.ok ? (
        <p className="flex items-start gap-2 text-sm text-fg">
          <span className="mt-0.5">
            <DocMark state="filed" size="sm" />
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{state.ok}</span>
        </p>
      ) : null}
    </div>
  );
}
