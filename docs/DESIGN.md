# Design rules: RAC LICET portal

The look is a dark, sporty club app, modelled on modern sports apps:
near-black maroon screens with a soft maroon glow at the top, gold as the one
bright accent, big condensed type for names and numbers, round controls, and
rounded cards. Office bearers mostly use it on phones, so design for 375px
first.

## Name

Use **Rotaract Club of LICET** in full, or **RAC LICET** for short (`CLUB.name`
and `CLUB.shortName` in `src/config/club.ts`). Never write "Rotaract LICET",
and never invent product names or taglines (no "Torch", no "club desk").

## Documents: ticks, not progress

A document is either filed or not. Never show progress bars, rings or
percentages for documents. Use the components in `src/components/ui.tsx`:

- `DocMark`: filed is a gold disc with a dark tick, waiting for review is a thin gold ring with a gold centre dot, missing is an empty flame ring, and not needed is a faint dashed ring. A document an approver sent back counts as missing: it gets the flame ring and one line of flame text with the note.
- Owed and late: one line of plain text under the document ("Asha · Due 18 Oct", "Asha · 3 days late"). Late is flame text; never a badge or a countdown bar.
- `DocStrip`: the six documents as round marks with short names underneath, like a day picker. Use it in cards and headers.
- `DocChecklist`: the six documents as a list.
- `Scoreline`: filed against missing, set like a match score ("4 : 2"), with an optional middle slot for a date. These are counts, not progress.
- `EventStatus`: "Complete" with a gold tick, or a flame dot with "2 missing".

## Building blocks (all in ui.tsx)

| Need | Use |
|---|---|
| Page title | `PageHeader`: condensed capitals, optional round back button, eyebrow, description and actions |
| Block heading ("Top events ... View all") | `Section` |
| Card | `Card`, with tone `default` (dark), `gold` (one featured card per page, dark text), `alert` or `inset` |
| Card with a title row | `Panel` |
| Tabs and filters | `PillTabs`: the active tab is a gold pill, and counts are plain numbers after the label |
| Buttons | `LinkButton` or `SubmitButton`: `primary` (a gold pill like "Get started"), `secondary` (a dark pill like "Log in"), `ghost` (outline, for use on gold) |
| Round icon button (back, search, open ↗) | `IconButton` |
| Horizontal row of circles (albums, events, people) | `RingAvatar` inside a `scroll-row` container |
| Files | `FileRow` and `FileIcon` (round dark badge) |
| Snapshot notice | `SnapshotNote` (a "Key plays ↗"-style row) |
| Text link | `TEXT_LINK` |

## Colour

The theme tokens are in `src/app/globals.css`.

- **Surfaces:** `bg` (page), `surface` (cards), `surface-2` and `surface-3` (insets, inputs, chips of the UI), `edge` and `edge-strong` (borders).
- **Text:** `fg`, `fg-muted` and `fg-faint`. On gold, use `on-gold`.
- **Gold** (`gold-400`, `gold-300` for text) is the accent: active states, filed ticks, the primary button and the one featured card.
- **Flame** (`flame-400`/`flame-500` text, `flame-600` dots) means missing, owed or member-owned (a risk). The red "live" dot is `flame-600`.
- **Navy** (`navy-300` text) means club-owned.
- **SDG colours** are the one exception to "no rainbow": `SdgMark` draws each UN Sustainable Development Goal as a square in its official colour with its number, because people recognise the goals by those colours. Use them only through `SdgMark`, never for anything else. In the event form the goals not picked are greyed out.

Keep one bright thing per area. Gold should feel special.

## Type

- **Names, titles and numbers:** `font-display` (Barlow Condensed), bold, often uppercase.
  - Scores and figures are big: `text-5xl` to `text-7xl`, with `tabular`.
- **Body:** Plus Jakarta Sans.
  - Labels are `text-sm`; meta text is `text-xs text-fg-faint`.

## Shape

- **Cards:** `rounded-[var(--radius-card)]` (28px).
- **Insets and rows:** `rounded-2xl`.
- **Buttons, tabs, inputs and avatars:** `rounded-full`.
- **Spacing:** generous padding (`p-5` / `p-6`) and `gap-3` to `gap-4` between cards.

## Don't

- **Small tinted status tags** such as "No poster" or "Latest" chips. Status is a mark, a dot or coloured text. Pills are only for things you press (tabs, filters, buttons, nav).
- **Pills inside pills, and count bubbles.**
- **Rainbow colours, purple/blue gradients, or gradient text.** The only gradient is the maroon glow behind the top of the page. (SDG squares are the one allowed exception; see Colour.)
- **Entrance animations, bouncing or pulsing,** except loading skeletons.
- **Emoji, and hype copy** such as "All clear!" or "Unlock". Keep copy plain, specific and short, with real names and real counts.

## Layout

- **Single-column grids:** use `grid-cols-1`, so long text can truncate on phones.
- **`sr-only` inside scroll containers:** put `relative` on any element that holds `sr-only` text inside an `overflow-x-auto` container.
- **Width:** test at 375px. The page must never scroll sideways; only `scroll-row` rows and tables scroll inside themselves.
- **Bottom clearance:** the phone nav floats at the bottom, so `main` already has bottom padding. Don't put fixed elements there.
