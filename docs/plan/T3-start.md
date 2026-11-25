# T3 phase start: the Linear mirror

Item [T3.1](../../IMPLEMENTATION_PLAN.md#t3--linear-mirror-v1), written 2026-11-25.

## What's built, and what waits

| Item | State | Why |
|---|---|---|
| T3.1 limits | Checked | 5,000 requests and 2M points an hour for an app; the mirror needs a small share ([mirror.md](../linear/mirror.md#limits-t31)) |
| T3.2 the route | Warpcore's side built | Five named calls through Synapse (`linear-sy`), [mirror.md](../linear/mirror.md). Synapse's side and Sean's sign-in (`sy-access signin linear-app`) wait |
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
