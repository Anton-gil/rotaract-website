import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { googleConfig } from "@/lib/drive";
import { PASSWORD_MIN } from "@/lib/password";
import { TEXT_LINK } from "@/components/ui";
import { signOutAction } from "../actions";
import { WelcomeForm } from "./welcome-form";

export const metadata: Metadata = { title: "Set your password" };

export default function WelcomePage() {
  return (
    <>
      <h1 className="text-center font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight text-fg sm:text-6xl">
        Set your password
      </h1>
      <Suspense fallback={<div aria-busy className="mt-6 h-[34rem] animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
        <Welcome />
      </Suspense>
    </>
  );
}

async function Welcome() {
  const user = await requireUser({ allowStartingPassword: true });
  if (!user.mustChangePassword) redirect("/");
  const first = user.name?.trim().split(/\s+/)[0];

  return (
    <>
      <p className="mb-6 mt-3 text-center text-[15px] leading-relaxed text-fg-muted">
        Welcome{first ? `, ${first}` : ""}. Choose your own password before you go on.
        {googleConfig().ready ? " You can sign in with it or with Google." : ""}
      </p>
      <WelcomeForm email={user.email} name={user.name ?? ""} minLength={PASSWORD_MIN} />
      <form action={signOutAction} className="mt-6 text-center text-sm text-fg-muted">
        Not you?{" "}
        <button type="submit" className={TEXT_LINK}>
          Sign out
        </button>
      </form>
    </>
  );
}
