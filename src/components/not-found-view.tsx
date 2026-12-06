import { LinkButton } from "@/components/ui";

/** The 404 message, used inside the portal frame and on its own. */
export function NotFoundView() {
  return (
    <section aria-labelledby="not-found-title" className="flex min-h-[55dvh] flex-col justify-center py-8">
      <p className="text-sm font-medium text-fg-muted">Error 404</p>
      <h1
        id="not-found-title"
        className="mt-3 font-display text-[4.75rem] font-bold uppercase leading-[0.86] tracking-tight sm:text-8xl xl:text-9xl"
      >
        <span className="block text-fg">Not in</span>{" "}
        <span className="block text-gold-400">the Drive</span>
      </h1>
      <p className="mt-5 max-w-md text-[15px] leading-relaxed text-fg-muted">
        This page may have been renamed or moved, or the link may be mistyped.
      </p>
      <div className="mt-7">
        <LinkButton href="/">Back to the overview</LinkButton>
      </div>
    </section>
  );
}
