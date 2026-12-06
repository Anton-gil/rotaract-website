/**
 * A round initials avatar with a gold ring, used for the signed-in person in
 * the side nav, on the Account page and in the People list. Works in server
 * and client components.
 */

/** The first letter (or digit) of a word, or its first character. */
function firstLetter(word: string): string {
  const chars = Array.from(word);
  return chars.find((c) => c.toLowerCase() !== c.toUpperCase() || (c >= "0" && c <= "9")) ?? chars[0] ?? "";
}

/** "Jenni Laire" → "JL", "jennilairene" → "J". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = firstLetter(words[0]);
  const last = words.length > 1 ? firstLetter(words[words.length - 1]) : "";
  return (first + last).toUpperCase();
}

const SIZES = {
  sm: "size-10 text-base",
  md: "size-12 text-lg",
  lg: "size-20 text-3xl",
} as const;

export function Avatar({
  name,
  size = "md",
  faint = false,
}: {
  name: string;
  size?: keyof typeof SIZES;
  /** For removed people: a quiet ring instead of gold. */
  faint?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full border-2 p-[2px] ${faint ? "border-edge-strong" : "border-gold-400/70"} ${SIZES[size]}`}
    >
      <span
        className={`grid size-full place-items-center rounded-full bg-surface-2 font-display font-bold uppercase leading-none ${
          faint ? "text-fg-faint" : "text-gold-300"
        }`}
      >
        {initials(name)}
      </span>
    </span>
  );
}
