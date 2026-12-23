# Design System — SylloKite

## Visual World & Mode Split

SylloKite pairs an editorial **Academic Studio** light palette (warm archival paper canvas `#f7f6f2`, pure white cards `#ffffff`, deep charcoal ink `#111827`, Scholar Cobalt `#1d4ed8` primary actions, and warm Amber `#fef3c7` / `#78350f` citation highlights) with a **Midnight Study Desk** dark mode (`#0b111d` canvas, `#131c2e` surface, `#2563eb` primary, `#93c5fd` links, `#fde68a` highlights).

- **Persuade (`/`):** Asymmetric 2-column landing viewport leading with the live interactive citation specimen beside the PDF upload dropzone.
- **Operate (`/workspace/[id]`, `/pack/[id]`, `/dashboard`, `/history`, `/login`, `/signup`):** Predictable split-screen / tabbed layouts, tabular numeric readouts, semantic state tokens, and light print preservation.

## Typography

- **Display:** `Source Serif 4` (`--font-display`) — editorial titles on `/` hero, auth headings, and study pack headings (`text-wrap: balance`).
- **UI & Body Sans:** `Be Vietnam Pro` (`--font-sans`) — full `latin` + `vietnamese` diacritic coverage across controls, chat, and summaries (`text-wrap: pretty`, `max-w-[58ch]` prose measure).
- **Mono & Citations:** `JetBrains Mono` (`--font-mono`, `tabular-nums`) — `[p. X]` citation badges, page counters, scores, and token counts.

## Elevation, Motion & Accessibility

- Single elevation layer per card (`1px solid var(--sk-line)` + optional `shadow-xs`, no nested bordered cards).
- Explicit `:focus-visible` `2px` accent rings, `Esc` dismissal + `role="dialog"` on modals/drawers, `>= 4.5:1` input placeholder contrast, and `prefers-reduced-motion` static fallback for page-level highlight rings.
