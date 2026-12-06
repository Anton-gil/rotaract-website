import Image from "next/image";
import { CLUB } from "@/config/club";

/** Sign-in screens: the club's mark and one narrow centred column, with no sidebar or nav. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10 sm:py-16">
      <div className="mb-7 flex flex-col items-center text-center">
        <span className="grid shrink-0 place-items-center rounded-full border-2 border-gold-400/70 p-1">
          <Image src="/brand/emblem.png" alt="" width={80} height={80} preload className="rounded-full" />
        </span>
        <p className="mt-4 font-display text-4xl font-bold uppercase leading-none tracking-[0.08em] text-gold-400">{CLUB.shortName}</p>
        <p className="mt-1.5 text-sm text-fg-muted">{CLUB.name}</p>
      </div>
      {children}
    </main>
  );
}
