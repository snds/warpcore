---
for: Placing regions on a page, sizing panels, or laying out a screen on desktop, tablet, or phone.
materials:
  - docs/research/2026-11-22-visual-review/design-system-proposal.md
  - docs/research/2026-11-22-visual-review/README.md
  - APP_FLOW.md
  - design/model/sitemap.yaml
---

Draft, inferred on 2026-12-10 from Sean's 2026-11-22 layout rulings. Not yet
confirmed by Sean.

## Usage

Three columns: one left sidebar for navigation, the work in the centre, one
right panel for everything about it. The sidebar is the navigation; there are
no top tabs and no icon rail. On a phone the right panel is a sheet.

## Rules

- Spacing sits on the 4 px grid, through Unicron's spacing tokens.
- The sidebar lists Home, Search, Board with its needs-you count, Projects
  (each expands to its conversations and tasks), and Conversations.
- The right panel opens from a header toggle (with a needs-you dot) and a
  shortcut, is resizable, and remembers its state per project.
- In a conversation the composer is pinned to the bottom.
- Touch targets are at least 44 px on phones.

## Never

- Never add top tabs or an icon rail → the left sidebar.
- Never center a lone card in the viewport as a page → a real page layout.
