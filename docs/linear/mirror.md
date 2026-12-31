# Linear mirror: the route Synapse answers

**TL;DR:** Warpcore tells Synapse what Linear should show for each task, in five named calls. Synapse holds the Linear app token in sy-access and turns each call into one fixed GraphQL request. Warpcore never sees that token ([TX16](../../IMPLEMENTATION_PLAN.md#tx16)). Without Synapse (G3), an owner connects Linear in Settings › Connectors instead: they sign in on Linear's own page (PKCE, no secret; `apps/api/src/linear/sign-in.ts`), and Warpcore keeps the token and its one-use renewal sealed with SOURCES_KEY and renews it as it goes. That sign-in acts as the person ([D30](../../DECISIONS.md#d30)), so it has no agent session: the recap goes on the issue as a comment, and the plan and passing states aren't sent. The desktop app has Warpcore's own client id; a server needs `LINEAR_CLIENT_ID`. With the person's own app instead (**Use your own Linear app**), Warpcore mints the token with that app's client id and secret, renews it before its 30 days end, and makes the same five calls straight to Linear (`apps/api/src/linear/direct.ts`). Its own sign-in comes first; without one, the mirror uses Synapse's.

Code: `apps/api/src/linear/` (the mirror, `port.ts` for the calls, `sy-linear.ts` for the two ways to reach Synapse, `fake.ts` for tests).

## Why a route of its own

- Linear's MCP server has no agent session or activity tools, and may refuse an app token ([linear-app-token.md](https://github.com/snds/synapse/blob/main/docs/stage-l/linear-app-token.md)).
- `linear-sy`'s MCP writes wait for Sean's OK. The mirror writes on every state change, so a wait per write would break TX13 (status within a minute) and TX14 (no hand edits).
- So Synapse allows these five calls and nothing wider. They only touch issues the mirror filed (each carries `Warpcore task: <id>`), in team SEA. Filing a monitor issue is not one of them; it stays behind Sean's approval (T3.5, TX15).

## Reaching it

| Where Warpcore runs | How | Setting |
|---|---|---|
| Beside Synapse, as the same user | sy-service's socket, JSON-RPC methods `linear.<call>` | `SY_SERVICE_SOCKET` |
| Another machine (the Unraid deploy) | `POST <url>/v1/linear/<call>`, `Authorization: Bearer <token>`, over Tailscale | `SY_REMOTE_URL`, `SY_REMOTE_TOKEN` |

`LINEAR_MIRROR_OWNERS` names whose tasks go to Linear (access subjects, or `*` for everyone's on a one-person server). Empty: no mirror.

Answers: 423 or -32001 means locked. 403 or -32003 means the app isn't signed in, or the call isn't allowed. Warpcore waits (30 s, doubling, up to 15 min) and tries again. It resends only what differs, so nothing is lost.

## The calls

| Call | Takes | Answers | Linear request |
|---|---|---|---|
| `ensure_issue` | `marker`, `title`, `description`, `status` | `issue_id`, `url` | Search team SEA for `marker`; if none, `issueCreate` in SEA with the status's state. Idempotent |
| `open_session` | `issue_id`, `links: [{label, url}]` | `agent_session_id` | `agentSessionCreateOnIssue`, then `agentSessionUpdate` with `externalUrls` |
| `activity` | `agent_session_id`, `kind` (thought, action, elicitation, response, error), `body`, `ephemeral` | — | `agentActivityCreate` |
| `plan` | `agent_session_id`, `steps: [{content, status}]` (pending, inProgress, completed, canceled) | — | `agentSessionUpdate` with `plan` |
| `status` | `issue_id`, `status` (todo, working, needs_input, review, done) | — | `issueUpdate` to SEA's matching Agent state |

Synapse refuses any `issue_id` that doesn't carry a `Warpcore task:` marker.

## States (T3.4, TX14)

Each Warpcore state maps to exactly one Agent status. Paused reads as Working, since Linear has no paused status and the task resumes on its own.

| Warpcore | Agent status | Activity |
|---|---|---|
| Draft, Queued | Todo | thought |
| Working, Waiting | Working | thought |
| Waiting on you | Needs Input | elicitation |
| Failed | Needs Input | error |
| Ready to check, Finishing, Quiet | Review | response (Finishing: thought) |
| Done | Done (SEA's completed state) | response |

## What goes to Linear

The task's title, its plan steps, and its recap line, each scrubbed for customer terms. No instructions, no transcript text, no diff.

## Limits (T3.1)

An OAuth app gets 5,000 requests and 2,000,000 complexity points an hour per app user ([Linear](https://linear.app/developers/rate-limiting)). Each change costs at most 5 calls, and a sweep takes 25 tasks every 15 s, so a busy hour stays far under. Linear wants a first activity within 10 s of a session it starts; the mirror starts its own sessions, so that rule doesn't bind.
