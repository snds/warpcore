---
for: Any task that should look, read, or behave like Warpcore.
materials:
  - docs/research/2026-11-22-visual-review/design-system-proposal.md
  - docs/research/2026-11-22-visual-review/README.md
  - AGENTS.md
---

Draft, inferred on 2026-12-10 from the 2026-11-22 visual review, Sean's rulings
recorded there, and the repo's AGENTS.md. Sean has not confirmed this package
yet. Cite it as provisional until he does.

Warpcore is a coordinator for coding agents: projects, conversations, tasks,
and the work they produce, on every device. It should feel like a calm desk,
not a terminal. The work is the content; the interface carries only what is
needed to act.

Warpcore is built on Unicron. Since Unicron 2.0 every app looks the same and
only the accent differs (Sean's rule, 2026-11-23). So most visual decisions
below belong to Unicron. Warpcore owns its accent, its layout, its words, and
what it chooses to show.

## Temperature

Quiet, neutral, precise. Close neutral layers, hairlines, one sans, soft
corners, and color only where it means something: what needs you, what is
running, what failed, and the one main action.

## Refusals only Warpcore makes

- No technical or Swiss styling: no "//" decoration, no mono for interface
  text, no zero-padded counts, no giant titles inside the app.
- No mechanism words on screen (worker, lease, baton, session). They live
  behind Details. See `foundation.voice`.
- No text where a state, icon, badge, or diagram says it faster.

## If no guidance applies

Use Unicron components and tokens as they come. Ask before any choice that
would change how every screen looks.
