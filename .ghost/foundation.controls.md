---
for: Choosing, styling, or placing buttons, inputs, menus, rows, chips, and other controls.
materials:
  - apps/web/src/unicron.css
  - docs/research/2026-11-22-visual-review/design-system-proposal.md
---

Draft, inferred on 2026-12-10 from the design system proposal (radii,
elevation) and AGENTS.md. Not yet confirmed by Sean.

## Usage

Use Unicron components as they come. A control that Unicron lacks is asked
for upstream before it is built in Warpcore.

## Rules

- Corners grow with the size of the thing: small for checkboxes and inline
  code, buttons and inputs a step up, menus and cards larger, the composer
  largest. Use Unicron's radius roles.
- Shadows only on things that float: menus, popovers, dialogs, the phone
  sheet. Panels and cards get a hairline.
- One main action per view. Hover confirms with a background change, not a
  lift.
- Approvals sit inline in the transcript: Allow once, Always, Deny.

## Never

- Never lift a card or button on hover → a background change.
- Never draw a thick colored stripe on one side of a card → a hairline, a
  soft fill, or a leading mark.
