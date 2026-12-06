"use client";

import { useId, useOptimistic, useState, useTransition } from "react";

/**
 * "No bills for this event": a switch on the Bills card. When on, Bills
 * counts as not needed for that event everywhere in the portal.
 */
export function BillsSwitch({
  noBills,
  note,
  action,
}: {
  noBills: boolean;
  /** Who turned it on and when, e.g. "Marked by Vibin on 3 Dec". */
  note?: string | null;
  action: (noBills: boolean) => Promise<{ error?: string }>;
}) {
  const [on, setOn] = useOptimistic(noBills);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const toggle = () => {
    const next = !on;
    setError(null);
    startTransition(async () => {
      setOn(next);
      const result = await action(next);
      if (result.error) setError(result.error);
    });
  };

  return (
    <div className="flex items-start gap-3 rounded-2xl bg-surface-2 p-4">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        aria-busy={pending}
        disabled={pending}
        onClick={toggle}
        className={`mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:cursor-wait ${
          on ? "border-gold-400 bg-gold-400" : "border-edge-strong bg-surface hover:border-fg-faint"
        }`}
      >
        <span
          aria-hidden
          className={`size-5 rounded-full transition-transform ${on ? "translate-x-[1.4rem] bg-on-gold" : "translate-x-1 bg-fg-muted"}`}
        />
      </button>
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-sm font-semibold text-fg">
          No bills for this event
        </p>
        <p id={`${id}-hint`} className="mt-0.5 text-xs leading-relaxed text-fg-faint">
          {on
            ? (note ?? "Bills count as not needed for this event.")
            : "Turn this on when nothing was spent. Bills then count as not needed."}
        </p>
        {error && (
          <p role="alert" className="mt-1 text-xs font-medium text-flame-400">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
