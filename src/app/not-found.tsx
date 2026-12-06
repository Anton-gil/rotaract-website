import { NotFoundView } from "@/components/not-found-view";

/** Unknown addresses, shown outside the portal frame. */
export default function NotFound() {
  return (
    <main id="main" className="mx-auto w-full max-w-[80rem] px-4 py-10 sm:px-8 lg:px-12">
      <NotFoundView />
    </main>
  );
}
