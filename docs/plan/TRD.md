> Exported 2026-11-21 from the [engineering and design plan](https://claude.ai/artifact/EUazbYMSiEq6GbQdEanowR) (doc revision 17, one tab). The repo file is the source from now on; the doc is a view.
>
> What changed in the export: the plan's text is kept word for word. Notes marked **Changed by Dn** show where a later decision changes a passage; the old text stays visible above each note. Short sections at the end ([Technical goals](#technical-goals) to [Open questions](#open-questions)) point to where the plan already covers each part of the doc-pack TRD. Every edit is listed in [Changes since export](#changes-since-export).

# Warpcore — Engineering and Design Plan

Nov 3, 2026 · Sean Sands

## Summary

Warpcore is a TypeScript monorepo: a React 19 web app on Unicron, a small API server, a Yjs sync server, and an artifact host, all as containers on Unraid. It talks to three things it doesn't own: the LiteLLM gateway, Synapse's service, and per-task agent sandboxes. This plan turns the [project plan](https://claude.ai/artifact/VGE9EkpEN8a6i3mAzBnqWg)'s milestones into components, contracts, and checks.

<a id="chg-1"></a>
> **Changed by D15 (2026-11-21):** Synapse is optional. Warpcore and Synapse are two products; each works alone, and they work best together. Warpcore reaches its "brain" (workspace context) through one interface with three providers: its own built-in lightweight workspace, Synapse, or the user's own workspace system. Synapse's service is used only when Synapse is the provider. See [D15](../../DECISIONS.md#d15).
>
> **Changed by D14 (2026-11-21):** Warpcore is the coordinator. It starts and hosts agents, and owns the session board, handoffs, locks, tasks, the Linear mirror, pairing and phone approvals. So it is no longer only a self-hosted web app on Unraid: this stage adds a desktop shell (T4) and a background coordinator on each computer (T5) in [IMPLEMENTATION_PLAN.md](../../IMPLEMENTATION_PLAN.md). See [D14](../../DECISIONS.md#d14).

The three calls this plan makes:

1. **TypeScript end to end, Synapse over its service.** The API calls Synapse through `sy-service` rather than linking Synapse's Rust crates. One language for app, API, and sync, and Synapse keeps its own release schedule. The cost: a network hop, and a service API Synapse has to keep stable.

   <a id="chg-2"></a>
   > **Changed by D15 (2026-11-21):** "TypeScript end to end" stands. ~~Synapse over its service~~ becomes: the brain over one interface. Synapse is one provider, reached through its versioned brain API (Synapse L8.2); Warpcore must also run with the built-in lightweight workspace and no Synapse at all. See [D15](../../DECISIONS.md#d15).
2. **Unicron first, Warpcore second.** Anything another app would reuse is built as a Unicron promotion, even if Warpcore builds it locally first to stay unblocked.
3. **Every AI change is a proposal.** Agent edits to docs, code, and tasks all arrive in one suggestion shape, reviewed with the same controls. This is the design spine of the product.

Durable record: [07-projects/32-warpcore](https://github.com/snds/workspace/tree/main/07-projects/32-warpcore). Progress: the checklist linked in the last section.

## Design

The layout is a pane system with a fixed set of slots, not free-form windows. Three slots (conversation, canvas, tasks) collapse by breakpoint, and each device gets a layout designed for it rather than a squeezed desktop.

<a id="chg-3"></a>
> **Changed in code on 2026-11-06 (not a D14–D16 change):** the slots were removed and a detail panel added (Warpcore `b4cfa1d`, Unicron 0.21.0 `AppFrameDetail`), after the shell review's decision "what belongs to a conversation". Source: [vault history, 2026-11-06](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/history/2026-11.md#2026-11-06--d7-what-belongs-to-a-conversation). The breakpoint table below is the plan as written.

**Breakpoints and slots.** Breakpoints are tokens, so layout rules live in one place.

| Breakpoint | Width | Slots visible | Navigation |
| --- | --- | --- | --- |
| `ultrawide` | 2560 px and up | Conversation, canvas, tasks | Left rail |
| `desktop` | 1280–2559 px | Conversation plus canvas or tasks | Left rail, slot toggle |
| `tablet` | 768–1279 px | Two in landscape, one in portrait | Top bar, slot switcher |
| `phone` | under 768 px | One | Bottom switcher with three tabs |

**Visual rules:**

- **The canvas is the hero.** It gets the widest slot and the most calm. Conversation and tasks use compact density; the canvas uses comfortable.
- **AI-originated content is marked, never disguised.** One mark treatment (a token-driven tint and a left rule) for anything an agent proposed and you haven't accepted. Accepted content loses the mark.
- **Model provenance is always visible.** Every reply shows the alias it ran on and, on hover, the physical model. A fallback during gaming shows as a quiet badge, so a changed answer style never looks like a bug.
- **Spend is ambient.** Session cost sits in the conversation header in the quiet text style. It turns into a warning only near the daily cap.
- **Status uses Unicron's semantic roles only.** No new hues. Running, waiting on you, paused, done, and failed map to existing roles.

**Motion.** Panes slide in from their own edge at Unicron's standard duration. Streaming text appears without per-character animation. Reduced-motion users get instant transitions.

**Phone specifics.** Tasks on the phone are read-and-approve: you can review and accept a diff summary, but not edit code. Comment threads open as a bottom sheet over the doc.

<a id="chg-4"></a>
> **Extended by D14 (2026-11-21):** phone approvals belong to Warpcore for all coordinated work, not only tasks. They move from Synapse's phone app to Warpcore (T6), and Synapse retires its Coordination and Devices places after that move (Synapse L8.10). See [D14](../../DECISIONS.md#d14).

## Components

Unicron 0.16 already covers most of the shell. Checked against [snds/unicron](https://github.com/snds/unicron/tree/main/packages/ui/src/components) at `08baa4e`.

**Used as is from Unicron:** Button, IconButton, ButtonGroup, Badge, Chip, Avatar, Command, Dialog, Sheet, DropdownMenu, Tabs, Tooltip, ScrollArea, Separator, Field, Input, InputGroup, Textarea, Checkbox, Switch, Toggle, ToggleGroup, NativeSelect, Item, Empty, Skeleton, Spinner, Kbd, Toaster (sonner), Icon. From its security set: **ApprovalSheet** (diff and spend approvals), **RiskTierBadge** (task risk), **SecretField** (provider key entry in settings), **CodeDisplay**.

**Missing, and where each should live:**

| Component | Home | Needed by | Note |
| --- | --- | --- | --- |
| Popover | Unicron | W1 (alias picker detail) | Lockdown asked first |
| Select (styled) | Unicron | W1 | Only NativeSelect exists |
| ResizablePanes | Unicron | W0 | Slots and drag handles; list-detail in Synapse and Lockdown too |
| CommentThread | Unicron | W2 | Threads with agent replies; any docs or review UI reuses it |
| SuggestionMark | Unicron | W3 | The one AI-proposal treatment, accept and reject |
| DataTable | Unicron | W4 | Task lists; overlaps your data-table program |
| MessageBubble, StreamingText | Warpcore | W1 | Chat-specific |
| AliasPicker | Warpcore | W1 | Command-based picker with model provenance |
| DiffView | Warpcore first | W4 | Promote if Synapse reviews diffs |
| TerminalView | Warpcore first | W4 | Read-only log stream; xterm-based |
| TaskCard | Warpcore | W4 | Engine, state, spend, risk tier |
| ArtifactFrame | Warpcore | W5 | Sandboxed iframe host |
| DiagramBlock | Warpcore first | W5 | Editable-label diagrams; Unicron candidate later |

**Rule.** A Unicron-bound component may be built inside Warpcore to unblock a milestone, but it lives in `packages/unicron-candidates/` with Unicron's API conventions, and the promotion PR opens in the same milestone. DSA flags anything left behind.

## States

Three state machines carry the product: tasks, suggestions, and routing. Each state has one visual treatment, drawn from Unicron's roles.

**Task lifecycle · 8 states.** *Nothing reaches a repo without passing through waiting on you.* (The doc holds this as a drawing; the export keeps its boxes, labels and arrows as a state diagram.)

```mermaid
stateDiagram-v2
    Queued: Queued (engine chosen)
    Running: Running (in its sandbox)
    Waiting: Waiting on you (diff or question)
    Applied: Applied (commit or PR made)
    Paused: Paused (gaming or monitor)
    Rejected: Rejected (nothing applied)
    Done: Done (checks passed)
    Migrated: Migrated (on fallback, still waits on you)
    Queued --> Running
    Running --> Waiting
    Waiting --> Running: you ask for changes
    Waiting --> Applied
    Waiting --> Rejected
    Applied --> Done
    Running --> Paused
    Paused --> Queued: resumes
    Paused --> Migrated: migrate policy
```

A paused task holds at its last checkpoint and resumes there. A migrated task finishes on the fallback alias and never switches back mid-task.

**Suggestions** (doc edits, code diffs, harness proposals all share this):

| State | Looks like | You can |
| --- | --- | --- |
| Proposed | SuggestionMark tint and rule, author and alias shown | Accept, reject, comment, edit before accepting |
| Accepted | Mark removed; history keeps the author | Undo |
| Rejected | Hidden; listed in the thread history | Restore |
| Stale | Mark greyed; "the text changed under this" | Ask the agent to redo it |

**Routing** (shown on every reply and task):

| State | Badge | Meaning |
| --- | --- | --- |
| Local | none | Ran on the 5090 |
| Fallback | "fallback" | Desktop busy or gaming; ran on the alias's fallback |
| Escalated | "escalated" | A harness gate failed twice; ran on the frontier route |
| Frontier | "frontier" | You asked for it |

## Engineering

One repo, `snds/warpcore`, as a pnpm workspace. Four deployables, all containers on Unraid, plus shared packages.

```
warpcore/
  apps/
    web/        React 19 + Vite + Tailwind v4, consumes @unicron/ui
    api/        Hono on Node 22: sessions, routing, tasks, auth
    sync/       Hocuspocus server (Yjs), persistence to Postgres
    artifacts/  static host for rendered artifacts, separate hostname
  packages/
    contracts/            shared types and zod schemas (API, events, adapters)
    engine-adapters/      claude-code, codex, openhands behind one interface
    unicron-candidates/   components headed for Unicron (see Components)
    editor/               BlockNote setup, SuggestionMark, CommentThread wiring
  deploy/
    compose.yaml          Unraid stack: web, api, sync, artifacts, postgres
```

| Layer | Choice | Why | Alternative considered |
| --- | --- | --- | --- |
| UI | React 19, Vite, Tailwind v4 | Unicron's stack, so no adapter layer | none |
| Editor | BlockNote MPL core, shadcn flavor | Tables, checklists, comments, sync built in | Tiptap (comments are paid) |
| API | Hono on Node 22 | Small, typed, streams SSE well | Rust axum linking Synapse crates |
| Sync | Hocuspocus | Yjs server with auth hooks and Postgres persistence | plain y-websocket |
| Storage | Postgres 17 + Drizzle | One database for sessions, tasks, docs snapshots | SQLite (no concurrent writers) |
| Models | LiteLLM gateway (existing plan) | Task aliases, fallbacks, spend caps | direct provider SDKs |
| Workspace context | `sy-service` over a local socket | Synapse stays the source of truth | linking `sy-*` crates |
| Sandboxes | A disposable microVM per task (QEMU, in one non-root container with only /dev/kvm) | A kernel of its own; one repo per VM; boots in about a second. Tested on Unraid | Rootless containers (they share the host's kernel, and don't carry over to Mac or Windows) |

<a id="chg-5"></a>
> **Changed by D15 and D16 (2026-11-21):** in the "Workspace context" row, ~~"Synapse stays the source of truth"~~ becomes: the brain provider in use (built-in lightweight workspace, Synapse, or the user's own) is the source of truth for context, and `sy-service` is the Synapse provider's route. Under D16 the brain names each context item (a skill, a baton, a decision) with a stable id, and Warpcore holds every lock: files, branches and context items, in one lock table with one rule for who waits. The lightweight workspace is Synapse's blank workspace and names items the same way ([D18](../../DECISIONS.md#d18)). See [D15](../../DECISIONS.md#d15), [D16](../../DECISIONS.md#d16).

**The API is the only part that knows about engines, models, or Synapse.** The web app talks to the API (HTTP and SSE) and to the sync server (WebSocket). Swapping an engine or model never touches the UI.

<a id="chg-6"></a>
> **Changed by D15 (2026-11-21):** read "Synapse" here as "the brain provider". The API stays the only part that knows about it, so swapping the brain never touches the UI either. See [D15](../../DECISIONS.md#d15).

## Data model and contracts

Everything a device needs to resume lives server-side, so any device picks up exactly where another left off.

| Table | Holds | Key fields |
| --- | --- | --- |
| `sessions` | A conversation and its canvas | id, title, project tag, partition (personal or work), created, updated |
| `messages` | Turns, including tool calls | session id, role, alias, physical model, routing state, tokens, cost |
| `documents` | Live docs | id, session id, Yjs state (binary), last snapshot |
| `suggestions` | Every AI proposal | target (doc block, file path, harness), author, alias, state, diff |
| `comments` | Threads on docs | doc id, anchor, parent, author (person or agent), body |
| `tasks` | Agent jobs | engine, alias, policy (pause, migrate, auto), state, sandbox id, spend cap |
| `checkpoints` | Resume points | task id, step, state summary, created |
| `artifacts` | Rendered outputs | session id, kind, content hash, origin URL |

<a id="chg-7"></a>
> **Changed by D17 (2026-11-21):** the `sessions` row is where "a conversation is the root of everything" lives in the code (docs and tasks cascade-delete with their chat). That rule is the **chat-root rule**; [where it came from](#where-the-chat-root-rule-came-from) is recorded below. [D17](../../DECISIONS.md#d17) replaces it: a project is the root, and each project is a folder in the user's Projects folder with its repos cloned inside (K7, design-and-journeys C.2). This stage's T1 builds it (migration `0017_projects`).

**Streaming.** The API proxies the gateway's OpenAI-compatible stream and re-emits it as server-sent events with a stable event shape: `token`, `tool_call`, `tool_result`, `routing`, `cost`, `done`, `error`. A reconnecting device asks for events after the last ID it saw, so a dropped phone connection doesn't lose a reply.

**Offline and reconnect** (decided: read-only offline, `dec-07`). The server is the source of truth; the device keeps a cache.

- **App shell:** a service worker caches the app's code, so it opens instantly and opens offline.
- **Recent data:** the last sessions and docs live in IndexedDB. Docs use Yjs's IndexedDB store, so a doc opens from the device first, then catches up.
- **Reconnect:** no reload. The stream resumes from the last event ID it saw, and Yjs sends only the changes. The UI updates in place.
- **Unsent work:** a half-typed message is saved to the device as you type and survives a reload or a crash.
- **Where you were:** every session, doc, and task has its own URL, so a reload lands back on the same screen.
- **New versions:** when a deploy lands, a quiet banner offers to reload at a moment you choose. The app never reloads itself mid-task.
- **Failure mode to watch:** iOS can clear a web app's storage after weeks without use. Nothing is lost, because the server holds everything; the next open is just slower.

**Engine adapter.** One interface in `packages/contracts`, implemented per engine:

```ts
interface EngineAdapter {
  id: 'claude-code' | 'codex' | 'openhands';
  start(task: TaskSpec, sandbox: SandboxHandle): AsyncIterable<EngineEvent>;
  pause(taskId: string): Promise<Checkpoint>;   // at the next step boundary
  resume(cp: Checkpoint, alias: string): AsyncIterable<EngineEvent>;
  cancel(taskId: string): Promise<void>;
}
// EngineEvent: step_started | file_changed | command_output | needs_input | proposal | step_done | failed
```

Every adapter routes model calls through the gateway (Claude Code via `ANTHROPIC_BASE_URL`, Codex via its LiteLLM provider block), so routing, fallback, and spend caps apply to engines too. Each task gets its own capped key from provider-admin, and the key is added outside the VM, so the engine never holds it.

**Checkpoints are neutral.** A checkpoint is a task file, a step log, and a short summary, the same shape as a SESSION-STATE baton. No provider-specific transcript, so another engine or model can resume it.

## Security implementation

Each rule from the project plan, as the code that enforces it.

| Rule | Implementation | Checked by |
| --- | --- | --- |
| Identity before anything | Cloudflare Access on every hostname; the API verifies the `Cf-Access-Jwt-Assertion` header against Access's public keys on every request, and rejects requests without it | Integration test that calls the API with no or a forged token |
| Artifacts can't reach the app | Separate hostname, sandboxed iframe (`allow-scripts` only), strict CSP, no cookies on that origin | Test artifact that tries to read `document.cookie` and call the API |
| Keys stay in the gateway | The browser and the API hold only a Warpcore-scoped virtual key; provider keys live in LiteLLM | Secret scan in CI; bundle scan for key patterns |
| One repo per sandbox | A microVM with the repo on its own disk and no credentials. No general egress: npm is a download-only mirror, model calls get their key outside the VM, and git stays outside, so changes leave as a diff | A self-test in CI and on the server boots real VMs and tries to read the host, reach off-list sites and push, then runs memory, disk and fork bombs |
| Repo profile decides | Before any repo action, resolve the context profile from the remote; `centric-engineering` repos get branch → PR, never a push to the default branch | Adapter test against a fixture remote for each profile |
| Content is data | Doc text, comments, pages, and tool output go to models inside a quoted-data envelope; instructions found there are surfaced to you, not followed | Injection fixtures in the eval suite |
| Work partition | Sessions carry a partition; work sessions never mix with personal context in one prompt; customer or critical data never stored | Partition test; monitor scrubbing |
| Spend | Gateway caps per alias and per day; ApprovalSheet before a task exceeds its cap | Cap test at the gateway |

**Subscription note.** Agents routed through the gateway bill API usage, not your Claude or ChatGPT plans. Warpcore shows which mode a task uses, and keeps a "direct" engine mode for subscription work.

## Quality gates

A milestone is done when its gates pass in CI and on a real phone, not when the code is written.

| Gate | Tool | Runs | Fails the build when |
| --- | --- | --- | --- |
| Types and lint | `tsc`, ESLint with Unicron's token lint | Every PR | Any error; a hard-coded color or spacing value |
| Unit and contract tests | Vitest; zod schemas in `contracts` | Every PR | Any failure; an API response that breaks its schema |
| Accessibility | axe in Playwright on every core flow | Every PR | Any serious or critical violation |
| Contrast | Unicron's APCA recipes, extended to Warpcore's own components | Every PR | Any recipe under its target |
| Design-system ratchet | DSA `ratchet` against the committed baseline | Every PR | A new snowflake component, or adoption falling |
| End-to-end | Playwright on four viewports (ultrawide, laptop, tablet, phone) | Every PR to main | A flow fails on any viewport |
| Visual QA | The workspace's visual QA toolkit on key screens | Each milestone | An unresolved finding at or above medium |
| Injection and isolation | Eval fixtures from the Security section | Every PR touching api or adapters | Any fixture gets through |
| Real devices | You, on the iPhone and the desktop | Each milestone's exit | The flow feels wrong; your call |

The last gate is deliberate. The v1 bar is whether Warpcore is where you start the day, and no test measures that.

## Sequencing and tracking

Two tracks run side by side, and they meet at W1 and W6.

1. **Now:** W0, which needs nothing else. Infrastructure items `inf-01` to `inf-07` can run in parallel on the desktop and Unraid.
2. **W1** needs the gateway (`inf-04` to `inf-07`).
3. **W2 and W3** need only W1.
4. **W4** needs the first-engine decision (`dec-05`) and sandboxes.
5. **W6** needs the Synapse runner (`inf-10`) and monitor M3 ([SEA-40](https://linear.app/snds/issue/SEA-40)).

The first thing likely to break a later step: Unicron promotions. W1 can't finish without Popover and Select, and each promotion goes through Unicron's review. Open those PRs early in W0.

**Progress lives in three places, each with one job:**

| Where | Job | Updated by |
| --- | --- | --- |
| [Warpcore build tracker](https://claude.ai/artifact/8VqJkK2kqY6xQkntkwF4tJ) | Live status of 61 items, each with a link by ID | You in the page; agents through its database |
| [checklist.md](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md) | Durable list of items and IDs, with a status snapshot | Agents at session end |
| [Linear project Warpcore](https://linear.app/snds/project/warpcore-f3aa2a96b03a) | Milestone movement through Open Engine | Agents only |

The failure mode is the three drifting apart. The rule: the tracker is the live truth for item status; Linear moves a milestone only when every item under it is done; the checklist file follows the tracker at each session end.

<a id="chg-8"></a>
> **Changed by D14 (2026-11-21):** Warpcore owns the Linear mirror. ~~"Milestone movement through Open Engine · Agents only"~~ becomes: Warpcore registers as a Linear agent app and posts agent sessions, activities, plans and links itself (T3, Linear mirror v1). See [D14](../../DECISIONS.md#d14). Separately, this stage's T0.4 turns the checklist, the tracker and Linear into views of [IMPLEMENTATION_PLAN.md](../../IMPLEMENTATION_PLAN.md); that is a plan step, not a D14–D16 decision.

## Technical goals

The plan states its goals in three places. Nothing new is added here.

- The three calls in [Summary](#summary): TypeScript end to end (brain access changed by [D15](#chg-2)), Unicron first, and every AI change is a proposal.
- Any device picks up exactly where another left off ([Data model and contracts](#data-model-and-contracts)).
- The v1 bar: Warpcore is where you start the day ([Quality gates](#quality-gates)).

## Stack

The stack is the layer table in [Engineering](#engineering). The code matches it: React 19 and Vite on Unicron, Hono on Node 22, Postgres 17 through Drizzle, Hocuspocus and Yjs, the LiteLLM gateway, and a QEMU microVM sandbox manager ([warpcore-today](../research/2026-11-21-agent-surfaces/reports/warpcore-today.md)). The "Workspace context" row is changed by [D15 and D16](#chg-5).

## Functional requirements

The plan states what the product does in [Design](#design), [Components](#components), [States](#states) and [Data model and contracts](#data-model-and-contracts). The three state machines (tasks, suggestions, routing) are the behavior to check against.

## Constraints

The plan's rules are in [Security implementation](#security-implementation) (each rule with the code that enforces it and its check), the Unicron promotion **Rule** in [Components](#components), and the subscription note.

## Definition of done

[Quality gates](#quality-gates) is the definition of done: a milestone is done when its gates pass in CI and on a real phone, not when the code is written.

## Open questions

- [x] Projects as the root (K7): a project, not a chat, is the root, so deleting a chat never deletes a task. Each project is a folder in the user's Projects folder, with its repos cloned inside. -- decided: [D17](../../DECISIONS.md#d17), 2026-11-21. The checklist items [w2-07](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-07), [w2-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-08), [w2-09](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-09) and [w4-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-08) cite the old rule; T1 replaces it.
- [x] Without Synapse, how does the built-in lightweight workspace name context items for D16 claims? -- decided: [D18](../../DECISIONS.md#d18), 2026-11-21. It is Synapse's blank workspace, so items are named the same way in both.
- [x] How does a user's own workspace system plug in as a brain provider? (Follow-on from [D15](../../DECISIONS.md#d15); plan item T2.5.) -- decided: [D20](../../DECISIONS.md#d20), 2026-11-22. A small web service that answers the eight brain calls ([docs/brain/your-own.md](../brain/your-own.md)).

**Settled since the plan (not open).** The plan has no TBDs. Its choices that were still to be made are settled by decisions or the code ([warpcore-today](../research/2026-11-21-agent-surfaces/reports/warpcore-today.md)):

- First engine (`dec-05`): Claude Code, then Codex, then OpenHands ([D7](../../DECISIONS.md#d7)). Codex, OpenHands and nanocoder adapters are built but not wired; the runner always uses Claude Code.
- Sandboxes: the per-task QEMU microVM is built (`apps/sandbox`, w4-04).
- The "direct" engine mode for subscription work: built as the gateway/direct profile switch (`apps/profiles`, inf-08).
- Offline: reads stay, and sends queue until the connection is back ([D10](../../DECISIONS.md#d10), retired 2026-11-28).
- Slots: replaced by a detail panel on 2026-11-06 ([note](#chg-3)).

## Where the chat-root rule came from

The rule "a conversation is the root of everything" is not in [DECISIONS.md](../../DECISIONS.md), and it is not stated in this plan. The plan only implies it: the `sessions` table "holds a conversation and its canvas", and docs and tasks hang off a session.

- **Source:** the shell design review's own decision **D7, "what belongs to a conversation"**, accepted by Sean on 2026-11-06: "Everything has one conversation as its home… Nothing exists without a conversation." Recorded in the [vault history, 2026-11-06](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/history/2026-11.md#2026-11-06--d7-what-belongs-to-a-conversation).
- **Tracker ids:** it added checklist items [w2-07](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-07), [w2-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-08), [w2-09](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-09) and [w4-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-08), which cite it as "D7".
- **Why the label misleads:** that "D7" is the review's numbering. The project's [D7](../../DECISIONS.md#d7) is the engine order.

## Changes since export

| # | Where | What changed | By |
|---|---|---|---|
| [chg-1](#chg-1) | Summary, first paragraph | Synapse optional, brain provider; Warpcore is the coordinator, not only a web app on Unraid | [D15](../../DECISIONS.md#d15), [D14](../../DECISIONS.md#d14) |
| [chg-2](#chg-2) | Summary, call 1 "Synapse over its service" | Brain over one interface; Synapse is one provider | [D15](../../DECISIONS.md#d15) |
| [chg-3](#chg-3) | Design, slots | Slots replaced by a detail panel in code (2026-11-06) | Shell review D7, not D14–D16 |
| [chg-4](#chg-4) | Design, phone specifics | Phone approvals for all coordinated work move to Warpcore | [D14](../../DECISIONS.md#d14) |
| [chg-5](#chg-5) | Engineering, "Workspace context" row | Brain provider is the source of truth; brain names items, Warpcore holds every lock | [D15](../../DECISIONS.md#d15), [D16](../../DECISIONS.md#d16) |
| [chg-6](#chg-6) | Engineering, "The API is the only part…" | "Synapse" read as "the brain provider" | [D15](../../DECISIONS.md#d15) |
| [chg-7](#chg-7) | Data model, `sessions` row | Chat-root rule replaced: a project, with its own folder, is the root | [D17](../../DECISIONS.md#d17) |
| [chg-8](#chg-8) | Sequencing and tracking, Linear row | Warpcore owns the Linear mirror | [D14](../../DECISIONS.md#d14) |
| chg-9 | Every note above that names locks, pairing or the relay | Dropped on 2026-12-31. Warpcore builds on its own server and a copy of the repo per job | [D38](../../DECISIONS.md#d38) |

Also added on export: the header, the task-lifecycle drawing transcribed as a state diagram, and the sections from [Technical goals](#technical-goals) to [Where the chat-root rule came from](#where-the-chat-root-rule-came-from).
