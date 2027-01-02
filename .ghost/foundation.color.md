---
for: Choosing or applying color, status color, or the accent on any screen.
materials:
  - apps/web/src/warpcore-theme.css
  - apps/web/src/app-extension.css
  - packages/contracts/src/states.ts
  - docs/research/2026-11-22-visual-review/design-system-proposal.md
  - https://www.figma.com/design/nmLJwY8cugquuZqs8xyZr9
---

Draft, inferred on 2026-12-10 from the design system proposal and
`warpcore-theme.css`. Not yet confirmed by Sean.

## Usage

Color is a role, never a taste. Unicron owns the neutrals, inks, lines, and
status colors. Warpcore owns one thing: its violet accent, declared in
`warpcore-theme.css` for both grounds (graphite, the dark ground, and stone,
the light ground).

Surfaces are near-neutral layers a few percent apart: darkest at the window
edge, lighter where you work, lightest in popovers. Lines, hover, and selected
fills are the text color at low opacity, so they work on any layer.

## Rules

- Every color comes from a Unicron role or a Warpcore `--c-*` alias of one.
  No raw values in app code (`pnpm lint:tokens` measures this).
- The accent appears rarely: the one main action, links, the selected thread
  mark, your own message. Never as a selection block or a section fill.
- Status uses the five shared states (Needs you, Working, Done, Failed, Idle).
  Each is a mark plus a word, never color alone. See `packages/contracts/src/states.ts`.
- Needs you is purple, and only that. Yellow means a warning. In both, a message
  is soft; a button or a count is solid.
- Banners stay neutral with a colored mark. No filled status blocks.
- Both grounds are declared themes. Dark is not a default to reach for; it is
  one of the two grounds the person chooses.
- Every pair passes `pnpm contrast` with no new exceptions.

## Never

- Never use the violet as decoration → use it for the one main action.
- Never tint the grounds blue-grey → use the shared neutral layers.
- Never draw a line or hover in a fixed color → use the text color at low
  opacity, through the Unicron role.

## Decided

- Needs you is purple, not amber (Sean, 2027-01-01, with Unicron 3.0.1).
- The violet accent stays (Sean, 2026-12-10, PR 152). The standard default
  rejects the indigo/violet family as a model habit; here it is a declared
  choice, allowed by the generic-look check in `warpcore-theme.css` only.
- Unicron's frosted popover surface (`surface-frost`, a backdrop blur) is
  intended (Sean, 2026-12-10). It is for popovers only, from Unicron's role,
  never a decorative blur on cards or panels.
