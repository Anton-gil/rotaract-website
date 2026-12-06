"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
import { BUTTON_BASE, BUTTON_STYLES } from "@/components/ui";

/** A form button that shows a busy label while its server action runs. */
export function SubmitButton({
  children,
  busy,
  variant = "primary",
}: {
  children: ReactNode;
  busy: string;
  variant?: "primary" | "secondary" | "danger";
}) {
  const { pending } = useFormStatus();
  const styles =
    variant === "danger" ? "border border-flame-600/50 text-flame-400 hover:border-flame-500 hover:bg-flame-600/10" : BUTTON_STYLES[variant];
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={`${BUTTON_BASE} disabled:cursor-wait disabled:opacity-70 ${styles}`}
    >
      {pending ? busy : children}
    </button>
  );
}
