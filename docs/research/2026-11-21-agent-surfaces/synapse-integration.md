# Synapse ↔ Warpcore: integration spec (2026-11-21)

**What this is.** Where Synapse plugs into Warpcore, where it stays out, and what Synapse has to change to work well under Warpcore. It is part of the Warpcore teardown.

**Status.** Proposal. It assumes Sean's direction of 2026-11-21: Warpcore is the coordinator, and Synapse is the brain, memory and tool surface. Sean has not confirmed the details yet. Nothing in any repo was changed.

**Sources.**
- Code: Synapse `main` at `91b04f3`; Warpcore `main` at `757bd8a`.
- Vault: `07-projects/26-synapse/` and `07-projects/32-warpcore/`.
- Research files beside this one: `rea/interface-options.md` (option F), `rea/extensibility.md`, `synthesis/design-and-journeys.md`, `rea/warpcore-today.md`, `rea/obsidian.md`, `rea/claude-code-projects.md` and `synthesis/feature-map.json`.

**Two naming notes.**
- "D1" below means **Warpcore's** D1 (`32-warpcore/README.md`: "Synapse is the product; Warpcore is its first client"). Synapse's own D1 is a different decision ("build a separate app, outside the workspace") and does not change.
- `design-and-journeys.md` calls "chat is the root" **D7**. Warpcore's README D7 is the engine order. The root rule probably comes from the engineering plan. This file says "D7 (project root)" to match the design doc. Fix the label when the decision is written down.

---

## 1. The answer first

- **Synapse integrates as the brain behind six user-facing things.** Those are cited answers in an Ask, project notes, project homes, linked-project rules, rules and skills per project, and tokens for trackers. Warpcore shows them. Synapse owns and writes them.
- **Synapse stops coordinating.** Warpcore launches agents, holds live claims and leases, runs handoffs, owns the session board, phone approvals, pairing, the relay, the task model and the Linear mirror. Synapse keeps naming *what* can be claimed (skills, batons, rules) and writing the baton when a handoff happens.
- **Boundary rule:** Synapse never locks, launches, schedules or shows live sessions. Warpcore never writes workspace files, holds tokens for trackers, or keeps its own memory. Every workspace write goes through Synapse's proposal writer.
- **The biggest gap is the API, not features.** Today Warpcore can reach exactly one remote route, `POST /v1/context`. It is read-only, Tailscale-only and has no project scope (`sy-service/src/remote.rs`). Everything else is a local JSON-RPC socket only the same user on the same machine can open (`sy-service/src/server.rs`). Warpcore needs a versioned **brain API**, on both transports, with device-key auth.
- **The second gap is the crate cut.** `sy-hub` holds both coordination (`registry`, `lease`, `score`, `handoff`, `stream`, `pair`, `phone`) and brain parts (`home`, `asks`, `order`, `work`, `seen`). It has to split before Warpcore can depend on the coordination half.
- **Must-do changes in Synapse (seven):** split `sy-hub`; brain API v2 with auth for non-local callers; scoped context with citations; project homes as Warpcore's project root, with links and memory scope; proposals (diff, apply, undo) over the API; events Warpcore can subscribe to; headless mode with unlock and guard answers that Warpcore can give. These are in §5.
- **Third-party apps keep the brain without Warpcore.** Claude Desktop, Cursor, Zed, Codex and Obsidian Copilot keep MCP tools, `sy prime`, rules, skills and sy-access. They lose live claims, the board, handoffs and phone approvals, unless Warpcore later offers coordination over MCP or ACP (K6).
- **Order:** paper decisions first, then the crate cut, then brain API v2. Then Warpcore's first five build items can each call one brain method.

---

## 2. Where Synapse integrates

Direction key:
- **read**: Warpcore asks, Synapse answers.
- **propose-write**: Warpcore sends a change; Synapse saves it as a proposal, and a person or a rule applies it.
- **event**: Synapse tells Warpcore something changed.

"Exists today" is about the **Synapse side**. "Partial" means the capability exists but Warpcore can't reach it (local socket only, or no scope).

| # | Warpcore feature or journey step | Synapse capability | Interface (today → needed) | Direction | Exists today? |
|---|---|---|---|---|---|
| 1 | **Ask with cited workspace sources** (`ask-box`, `cited-sources`; J1, J.5 item 3) | Router picks skills; files come back quoted as data, with work and `remote: false` files held back | `POST /v1/context {request}` → `{state, skills, files[{path,tokens,text}], left, withheld}` (`remote.rs::context`). Needed: `scope`, `project`, a line range per cited passage, a `version` per file | read | **Partial.** Works for tasks (w6-01, Warpcore `apps/api/src/workspace/sy-remote.ts`). No scope, no line citations, not used by chat (`replies.ts`) |
| 2 | **Project notes as versioned batons** ("What the project knows"; `mem-baton`, `mem-versioned`, E.3 card) | Baton writer: proposals with compare-and-swap (CAS), a 3 s quiet period, atomic all-or-nothing writes, exact undo, Linter-clean output | `sy-write::proposal::{apply, undo, undo_with}`, `sy-write::baton`; local API `proposals`, `proposal`, `apply` (+`commit`), `undo`, `dismiss` (`api.rs`). Needed: same over brain API v2 | read + propose-write | **Partial.** Built and tested. Local socket only |
| 3 | **Project homes as the root of Projects** (D7 project root; J.5 item 1 back-fill) | A project is its baton's path. Checkouts come from paths the baton and README name. A folder maps to a project | `sy-hub/src/home.rs::{batons, project_checkouts, project_of}`; local API `projects`, `project_timeline`, `project_connections`, `project_work` | read | **Partial.** Homes exist. No stable id (identity is a path, so a move breaks it). No remote method |
| 4 | **Project links and what crosses** (C.3, J11; `proj-links`, `cross-project-request`) | None. `project_connections` lists repos, trackers and tickets, not other projects. Frontmatter `related_projects` exists in READMEs but nothing reads it as a rule | Needed: a `links` block in the project home, and `context.get` honouring it | read + propose-write | **No** |
| 5 | **Recap and summaries** (E.2 recap, E.4 "Start fresh from a summary", `mem-tiered-summaries`) | Per-folder L0 lines and L1 overviews with a hash check (D250); agent-written summaries as proposals | `sy-service/src/summaries.rs`: `summaries_list`, `summaries_folder`, `summaries_propose`, `summaries_ask`, `summaries_take`; `crates/sy-direct` | read (+ propose-write) | **Partial.** Folder summaries, not per-worker recaps. **The worker recap stays Warpcore's** (it is about a live session). Synapse gives the project-level summary the recap and "Since" card cite |
| 6 | **Rules and skills per project** (`proj-instructions`, `mem-rules-files`, `tools-skills`, `tools-skill-picker`) | Rules for a project and surface; session rules with budget, scope and end date; skills picked by the router | MCP `rules {project, surface}`, `directions {item, request}`; `sy-surface/src/contract.rs::session_start`; `.sy/session-rules`; local API `skills`, `route`, `simulate` | read | **Yes for agents** (MCP). **Partial for Warpcore** (no remote method; tasks get skills only through `/v1/context`) |
| 7 | **Surface profiles: one capability set into each engine** (`ext-surface-profiles`; extensibility layer 2b; K15) | Surface catalog of 39 apps (`catalog/surfaces.json`, incl. `claude-code`, `codex`, `cursor`, `zed`, `obsidian`), detect, wire, install, rules | `crates/sy-surface/src/{connect, install, wire, rules, instances}.rs`; `sy setup <surface>` (L5.2). Needed: `surface.plan {engine, target_dir}` so Warpcore can equip a sandbox image or a worktree | read + propose-write (Synapse writes other apps' config as a reviewed plan) | **Partial.** Writes into local apps. No call to equip a Warpcore sandbox or a named folder |
| 8 | **sy-access tokens for Linear, GitHub, Jira** (J.5 item 5, J6; `tools-token-gateway`; K20) | The token gateway. Agents call `linear-sy`, `github-sy`, `jira-sy`; tokens never reach them | `crates/sy-access/src/{gateway, surfaces, mcp_oauth, relay, daemon}.rs`; Linear through `https://mcp.linear.app/mcp` with OAuth (`mcp_oauth.rs`) | read (Warpcore calls through it; never holds the token) | **Partial.** Built. **Refused this session:** `linear-sy` failed with "refused. Fix: … `sy-access register helper …`". The hint is in `client.rs` ("a rebuild changes its SHA-256, so the program is registered again by hand"). No `actor=app` token, no webhooks |
| 9 | **Context claims** (G.2, D238; K3: Synapse names the item, Warpcore holds the lock) | Item kinds and paths (skill, rule, harness, baton, plan item); the claim itself is a lease | Item naming: the model's kinds (`sy-model`). Lease: `sy-hub/src/lease.rs::LeaseTarget::item(kind, path)` (moves to Warpcore). Needed: `items.resolve {ref}` → `{kind, path, hash}` | read | **Partial.** Leases on context items are built (L5.5), but in the hub that moves. No brain method to name an item for an outside lock-holder |
| 10 | **Notices** (`mem-notices`; "Since you left: project notes changed") | Two kinds. (a) **Course-correction notices** for the next agent in a scope (`sy-model/src/notice.rs`, `.sy/notices`, L3.7), with seen-marks (`sy-hub/src/seen.rs`). (b) **Native notifications** for app events (`sy-service/src/notices.rs::for_event`) | (a) `sy prime` (`crates/sy/src/main.rs::prime`), MCP `rules` returns them. (b) desktop toasts. Needed: `notices.list {project}`, `notices.seen {ids, session}` and a `notice` event | read + event | **Partial.** (a) built for agents. Seen-marks are per machine in `hub.sqlite` (L5.8/L5.9 open). (b) should **not** show beside Warpcore's own push (two notifiers) |
| 11 | **Import of local sessions** (E.5, J10, J.5 item 4) | Logwatch reads identity, paths and timings of Claude Code, Codex and Cursor sessions, never prompts | `sy-hub/src/logwatch.rs` (`SURFACES = ["claude-code","codex","cursor"]`). Grouping input from Synapse: `home.rs::project_of(root, dir)` | read | **Logwatch moves to Warpcore** (coordination). **Project matching stays Synapse's**: Warpcore asks `projects.match {folders[]}` → home per folder. Matching exists (`project_of`), but no remote method |
| 12 | **Obsidian deep links and vault writes** (`deep-links`; obsidian.md §Deep links) | Synapse is the only vault writer next to Obsidian. CAS, 3 s quiet period (`sy-write/src/proposal.rs::QUIET`), Linter parity (`sy-write/src/linter.rs`), `.obsidian` skipped (`sy-plan/src/dialect.rs`) | Writes: proposals only. Links: Warpcore builds `obsidian://open?vault=&file=` from paths Synapse returns. Note → Warpcore links (`warpcore://session/<id>`) are written into batons **by Synapse**, as plain links | read + propose-write | **Yes** for safe writes. **No** for links. Needed: `vault` name in `brain.hello` so Warpcore can build the link, and an allow-list for CLI calls (§5, S7) |
| 13 | **Calendar connector** (`cal-read`, `cal-meeting-prep`; K30) | None in code. The design puts calendar reads in Synapse ("Synapse holds the calendar, writes need an OK") | Needed: a calendar source through sy-access (layer 3), read-only busy windows first | read | **No** (only a date helper in `sy-harness/src/calibrate.rs`) |
| 14 | **Memory scope per project** (F.3; `mem-project`, `proj-context-isolation`, `memory-scope`) | Persona walls and `remote_context_exclude` (folder list), `persona: work` and `remote: false` per file (`remote.rs::withheld`) | Needed: `memory_scope: default \| project-only` per home, enforced in `context.get` | read | **Partial.** Walls are by persona and folder, not by project |
| 15 | **Open decisions and working order** ("Waiting on you" for decisions; `pm-asks`, `pm-working-order`) | `asks.md` per project, four kinds, quoted answers; one list that orders items and the asks that block them | `sy-hub/src/asks.rs`, `order.rs`, `work.rs`; local API `asks_view`, `ask_answer`, `ask_drop`, `asks_sync`, `project_worklist`, `work_view` | read + propose-write | **Partial.** Built, local only. `order.rs` reads live claims to move an ask up, so after the split it must take claims **as input** from Warpcore |
| 16 | **Handoff baton** ("Continue elsewhere"; G.3) | Handoff writes the baton's Live handoff fields as a proposal, a notice and a ready prompt | `sy-hub/src/handoff.rs` (moves), `sy-write::baton` (stays); local API `handoff_offer`, `handoff_cancel` | propose-write | **Partial.** The baton half must become a brain call, `baton.propose {project, fields, checkpoint}`. Warpcore's task `Checkpoint` already matches the baton shape (`warpcore-today.md`) |
| 17 | **Agent-written learnings** (`mem-agent-written`, `mem-auto`, `mem-view-edit`) | MCP `propose_change`, `propose_retire` (creates / destructive tags, D249); the harness gates (L1.4) | `sy-service/src/mcp/catalog.rs::specs` (10 tools, cap `MAX_TOOLS = 12`) | propose-write | **Yes** |
| 18 | **Workspace search for Asks** (`conv-search-semantic`, `tools-workspace-mcp`) | Index search; optional local embeddings (`sy-embed`) | MCP `search`, `read`; local API `files`, `file`, `backlinks`, `graph` | read | **Yes** over MCP; **partial** for Warpcore |
| 19 | **Lock state** (one-line failure, J.5 item 3: "a locked brain says so") | The service lock: while locked, every content method is refused | Local `-32001` (`api.rs::RpcError::LOCKED`); remote `423` (`remote.rs::serve`) | read + event (`lock`) | **Yes.** Warpcore already maps it (`apps/api/src/workspace/context.ts`: `empty("locked")`) |

**Synapse-owned features in `feature-map.json`.** 43 of 260 rows have `warpcore_target.owner == "synapse"`. By the touchpoints above:

| Touchpoint | Feature ids (priority, phase) |
|---|---|
| 1 Ask with sources | `proj-ask-mode` (must, now), `mem-workspace-chat` (must, now), `mem-workspace-tasks` (must, now; built) |
| 2 Project notes | `mem-baton` (must, now), `mem-versioned` (must, next), `mem-view-edit` (must, next), `mem-off` (should, next) |
| 3–4, 14 Homes, links, scope | `proj-workspace-homes` (must, now), `proj-context-isolation` (must, now), `mem-project` (must, now), `proj-knowledge` (should, next) |
| 5 Summaries | `mem-tiered-summaries` (should, next) |
| 6 Rules and skills | `proj-instructions` (must, now), `mem-custom-instructions` (must, now), `mem-rules-files` (must, now), `tools-skills` (must, now), `tools-skill-picker` (should, next), `tools-slash-commands` (should, next), `perm-rules` (should, next), `perm-plain-policy` (could, later), `set-personality` (could, later), `proj-custom-assistants` (could, later) |
| 7 Surface profiles | `ext-surface-profiles` (should, next), `ext-bundle-export` (could, later), `ext-brain-modules` (could, later) |
| 8 Tokens and tools | `tools-token-gateway` (should, next), `tools-mcp-local` (must, now), `tools-mcp-remote` (should, next), `tools-directory` (could, later), `tools-search` (could, later), `tools-workspace-mcp` (must, now) |
| 10 Notices | `mem-notices` (could, next) |
| 13 Calendar | `cal-read` (could, later), `cal-meeting-prep` (could, later) |
| 15 Decisions | `pm-asks` (should, next), `pm-working-order` (should, next) |
| 17–18 Learnings, search, recall | `mem-agent-written` (should, next), `mem-auto` (should, next), `mem-chat-recall` (should, next), `mem-structured` (could, later), `conv-search-semantic` (should, next) |
| Import from other assistants | `conv-import` (could, later), `mem-import` (could, later) |

Two rows need a note:
- `mem-chat-recall` and `conv-search-semantic` search **Warpcore's chats**. Those live in Warpcore's Postgres. Synapse can only index them if Warpcore files chat summaries as workspace notes, through proposals. Recommendation: Warpcore searches its own chats. Synapse searches the workspace. The Ask shows both as sources.
- `mem-auto` must stay reviewable. It means "proposals Synapse drafts", never silent writes. That beats Claude Code Projects, whose memory has "no diff or undo" (`claude-code-projects.md` §17).

---

## 3. Where Synapse stays out

### 3.1 What Synapse must not do once Warpcore coordinates

| Synapse must not … | Why | Where it is today |
|---|---|---|
| Launch or host agents, or resume a project with one | Starting processes and owning sandboxes is coordination. Two launchers would mean two boards | `sy-service/src/resume.rs` (`local`, `cloud`); app button in Projects |
| Hold live claims, leases or the contention score | One lock-holder per machine. Two would race (interface-options §8 risk 1) | `sy-hub/src/{lease, steady, score, contend}.rs` |
| Keep the session registry, family tree or ledger of live sessions | One registry must hold sandbox tasks and local sessions together | `registry.rs`, `store.rs`, `ledger.rs`, `family.rs` |
| Run logwatch or receive session hooks | Seeing sessions is the board's input | `logwatch.rs`; `sy sessions hook …` from `sy-surface` |
| Show a session board, a Coordination place or a Devices place | Users would see two boards (A.1: one "Worker" concept) | `app/src/places/{coordination, agents, devices}` |
| Answer approvals from the phone, or run its own phone app | One phone app (K22). Approvals are tied to the worker that waits | `sy-hub/src/phone.rs`; `pwa/` |
| Pair devices, keep the roster, run the relay, Web Push or transport | Warpcore is the app on every device. Device trust must have one owner | `pair*.rs`, `roster.rs`, `device_key.rs`, `kit.rs`, `stream.rs`, `links.rs`, `transport.rs`, `gitdrop.rs`, `seal.rs`; `relay/` |
| Host plugins or keep a plugin manager | One plugin host (extensibility §4 risk "Duplication"). Synapse takes plugin parts only as proposals and surface installs | none yet; avoid adding one |
| Route models, hold model keys or set speed floors | The gateway on the server owns layer 4. Synapse "doesn't run a model of its own" (plan 18 §3.1) except local helper models | `crates/sy-models` (local files check only: fine to keep) |
| Own task state or the attention states | Task model and the state set (D.1) are Warpcore's | `order.rs` mixes claims into ask order (see §5 M1) |
| Mirror Linear or file issues | The mirror is Warpcore's (`apps/monitor/src/linear.ts`). Synapse brokers the token only | — |
| Run the git pre-commit guard for claims | It enforces claims, so it follows the claims | `sy-hub/src/lib.rs` collisions; `sy-service/src/guard.rs` keeps only the MCP destructive-tool ask |
| Send its own desktop notifications for things Warpcore also pushes | Two notifiers for one event. Keep Synapse's for brain-only events (Health, listener inbox) when Warpcore isn't installed | `sy-service/src/notices.rs` |

### 3.2 What Warpcore must not do

| Warpcore must not … | Why |
|---|---|
| Write vault or workspace files directly, including through the Obsidian CLI (`append`, `property:set`, `eval`) | It would skip CAS, the quiet period and Linter parity, and race Obsidian's editor (`obsidian.md` item 5) |
| Hold tracker or code-host tokens | sy-access keeps them out of every agent and app. Warpcore calls `linear-sy` like any agent. Model keys stay in the gateway |
| Keep its own memory store (facts, preferences, "auto memory") | Two memories drift. Project memory **is** the baton and asks (F.2) |
| Parse batons, `asks.md` or checklists itself | Synapse already parses them (`work.rs`, `asks.rs`). A second parser drifts with the dialect layer (L0.3) |
| Pick skills or rules itself | The router and the surface profiles own that, so every surface gets the same set |
| Build a third search index over the vault | Obsidian serves people, Synapse serves agents (`obsidian.md` §Search) |
| Decide what a project may read across a link | Synapse enforces scope. Warpcore only stores the link record and shows it |

### 3.3 The boundary rule, in one sentence

**Synapse knows and writes the workspace; Warpcore runs, locks and shows the work; neither does the other's job, and the only write path into the workspace is a Synapse proposal.**

---

## 4. Third-party surfaces without Warpcore

What each one keeps from Synapse alone, and what it loses.

| Surface | Keeps from Synapse alone | Loses without Warpcore | How it connects |
|---|---|---|---|
| **Claude Code CLI** | MCP tools (`search`, `read`, `directions`, `rules`, `proposals`, `propose_change`…), `sy prime` notices at start, rules and skills written by `sy-surface`, `linear-sy` / `github-sy` / `jira-sy`, the destructive-tool guard | Live claims and clash cards, enforced pauses (PreToolUse hook goes to Warpcore's daemon), handoffs, the board, phone approvals | `sy setup claude-code` (L5.2) |
| **Claude Desktop** | MCP tools, sy-access MCPs | Everything live. It has no hooks, so it was always "advised" (D266) | `catalog/surfaces.json` row `claude-desktop`; MCP config |
| **Cursor** (app and CLI) | MCP tools, `.cursor/rules` rendered by `sy-surface`, hooks for `sy prime` | Claims (Cursor's own writes can't be stopped anyway), session import (logwatch moves to Warpcore) | `sy setup cursor` |
| **Codex** | MCP tools, `AGENTS.md` contract section (L0.5), skills, `sy prime` hook | Claims, board, handoffs, import | `sy setup codex`; `~/.codex/config.toml` |
| **Zed (ACP)** | MCP tools through `context_servers`, rules | Everything live. Zed agents run over ACP, which only Warpcore's adapter speaks | Catalog row `zed` |
| **Obsidian Copilot (Agent Mode)** | Nothing today. It runs Claude Code, Codex or OpenCode over ACP and writes with `fs/write_text_file`, outside Synapse. If pointed at Synapse's MCP, it gets the tools | Its sessions are invisible to any board. Its writes skip proposals. Its memory (`copilot/memory/`) is a second store | K29: retire Agent Mode, or point it at Synapse's MCP |
| **Any surface, Warpcore installed on that machine** | All of the above, plus claims, collisions, handoffs and import, **if** Warpcore's coordinator runs with its window closed (K5) | Nothing | Hooks forward to Warpcore's daemon |
| **Any surface, coordinator offline** | Git fallback for claims and batons (`gitdrop.rs`, competitive review §5 item 4) | Live presence until it reconnects | — |

**What makes these cases work:** the brain must stay installable and runnable **without Warpcore**. D244 ("no dependence on it") and K2 ("Synapse-only users still supported") both say so. Sean should confirm K2 still holds.

---

## 5. Changes needed in Synapse

Sizes: **S** ≤ 3 days, **M** 1–2 weeks, **L** 3+ weeks. "New" means new code; "change" means it changes existing code or docs.

### Must (blocks option F or Warpcore's first five build items)

| # | What | Why (unblocks) | Where | Size | Depends on | New / change |
|---|---|---|---|---|---|---|
| **M1** | **Split `sy-hub`** into `sy-coord` (registry, lease, steady, score, contend, handoff runner, family, logwatch, ledger, store, stream, links, transport, gitdrop, seal, pair, roster, device_key, kit, phone, removal, copies) and `sy-brain` (home, asks, order, work, seen). `order.rs` takes claims **as an input** instead of reading the hub store. `handoff.rs` calls a `sy-brain::baton_propose` instead of `sy-write` directly. Keep `sy-session` as a re-export shim, as today | Lets Warpcore depend on `sy-coord` by git (option-F step 3) without pulling the brain. Ends the "two coordinators" risk | `crates/sy-hub/src/*`; `sy-session/Cargo.toml` (already a shim); `sy-service/src/coordination.rs` | M | Stage L device checks done first (step 2) | Change |
| **M2** | **Brain API v2**: one versioned method set (see §6), served on the local socket (for Warpcore's desktop shell and coordinator) and on a remote HTTPS listener (for Warpcore's server). `hello` negotiates `{api, brain}` versions. Remote auth: a Warpcore-issued device key per caller, scoped (`server`, `desktop`, `phone`), on top of today's bearer token during the move | Every touchpoint in §2 except MCP. J.5 items 1, 3, 4 | `sy-service/src/remote.rs` (one route today), `api.rs` (`hello` api 1), `server.rs`; device trust from `sy-hub/src/device_key.rs` (moving) | L | M1; M9 for device keys | Change + new |
| **M3** | **Scoped context with citations**: `context.get {request, scope: workspace\|project\|none, project?, budget?}` returns passages with `path`, `lines`, `version` (hash) and `why` (which skill or rule picked it). Keep "withheld counts, never names" | Ask with source chips (J1, J.5 item 3, `cited-sources`, `proj-ask-mode`). "Why were these picked" for P3 (J1-P3) | `remote.rs::context` (whole files today); `crates/sy-route` (route `load_set.matched`) | M | M2 | Change |
| **M4** | **Project homes as Warpcore's root**: a stable `home_id` per project (kept in the README frontmatter, so a move doesn't break it), `projects.list` / `project.get` / `projects.match {folders}` | D7 project root and the back-fill in J.5 item 1. Grouping for import (E.5) | `sy-hub/src/home.rs` (path is the identity today); `sy-service/src/project.rs`, `sessions.rs` | M | M1, M2 | Change |
| **M5** | **Proposals over the API**: `proposal.create` (edits or baton fields), `proposals.list {project}`, `proposal.get` (with diff), `proposal.apply`, `proposal.undo`, `proposal.dismiss`; errors for CAS conflict and quiet period are typed, not text | "What the project knows" card with Accept / See diff (E.3), handoff baton (G.3), `mem-versioned`, `mem-view-edit` | `sy-write/src/proposal.rs`; local API `proposals`, `proposal`, `apply`, `undo`, `dismiss` | M | M2 | Change |
| **M6** | **Events Warpcore can subscribe to**, with a resumable cursor: `baton.changed`, `proposal.saved`, `proposal.applied`, `proposal.undone`, `notice.raised`, `asks.changed`, `lock.changed`, `summaries.stale`. Remote form: a long-poll or SSE route on the brain listener | "Since you left: project notes changed" (E.4), the snapshot rule (F.2), badges for proposals | Local `subscribe` exists (`api.rs`; events `change`, `status`, `proposal`, `contested`, `lock`, `listener`, `watch`) with no cursor and no remote form | M | M2 | Change + new |
| **M7** | **Headless mode and service lifecycle**: the service runs and serves with no Synapse.app window. Unlock can be asked for by Warpcore's shell (OS auth on the device, never a password over the wire). The destructive-tool guard's answer (`guard_answer`, today "only the app", by the access registry's `ui` role in `guard.rs::is_app`) can come from Warpcore's shell once registered | Warpcore installs "with the brain inside" (P1, interface-options §6.4); K4; K5 | `sy-service/src/autostart.rs` (SMAppService on Mac, `schtasks` on Windows: built), `lock.rs`, `guard.rs`; `api.rs` `OPEN` list (`unlock` etc.) | M | M2; Warpcore shell (step 4) | Change |

### Should (needed for "Next" journeys)

| # | What | Why | Where | Size | Depends on | New / change |
|---|---|---|---|---|---|---|
| **S1** | **Project links in project homes**: a `links:` block (`to`, `type: uses\|feeds\|shares-repo\|related`, `crosses`, `needs_ok`). `context.get` for project A loads B's **public notes** only when the link allows. Links change only by proposal | J11, `proj-links`, `cross-project-request`, `delivery-card` (C.3; K25) | `home.rs`; new `sy-brain::links`; `remote.rs::withheld` gains a link check | M | M3, M4 | New |
| **S2** | **Per-project memory scope**: `memory_scope: default\|project-only` in the home; enforced in `context.get` and MCP `search` | F.3, `mem-project`, `proj-context-isolation` | `remote.rs::withheld` (persona and folder today); `mcp/mod.rs` | S | M3, M4 | Change |
| **S3** | **Context items you can name for a lock**: `items.resolve {ref}` → `{kind, path, hash}`, and `items.changed` in events. Warpcore holds the lease; Synapse refuses a proposal on an item whose claim is held by another session, **if** Warpcore says so in the call (`claim_token`) | K3; G.2 "claims on context" (D238) | `sy-model` kinds; `lease.rs::LeaseTarget::item` moves to `sy-coord` | S | M1, M5 | New |
| **S4** | **Notices over the API**: `notices.list {project, surface}`, `notices.seen {ids, session}`. Seen-marks move from per-machine `hub.sqlite` to Warpcore's registry, with Synapse reading them through a callback, or stay in the brain and sync by git | `mem-notices`; prime parity for Warpcore-launched workers | `sy-hub/src/seen.rs`, `sy-model/src/notice.rs`, `crates/sy/src/main.rs::prime` | S | M1, M2 | Change |
| **S5** | **sy-access: fix the registration, then app tokens and webhooks**. (a) Registration survives a rebuild: register by signing identity or install path, not only SHA-256, or have `sy setup` re-register (today: "a rebuild changes its SHA-256, so the program is registered again by hand", `client.rs`). (b) A second Linear identity of kind `app` (`actor=app`) next to the personal one. (c) Linear webhooks arrive through the relay (now Warpcore's) and are verified in sy-access, which hands Warpcore only the event, never the token | J.5 item 5 (Linear mirror), J6, K19–K21. The `linear-sy` refusal this session | `crates/sy-access/src/{client, daemon, mcp_oauth, gateway, relay}.rs` | M | Relay ownership decided (K1) | Change + new |
| **S6** | **Surface-profile export**: `surface.plan {engine, target}` writes MCP entry, skills, rules and hooks into a named folder or sandbox image, and `surface.bundle {engine}` emits a native plugin (Claude Code first) | Equip Warpcore sandboxes and worktrees the same way as local apps (extensibility §3.2, K15, K18); `ext-bundle-export` | `sy-surface/src/{install, wire, rules, contract}.rs`; `catalog/surfaces.json` | M | M2 | Change + new |
| **S7** | **Obsidian coexistence**: (a) ignore `copilot/copilot-conversations/` and `copilot/memory/` in the public workspace repo, or have Synapse flag them as a Health issue; (b) a CLI allow-list: Synapse may call read-only `obsidian` commands (`tabs`, `search`, `base:query`), never `eval`, `command`, `append`, `property:set`; (c) a `vault` name in `hello` for deep links; (d) a Health check that warns when Copilot Agent Mode is on (K29) | J8 (Obsidian links plugin), privacy of a public repo (`obsidian.md` items 2–5) | `sy-plan/src/dialect.rs`, `sy-check`; catalog row `obsidian` | S | — | New |
| **S8** | **Vocabulary alignment**: adopt the A.1 words in Synapse's glossary for anything Warpcore shows (Project, Ask, Task, Worker, Waiting on you, Ready to check, What the project knows, Linked project). "Baton" stays a P3 word behind Details | One set of words across both apps (K23; principle 1) | `app/src/lib/glossary.ts` (today: Harness, Criterion, Run, … Baton, Memory tier); `places/coordination/words.ts`, `devices/*-words.ts` | S | Paper decision (step 1) | Change |
| **S9** | **Device identity hand-off**: the brain trusts Warpcore-issued device keys; a short period where Synapse's own bearer token and roster also work; then the roster moves | Pairing moves to Warpcore (K1); M2's remote auth | `remote.rs` (bearer token from `remote-context.token`), `sy-hub/src/{device_key, roster, pair}.rs` | M | M1; Warpcore pairing (step 6) | Change |

### Could (later, or nice to have)

| # | What | Why | Where | Size | Depends on | New / change |
|---|---|---|---|---|---|---|
| **C1** | **Synapse.app screens: fold, keep or retire** (table below) | K4: "best integrated through Warpcore" | `app/src/places/*` | M (per area) | M7, Warpcore shell | Change |
| **C2** | **Calendar source** through sy-access: read-only busy windows; prep briefs as proposals | `cal-read`, `cal-meeting-prep` (K30) | `crates/sy-source`, `sy-access` | M | S5 | New |
| **C3** | **Chat-summary intake**: Warpcore files a chat's summary as a workspace note by proposal, so later Asks can cite it | `mem-chat-recall` | `sy-write`; routing map | S | M5 | New |
| **C4** | **Import memory from other assistants** (Copilot `copilot/memory/*.md`, ChatGPT export) through the holding area | `mem-import`, `conv-import`; ends Copilot's second store | `sy-service/src/holding.rs` (L6.9) | S | — | Change |
| **C5** | **Brain-module plugins** (layer 6) | `ext-brain-modules` | Crates behind `sy-service` | L | `pluginApi` stable (K16) | New |

**C1 detail: Synapse.app places.**

| Place (`app/src/places/…`) | Proposal | Reason |
|---|---|---|
| `coordination`, `agents`, `devices`; the whole `pwa/` | **Move to Warpcore, then retire here** | Coordination is Warpcore's. Same React 19 + Unicron stack, so the screens move as they are |
| `projects`, `knowledge`, `search`, `history`, `checks` (proposals, Health) | **Fold into Warpcore** as "What the project knows", project Files, and Settings → Brain health | These are the brain's views of a project. Users meet them inside a project |
| `skills`, `sources`, `harnesses`, `graph` | **Fold later**, behind Settings → Brain (P3) | Expert tools. Keep in Synapse.app until Warpcore has parity |
| `start`, `welcome`, `personas`, `workspaces`, `workspace`, `draft` (onboarding, create, import) | **Keep in Synapse** as a flow Warpcore opens during first run | Onboarding writes a whole workspace. It is brain work, and Synapse-only users need it |
| `settings` (access, notifications, lock) | **Split**: access and lock stay in a small Synapse surface; notifications defer to Warpcore when installed | sy-access must stay the only token holder |
| `overview` | **Retire** once Warpcore's project page exists | Two home screens |

### Docs and plans to update (do these first, in one pass)

| Doc | Change |
|---|---|
| `synapse/docs/plan/18-workspace-layers.md` §2 | Move "Coordinate live agents: claims, collisions, handoffs" to "doesn't". Add "Name context items others may lock" to "does" |
| Plan 18 §6 (Layer 3: Coordination), §6.3, §6.5 | Mark as moved to Warpcore. Keep the design text as Warpcore's spec |
| `synapse/docs/plan/decisions.md` D239, D244, D247, D254, D258, D266 | Supersede with one new row: "Warpcore coordinates; Synapse is the brain" (reasons from interface-options §2) |
| `32-warpcore/README.md` D1 | Flip: "Warpcore is the product people open; Synapse is the brain it ships with and others use" (K2) |
| `26-synapse/notes/competitive-review_2026-11-15.md` §5 items 3, 4, 5 | Note that the coordination layer moved. Item 7 ("sit beside the editor") now binds Warpcore too |
| `synapse/docs/remote-context.md` | Replace with the brain API v2 page (routes, auth, scopes, failure lines) |
| `synapse/docs/stage-l/STAGE-L.md` L5.1–L5.19 | Mark the owner change. L5.14 (phone web app) and L5.19 (Coordination and Devices places) become Warpcore items |
| `docs/personas.md` | Add "Synapse-only user" and "Warpcore user" paths |
| `26-synapse/SESSION-STATE.md` | Baton says 2026-11-17; repo is at D276 / L6.12. Refresh before the move |

---

## 6. Contract sketch: the brain API

### 6.1 Shape

- **Two transports, one method set.**
  - **Local:** today's JSON-RPC 2.0 over the Unix socket or named pipe (`server.rs`). Used by Warpcore's desktop shell and coordinator on the same machine.
  - **Remote:** HTTPS on a Tailscale or paired address. `POST /v2/<method>` with a JSON body, plus `GET /v2/events?after=<cursor>` (long-poll or SSE). Used by Warpcore's server.
- **Third-party agents keep MCP.** The MCP tools stay at ≤ 12 (D249). The brain API is for Warpcore and other trusted apps, not for agents.

### 6.2 Methods (minimum)

| Method | Request | Response |
|---|---|---|
| `hello` | `{api: 2, client: "warpcore", client_version}` | `{api: 2, brain_version, vault: {name, kind: obsidian\|plain}, locked, device}` |
| `context.get` | `{request, scope: "workspace"\|"project"\|"none", project?: home_id, budget?: {files, chars}}` | `{state: attached\|none\|locked, sources: [{path, lines: [from,to], version, why, text, project}], skills[], left[], withheld: n}` |
| `projects.list` | `{}` | `[{home_id, name, baton_path, checkouts[], memory_scope, links[], persona}]` |
| `project.get` | `{home_id}` | `{…list row, next_step, asks_open: n, decisions_recent[3], proposals_open: n, version}` |
| `projects.match` | `{folders[]}` | `[{folder, home_id?, reason: registered\|checkout\|none}]` |
| `baton.read` | `{home_id}` | `{fields: {tldr, focus, next_action, blocked_on…}, version}` |
| `baton.propose` | `{home_id, fields, checkpoint?, base_version, why}` | `{proposal_id}` or error `conflict` |
| `proposal.create` | `{title, why, rule, edits[], files[], effect}` (same as MCP `propose_change`) | `{proposal_id}` |
| `proposals.list` / `proposal.get` | `{home_id?}` / `{id}` | rows / `{…, diff, review_context}` |
| `proposal.apply` / `.undo` / `.dismiss` | `{id, by, from_device}` | `{applied_version}` or error `conflict`, `quiet`, `locked` |
| `asks.list` / `ask.answer` | `{home_id}` / `{id, words, by, via}` | rows / `{proposal_id}` |
| `order.get` | `{home_id, claims: [{item\|path, holder}]}` (claims come **from** Warpcore) | ordered items and asks |
| `rules.get` | `{home_id?, surface?}` | `{rules[], notices[]}` (as MCP `rules`) |
| `notices.list` / `notices.seen` | `{home_id, surface?}` / `{ids, session}` | rows / `{ok}` |
| `summaries.get` | `{home_id \| folder}` | `{l0, l1, fresh}` |
| `items.resolve` | `{ref}` (path, skill name or `#anchor`) | `{kind, path, hash}` |
| `links.get` / `link.propose` | `{home_id}` / `{from, to, type, crosses, needs_ok}` | rows / `{proposal_id}` |
| `surface.plan` | `{engine, target: {kind: folder\|image, path}}` | `{plan_id, writes[]}` (a reviewed plan, like `setup_plan`) |
| `access.status` | `{service?}` | `[{service, identity, verdict: ready\|refused\|not-signed-in, fix}]` (verdicts from `sy-access/src/lib.rs`) |
| `events` | `{after: cursor, kinds?[]}` | `[{cursor, kind, home_id?, at, data}]` |

### 6.3 Versioning and compatibility

- **`hello` decides.** A client names its `api`. The brain answers with its own. Today a wrong number is refused (`api.rs` tests send `"api":9`). Keep that.
- **Additive inside a major version.** New fields and methods may appear. A client must ignore fields it doesn't know.
- **One old major version supported for one release** after a new one ships. API 1 (today's local methods and `/v1/context`) stays until Warpcore's server moves to v2.
- **Contract tests in both repos.** Warpcore's `packages/contracts` holds the request and response types. A shared fixture set runs in Synapse's CI against a real `sy-service`, and in Warpcore's CI against `apps/api/src/workspace/fake.ts`.
- **Every answer carries `brain_version`.** Warpcore logs it with each task's `context` (it already stores `tasks.context`).
- **Data is data.** Every `text` is quoted as data and scrubbed before it reaches a model (w3-03). That rule is the same on both sides.

### 6.4 Failure modes: what Warpcore shows

| Case | Brain signal | One line Warpcore shows |
|---|---|---|
| Brain locked | `423` / `-32001` / `state: locked` | "Workspace is locked on Personal Mac. Unlock it there." |
| Brain offline (Mac asleep, Tailscale down, 4 s timeout) | No answer | "Answered without project notes: workspace is offline." |
| Version mismatch | `hello` refused | "Update Synapse to use project notes." |
| Some sources held back | `withheld: n > 0` | "2 sources held back (work or private)." (P3 Details only) |
| Notes changed under a proposal | `conflict` | "Project notes changed. Review the update again." |
| File being edited in Obsidian | `quiet` | No line. Retry after 3 s, then "Waiting for you to stop typing in Obsidian." |
| Token gateway refused | `access.status` verdict `refused` | "Linear isn't connected. Fix it in Settings → Connections." |
| Link forbids the read | Source dropped, counted in `withheld` | "Unicron's notes aren't shared with this project." |

---

## 7. Sequencing

### 7.1 Option-F migration order, with the Synapse changes in it

| Step (interface-options §8) | Synapse work in this step |
|---|---|
| 1. Confirm the split on paper | All doc updates in §5. A.1 words into both glossaries (S8). New decision row in Synapse; Warpcore's D1 flipped |
| 2. Finish Stage L device checks | None new. Checks run on today's code, so a failure isn't blamed on the move |
| 3. Cut the hub crate | **M1** (split `sy-hub`). Start **M2** (brain API v2 skeleton, `hello` v2) |
| 4. Warpcore desktop shell + read-only Workers view | **M2** local transport, **M4** (homes), **M3** (scoped context), **M5** (proposals), **M7** (headless, unlock from the shell). Synapse's `coord_sessions` and `coord_family` stay readable for the Workers view until step 5 |
| 5. Warpcore coordinator daemon; flip the Personal MBP | **S3** (items for locks), **S4** (notices), `order.get` taking claims as input. `sy sessions hook` forwards to Warpcore for one release |
| 6. Server coordinator, relay, pairing, phone | **M2** remote transport, **M6** remote events, **S9** (device keys), **S5** (webhooks through the relay) |
| 7. Retire Synapse's coordination screens and PWA | **C1** (fold, keep, retire). **S6** export for sandbox images |

### 7.2 Design roadmap's first five build items (J.5)

| J.5 item | Synapse call it needs | Synapse change | Can it start before? |
|---|---|---|---|
| 1. Migration `0017_projects` (project root, back-fill from homes) | `projects.list`, `projects.match` | **M4** | Yes: back-fill can read baton paths from `home.rs::batons` once, through today's local `projects` method, then switch to `home_id` |
| 2. State set and recap | None (Warpcore's own) | — | Yes |
| 3. Ask with sources | `context.get {scope, project}` with `lines`, `why` | **M3** (on M2) | Partly: v1 `/v1/context` gives file-level chips today. Line chips wait for M3 |
| 4. Workers view (read-only) and import | `coord_sessions`, `coord_family` (today, local); `projects.match` | **M4** for grouping | Yes, read-only, on today's local API through the desktop shell |
| 5. Linear mirror v1 (out) | `access.status`; `linear-sy` with an app identity | **S5** (a) now, (b) and (c) before inbound | (a) yes, now. App identity and webhooks wait for S5 |

**Critical path:** S5(a) and M1 can start today, in parallel. M2 → M3 / M4 / M5 come next, because J.5 items 1, 3 and 4 each wait on one of them.

---

## 8. The boundary

```mermaid
flowchart LR
  subgraph WC["Warpcore: runs, locks and shows the work"]
    UI["Desktop shell + PWA<br/>Project page, Ask, Board, Waiting on you"]
    CO["Coordinator daemon (sy-coord crates)<br/>registry, leases, handoff runner, logwatch, hooks"]
    SV["Server: API + Postgres<br/>tasks, Linear mirror, relay, pairing, sandboxes"]
    GW["Model gateway (keys here only)"]
  end
  subgraph SY["Synapse: knows and writes the workspace"]
    API["Brain API v2<br/>hello · context.get · projects · baton · proposals<br/>asks · order · rules · notices · summaries · items · links · events"]
    BR["sy-brain: homes, asks, order, work, seen"]
    WR["sy-write: proposals, CAS, 3 s quiet, undo"]
    RT["sy-route + sy-direct: router, summaries"]
    SF["sy-surface: surface profiles, contract, prime"]
    AC["sy-access: linear-sy, github-sy, jira-sy (tokens here only)"]
    MCP["MCP tools (≤ 12)"]
  end
  V[("Workspace vault<br/>git + Obsidian")]
  OB["Obsidian (people edit)"]
  TP["Claude Code · Codex · Cursor · Zed · Claude Desktop"]

  UI -->|read / propose| API
  CO -->|baton.propose on handoff<br/>items.resolve for locks| API
  SV -->|context.get for tasks<br/>events| API
  API --> BR & WR & RT & SF & AC
  WR -->|only writer| V
  OB <-->|edits| V
  RT -->|reads| V
  SF -->|equips| TP
  TP -->|MCP, sy prime| MCP
  MCP --> WR
  TP -. hooks .-> CO
  CO -->|launch, lock| TP
  SV -->|calls through, never holds tokens| AC
  UI -. deep links obsidian:// .-> OB
  SV --> GW
```

**Reading the picture.** Arrows into the vault come only from `sy-write`. Arrows that start, stop or lock agents come only from Warpcore's coordinator. Tokens sit in two places: tracker tokens in sy-access, model keys in the gateway.
