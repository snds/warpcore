---
for: Any view containing text, labels, headings, counts, or code.
materials:
  - docs/research/2026-11-22-visual-review/design-system-proposal.md
---

Draft, inferred on 2026-12-10 from the design system proposal (type table).
Not yet confirmed by Sean.

## Usage

One sans (Geist) for everything you read and click. Geist Mono only for code,
diffs, terminals, file paths, and ids. Hierarchy comes from tone and weight
before size. Sentence case everywhere except micro-headings.

## Rules

- Interface text is 13 px; inputs 14 px; chat prose 15 px with a 24 px line;
  page titles 20 px; the Home greeting 24 px. Use the Unicron type roles, not
  custom sizes.
- Micro-headings are section labels only: 11 px, caps, weight 600, slight
  tracking, muted, in the sans.
- A count sits beside a label only when it helps: "Needs you 2".

## Never

- Never set interface text in mono → the sans.
- Never write "//" or zero-padded counts ("001", "/03") → plain words and
  plain numbers, or nothing.
- Never use 48–72 px titles inside the app → the page title role.
