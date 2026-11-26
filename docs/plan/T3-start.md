# T3 phase start: the Linear mirror

Item [T3.1](../../IMPLEMENTATION_PLAN.md#t3--linear-mirror-v1), written 2026-11-25.

## What's built, and what waits

| Item | State | Why |
|---|---|---|
| T3.1 limits | Checked | 5,000 requests and 2M points an hour for an app; the mirror needs a small share ([mirror.md](../linear/mirror.md#limits-t31)) |
| T3.2 the route | Built, live 2026-11-25 | Five named calls through Synapse (`linear-sy`), [mirror.md](../linear/mirror.md). Synapse #264; signed in on Voyager (token expires about 2026-12-25) |
| T3.3 sessions, activities, plan, links | Built, against a fake Linear | `apps/api/src/linear/mirror.ts`, a sweep every 15 s |
| T3.4 states | Built | One Agent status for each state ([table](../linear/mirror.md#states-t34-tx14)) |
| T3.5 monitor drafts | Waits | Filing needs Sean's approval record first |

## Assumptions

| # | Assumption | Undo cost |
|---|---|---|
| A1 | Each task gets its own issue in team SEA, found again by its `Warpcore task: <id>` marker | Low |
| A2 | Paused reads as Working in Linear | None |
| A3 | Tasks made before the mirror starts, and tasks already done or stopped when it first sees them, are never filed | None |
| A4 | Linear never steers Warpcore: the mirror doesn't read back, so a hand edit is overwritten on the next change | Low |

## Next: one-click Linear connect (T3.6, proposed)

Turning the mirror on took hand steps no one else should need: making a Linear app and pasting its secret, editing Synapse's policy file, copying the pairing token between machines, adding the Agent statuses, setting `LINEAR_MIRROR_OWNERS`, and signing in again every 30 days. The target is two clicks:

1. **Synapse → Settings → Connect Linear.** Linear's own install page for one published app (OAuth with `actor=app`), then a team picker. Synapse keeps the token fresh itself, and adds the Agent statuses if the granted scopes allow it.
2. **Warpcore → Settings → Linear: on.** Warpcore pairs with Synapse by a short code, not a copied token: the two swap address and token, and Synapse adds Warpcore to its allow list. The owner list becomes this setting, on for the signed-in owner.

The manual path stays, documented, for people who run their own Linear app. To settle first: whether the app install keeps Synapse's four-scope rule, and whether pairing runs over Tailscale only.
