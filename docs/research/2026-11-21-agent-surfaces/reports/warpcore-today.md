# Warpcore today, and what Synapse offers it (2026-11-21)

Read-only inventory, made from the code on `main` at `757bd8a` plus the vault baton. Nothing was changed.

- **Repo root (R):** `/Users/snds/Projects/warpcore/.claude/worktrees/warpcore-agent-chat-analysis-1219f8`
- **Baton:** `/Users/snds/Projects/Workspace/07-projects/32-warpcore/` (SESSION-STATE last updated 2026-11-08; checklist snapshot 2026-11-05)
- **Synapse:** `/Users/snds/Projects/synapse` and `/Users/snds/Projects/Workspace/07-projects/26-synapse/`

**A caution on status.** `checklist.md` is stale. Its snapshot (2026-11-05) leaves W4–W7 and mon-1..4 unticked, but the code and the git log (184 commits) show most of them built and merged. Below, **built** means "in the code, with tests". When it also says "(unchecked live)", the baton says nothing has proved it on real devices or in production yet.

Stack: React 19 + Vite web app on Unicron (`apps/web`); Hono API on Node 22 (`apps/api`); Postgres 17 through Drizzle; Hocuspocus/Yjs doc sync; LiteLLM gateway (`deploy/gateway`); QEMU microVM sandbox manager (`apps/sandbox`); artifact host on its own origin (`apps/artifacts`); session monitor (`apps/monitor`); Cloudflare Access for sign-in. Each user is `ownerSub` (Access subject).

---

## 1. Conversations

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Create / list / open / delete a chat | built | `apps/api/src/sessions/routes.ts` (`GET/POST /api/sessions`, `GET/PATCH/DELETE /api/sessions/:id`); `apps/web/src/chat/conversation-list.tsx` | Delete says what goes with the chat (canvases, notes) and can't be undone |
| Streamed replies that resume after a drop | built | `POST /:id/replies`, `GET /:id/replies/:replyId/events` (SSE with IDs), `GET /:id/replies/active`; `apps/api/src/sessions/replies.ts`; w1-02 | Replies in progress live in API memory: an API restart loses a partial reply (never a finished one) |
| Stop a reply | built | `POST /:id/replies/:replyId/cancel`; message `status` enum `complete/interrupted/cancelled` | |
| Edit last message / retry | built | `DELETE /:id/turns/last`; "Edit message" in `apps/web/src/chat/message-bubble.tsx`; `e2e/edit-copy.e2e.ts` | Edits only the last turn. No branching/forking of a chat |
| Copy message, copy code | built | `message-bubble.tsx`, `conversation.test.tsx` | |
| Rename, pin, archive (with Undo), project tag | built | `sessions.pinned_at/archived_at/project_tag`; `apps/web/src/chat/list-dialogs.tsx`, `list-view-menu.tsx`; `docs/help/chat-workspace.md` | Phone swipes for pin/archive |
| Auto title | built | `apps/web/src/chat/auto-alias.ts`, `title.ts` | |
| Sort/group/filter list (date, project, personal/work, archived) | built | `apps/web/src/chat/list-view.ts` | Choice kept per device |
| Status marks in list (Needs you, Running, Failed, unread) | built | `chat-row.tsx`, `read-position.ts` | |
| Full-text search across chats, docs, tasks | built | `GET /api/sessions/search`; GIN `to_tsvector` indexes in `schema.ts`; `apps/web/src/search/search-page.tsx` | Keyword search only; no semantic search |
| Per-message provenance (alias, model, routing, tokens, cost) | built | `messages` columns; `apps/web/src/chat/provenance.ts`; Envs tab | |
| Drafts saved per chat on the device | built | `apps/web/src/chat/drafts.ts`; w1-07 | |
| Chat compactor (summaries at 80/85/95% of window) | planned (D13) | `notes/compactor-proposal_2026-11-12.md` | Today: `contextFor()` in `replies.ts` keeps the newest turns that fit in 100,000 characters and quietly drops older ones |
| Status block (what tasks are running) in chat turns | planned (D13) | same proposal | |
| Share / export a chat; branch a chat | absent | — | |

## 2. Projects / workspaces

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Project as a free-text tag on a chat | built | `sessions.project_tag`; Project dialog in `list-dialogs.tsx` | No projects table; tags are free text (omnigraph review proposes project IDs) |
| Group/filter chats by project | built | `list-view.ts` | |
| Personal vs work partition | built | `partition` enum on `sessions`; work chats stay local or on Claude (D11) | Monitor keeps work data in separate sealed tables |
| Project-scoped settings ("Always for <project>", download sources per project) | built | `task_allowances.project_tag`; `download_sources.projects` | Keyed by the same free-text tag |
| Project entity (repos, instructions, files, members) | absent | — | Nothing like Claude Projects or Cursor workspaces |
| Link to workspace projects / batons | absent in Warpcore | — | Synapse knows projects (batons, `sy-hub/src/home.rs`); Warpcore doesn't use them yet |

## 3. Memory

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Workspace context for **tasks** (skills + files picked by Synapse's router) | built (live since 2026-11-08) | `apps/api/src/workspace/context.ts`, `sy-remote.ts` (`POST /v1/context` over Tailscale), `sy-service.ts` (local socket); `tasks.context` jsonb; `apps/web/src/tasks/context-chip.tsx`; `deploy/workspace-context.md`; w6-01 | Budget 12 files / 60,000 chars / 4 s. Text is quoted as data and scrubbed. Off when the Mac is off |
| Workspace context for **chat** | absent | `replies.ts` says chat holds only the person's turns and replies | Chat gets no workspace memory, baton or skills |
| Notes attached to a conversation | built (partly) | `docs.kind = 'note'`; "Add to message" in `apps/web/src/docs/doc-reader.tsx`; w2-08 | A note reaches the model only when added to a message by hand |
| Automatic user memory (facts learned across chats) | absent | — | |
| Custom instructions / system prompt per user or project | absent | `RULES` in `replies.ts` is a fixed data-safety rule | |
| Monitor issue ledger (lasting record of what went wrong) | built | `monitor_issues`, `monitor_links`, `monitor_reviews` in `apps/api/src/monitor/schema.ts` | Memory about failures, not about the user |

## 4. Models / routing

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Task aliases through LiteLLM (e.g. `general`, `coding`, `code-deep`) | built | `deploy/gateway/litellm.yaml`, `aliases.json`, `caps.json`; `apps/api/src/gateway.ts`; `GET /api/aliases` | Generated from the workspace's `model-gateway.json` |
| Model picker (alias picker with provenance) | built | `apps/web/src/chat/model-picker.tsx` | Picks an alias, not a raw model |
| Local first (Ollama on the desktop's RTX 5090), then providers, then Claude | built | `docs/help/providers.md`; `deploy/desktop/*`; `apps/ollama-repair` (fixes printed tool calls) | 3 s connect limit for quick fallback |
| Bring-your-own provider keys (OpenRouter sign-in, DeepInfra, Groq, Cloudflare, Gemini, any OpenAI-compatible endpoint) | built | `apps/api/src/providers.ts`; `/api/providers*` routes in `app.ts`; `apps/provider-admin`; `apps/web/src/settings/models/*` | Keys only in the gateway; owners only. "May train" providers never used by tasks |
| Spend caps (daily $0–50, per alias, per task $0–10) and Spend page | built | `apps/api/src/spend-caps.ts`; `GET /api/spend`, `/api/spend/caps`; `apps/web/src/spend/*`; inf-06 | |
| Gaming handoff (pause/migrate tasks while the desktop plays) | built (live needs Sean's details) | `apps/gamewatch`; `apps/api/src/tasks/gaming.ts`; `tasks.policy/gaming`; inf-09, inf-10 | inf-11/12 (CPU lane, per-game profiles) planned |
| Claude Code / Codex profile switch (gateway vs direct) | built | `apps/profiles` (`warpcore-profile gateway|direct`); inf-08 | For tools on Sean's own machines |
| Per-turn model switching inside a chat | built | alias per message (`messages.alias`) | |

## 5. Tools / MCP / plugins / skills

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Tool calls in chat | absent | `messages.tool_calls/tool_call_id` columns exist; `contextFor()` skips `tool` turns | Schema is ready, no tools are offered to chat models |
| MCP servers in chat | absent | — | |
| Tools inside tasks | built | Claude Code's own tools inside the VM (`apps/api/src/engines/claude-code.ts`) | Permission prompts off: the VM is the boundary |
| Skills | built for tasks only | Synapse picks skills per task (w6-01) | No skill picker or skill UI |
| Plugins / extensions | absent | — | |
| HTML pages / Mermaid in replies | built | `apps/web/src/artifacts/html-blocks.ts`, `canvas/mermaid-block.tsx` | See 7 |

## 6. Agent sessions / tasks

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Start a coding task from the app (repo, branch, alias, budget) | built | `POST /api/sessions/:id/tasks`; `apps/web/src/tasks/new-task.tsx`; `docs/help/tasks.md`; w4-05 | Every task belongs to a chat (the chat-root rule) |
| Plan first, edit plan, then Start | built | `tasks.plan` jsonb; `task-plan.tsx`; `POST /api/tasks/:id/start` | Review is always on |
| Per-task microVM sandbox (QEMU/KVM) | built | `apps/sandbox/src/manager.ts`, `qemu.ts`, `limits.ts`, `guest/`; w4-04 | Deadline, disk size; one repo per VM |
| Engines: Claude Code | built, wired | `apps/api/src/engines/claude-code.ts`; `runner.ts` sets `engine: "claude-code"` | |
| Engines: Codex, OpenHands, nanocoder | built as adapters, not wired | `engines/codex.ts`, `openhands.ts`, `nanocoder.ts`; `EngineId` in `packages/contracts/src/engine.ts` | The runner always uses Claude Code; no engine picker in the UI |
| Tasks place: list across all chats, status chips, filters | built | `GET /api/tasks?sessionId&state`; `apps/web/src/tasks/tasks-section.tsx`, `tasks-place.tsx`; w4-08 | States: planned, queued, running, paused, needs_you, done, stopped, failed |
| Live step trace (run tree) | built | `task_events`; `apps/web/src/tasks/trace.tsx`; `runTree()` with W3C trace IDs in contracts | Shape allows child runs; no subagent UI |
| Questions mid-run (Deny / Allow once / Always for project / Reply) | built | `POST /api/tasks/:id/answer`; `task-question.tsx`; `NEEDS_INPUT:` marker; `task_allowances` | Unanswered questions are denied at timeout |
| Stop | built | `POST /api/tasks/:id/stop`; `task-cancel.tsx` | No user pause; pause only by gaming or monitor |
| Resume after a question (new sandbox, from checkpoint) | built | `tasks.checkpoint`; `Checkpoint` in contracts ("same shape as a SESSION-STATE baton") | Checkpoint is engine-neutral, so a different engine could pick it up |
| "New task from this one" (retry with the same plan) | built | `docs/help/tasks.md` | |
| Naming | built | first line of the task becomes its title | No rename for tasks |
| Parallel tasks | built (no limit in code) | Each task gets its own VM; nothing caps how many run at once | Bound by server RAM and spend caps |
| Handoff between agents / engines | absent (shape ready) | engine-neutral `Checkpoint` | No UI or flow |
| Multi-agent (several agents on one task, coordination) | absent | — | Synapse's hub does this for desktop sessions (see Synapse section) |
| Monitor holds (pause a task on a finding, Go on) | built | `monitor_holds`; `POST /api/monitor/holds/:taskId/release`; `apps/web/src/tasks/monitor-hold.tsx`; mon-3 | |
| Task outcome rule (can't end on text alone) | planned (D13) | compactor proposal §2 | |
| Watching desktop Claude Code / Cursor sessions | absent | — | Synapse's hub registry sees them |

## 7. Artifacts / live docs / previews

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Live docs (canvas) with real-time multi-device editing | built | `apps/api/src/docs/sync.ts` (Hocuspocus over `/api/docs/sync`), `docs.state` (Yjs bytes); `apps/web/src/canvas/canvas-editor.tsx` (BlockNote core); w2-01..w2-06 | |
| Tables, checklists, Mermaid in docs | built | `canvas/mermaid-block.tsx`; w2-03 | |
| Comments on docs | built | `apps/web/src/canvas/comment-thread.tsx`, `comments-dock.tsx` | w2-04 still unticked (Unicron promotion) |
| Docs library across chats | built | `GET /api/docs`, `GET /api/docs/:id`; `apps/web/src/docs/docs-list.tsx`; w2-09 | |
| Agent edits/suggestions in docs; agent replies in comments | planned, paused on Yjs 14 | w2-05, w3-01, w3-02, w3-04, w5-03 | Agents can't write docs today |
| HTML artifacts from replies, run in a locked frame | built (live needs hostname) | `apps/artifacts/server.mjs` (own origin, sandbox, CSP fetches nothing); `apps/web/src/artifacts/artifact-frame.tsx`, `theme-snapshot.ts`; w5-01, w5-02 | Until the hostname is set up, HTML shows as code only |
| Pane beside the chat (doc, note, diff, task, page) with its own address | built | `apps/web/src/chat/beside.ts`, `beside-pane.tsx` | |
| Context panel: Tasks, Artifacts, Envs, Files tabs | built | `apps/web/src/chat/context-panel/*` | |
| Diff view | built | `GET /api/tasks/:id/diff`; `task-review.tsx` | |
| Live preview of a running app (dev server) | absent | — | Sandbox has no published ports |

## 8. Input

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Text composer, keyboard send, stop | built | `apps/web/src/chat/conversation.tsx` | |
| Keyboard shortcuts, command menu, keys list | built | `apps/web/src/shell/keys.ts`, `command-menu.tsx`, `keys-list.tsx` | |
| Quick create (chat, task, doc) | built | `shell/quick-create.tsx`, `shell/create.tsx` | |
| File / image attachments | absent | no upload code in `apps/web/src` | Local model is vision-capable (`qwen3.6:35b`), unused |
| Paste images, voice / dictation | absent | — | |
| @-mentions of files, docs, agents | absent | — | |

## 9. Permissions / sandbox

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Sign-in via Cloudflare Access on every route but `/api/health` | built | `apps/api/src/access.ts`; w0-04 | Owners list (`WARPCORE_OWNERS`) gates providers and updates |
| VM boundary per task; real keys never in the guest | built | `apps/sandbox/*`; per-task keys from `provider-admin` (`engines/task-keys.ts`) | |
| Network egress allowlist ("download sources") | built | `apps/sandbox/src/gate.ts`, `certs.ts`, `egress.ts`, `npm-policy.ts`; `/api/sources`; sealed keys in `download_sources` | Read-only; git push refused; npm always on |
| Supply-chain checks (OSV advisories) | built | `apps/sandbox/src/advisories.ts`, `supply.test.ts` | |
| Ask-first questions with remembered "Always for project" | built | `task_allowances` | |
| Prompt-injection wall (quoted-data envelope) | built | `apps/api/src/prompt/quote.ts`, `injection-fixtures.ts`; w3-03 | |
| Per-tool permission modes (like Claude Code's ask/auto/plan) | absent | Claude Code runs with prompts off inside the VM | |

## 10. Git / diff / PR

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Diff from git, not from the engine | built | `engines/run-task.ts`; `tasks.diff` | |
| Review diff, Approve / Reject / download patch | built | `POST /api/tasks/:id/approve|reject`; `task-review.tsx` | |
| Apply outside the VM: push (personal-solo) or branch + PR (others) | built (live needs GitHub write token) | `apps/api/src/tasks/apply.ts`; `tasks.result_url`; w4-06 | GitHub `https` only |
| Commit history, branches, worktrees view | absent | — | |
| Inline review comments on a diff | absent | — | |

## 11. Project management / task tracking

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Tasks list as a work tracker | built | Tasks place (6) | Agent runs, not a backlog |
| Linear integration | partial | `apps/monitor/src/linear.ts` builds an issue draft; `GET /api/monitor/issues/:id/linear` returns it; `monitor_issues.linear_id` and `ledger.setLinearId()` exist | Nothing files the draft or calls `setLinearId`; no UI; no reading Linear issues into Warpcore |
| Monitor triage: opens Claude Desktop with a filled prompt | built | `apps/monitor/src/triage.ts`; `POST /api/monitor/issues/:id/triage/opened`; w6-03 | |
| Daily digest, weekly report, issue ledger | built | `monitor_digests`, `monitor_weekly`; `/api/monitor/digest`, `/weekly`, `/patterns`; mon-1..4 | |
| Backlog, kanban, milestones | absent | Warpcore's own plan lives in the vault checklist, a claude.ai tracker artifact and Linear project "Warpcore" | |

## 12. Multi-device / sync / remote / notifications

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Web app on Mac, Windows, iPhone, iPad (installable PWA) | built | `apps/web/public/manifest.webmanifest`, `sw.js`; w1-05 | iPad and a real screen reader unchecked |
| Four layouts (phone, tablet, desktop, wide) | built | `apps/web/src/layout/layout.ts`, `shell/phone-chrome.tsx` | |
| Coming back on another device picks up where it was | built | `seq` catch-up on `messages`; w1-06 | |
| Offline reads (recent 20 chats) | built | `apps/web/src/chat/offline-store.ts` (IndexedDB); `e2e/offline.e2e.ts`; w7-02 | Doc half paused on Yjs 14 |
| Remote access | built | Cloudflare Tunnel + Access; Tailscale between machines | |
| Notifications | partial | Home Assistant webhook for monitor findings: `apps/api/src/monitor/alerts.ts`, `apps/monitor/src/notify.ts` | No Web Push, no "task needs you" push |
| In-app notices, toasts, "Needs you" | built | `shell/notices.tsx`, `toasts.tsx`, `needs-you.tsx` | |
| Backups and restore drill | built | `deploy/backup/*`; w7-01 | |
| One-click server updates | built | `apps/api/src/updates/*`; `deploy/release/*`; D12 | Uses Synapse's update helper (X15e) |

## 13. Settings

| Feature | Status | Evidence | Notes |
|---|---|---|---|
| Models (providers) | built | `settings/models/*` | |
| Tasks (download sources) | built | `settings/source-settings.tsx` | |
| Appearance (theme) | built | `settings/appearance.tsx` | |
| About (app and server versions, updates) | built | `settings/about.tsx`, `server-updates.tsx` | |
| Spend caps | built | `/spend`, `spend/caps-layer.tsx` | Its own page |
| Server-wide settings store | built | `app_settings` table | |
| Profile, custom instructions, memory, MCP, keybindings, data export | absent | — | |

---

## Synapse: what Warpcore could build on

Synapse is a Rust engine plus a tray service and a Tauri app (`crates/`, `app/`, `relay/`, `pwa/`). Its baton says Stage L is built and waits on Sean's device checks. Plan 18 (`docs/plan/18-workspace-layers.md`) calls Warpcore "the reference client with the deepest integration". Synapse is advisory: it coordinates live agents but doesn't launch or host them (plan 18 §2).

### Multi-agent sessions and the session registry

| Capability | Where | What it gives Warpcore |
|---|---|---|
| Hub per machine: session registry in SQLite, history in a git ledger | `crates/sy-hub/src/registry.rs`, `store.rs`, `ledger.rs` | One list of live sessions (Claude Code, Codex, Cursor…), states `active → quiet → lost`; lost sessions release their claims |
| Places and collisions from git (worktrees, remote branches; same file, base moved, same decision number) | `sy-hub/src/lib.rs` | "What would collide" across parallel work |
| Leases: exclusive or shared claims with time limits on items, paths, branches | `sy-hub/src/lease.rs`, `steady.rs` | Parallel tasks that don't step on each other |
| Claims on context (skills, rules, batons, plan items) | Stage L L5.5 | Different from every reviewed tool |
| Scoring and pausing: who continues when two want the same thing; enforced vs advised per app; pre-commit guard | `sy-hub/src/score.rs`, `contend.rs` | A plain one-line reason for each verdict |
| Handoffs: write the baton, a notice and a ready prompt for the next agent | `sy-hub/src/handoff.rs`; service `handoff_offer`, `handoff_cancel` | Task-to-task or engine-to-engine handoff |
| Session family tree (started, forked, side chat, took over) | `sy-hub/src/family.rs`; `coord_family` | Lineage view of sessions |
| Coordination API (`coord_sessions`, `coord_claims`, `coord_collision`, `coord_handoffs`, `coord_family`) | `crates/sy-service/src/coordination.rs` | Ready-made read model for a Warpcore "Sessions" place |
| Log watching for apps with no hooks (identity, paths, timings only) | `sy-hub/src/logwatch.rs` | Shows desktop sessions without their cooperation |
| `sy setup <surface>` and `sy prime` (session start context) | `crates/sy/src/main.rs`; `sy-surface` | The same contract in every agent app |
| Resume a project with an agent: local Claude Code or `claude --cloud` | `crates/sy-service/src/resume.rs` | Cloud resume is built but untried (Synapse ask `a-try-cloud-resume`) |

### Memory and context serving

| Capability | Where | Notes |
|---|---|---|
| `POST /v1/context {request}`: router picks skills and returns their files | `crates/sy-service/src/remote.rs`; `docs/remote-context.md` | Already used by Warpcore tasks. Read-only, Tailscale-only, bearer token, max 12 files / 240,000 bytes, `423` when locked; work files and `remote: false` never leave |
| Router and load sets | `crates/sy-route` | Also on the local socket (`route` method), used by `apps/api/src/workspace/sy-service.ts` |
| Directions (tiered summaries L0/L1, where to send an agent) | `crates/sy-direct` | Could give chat a short, scoped context |
| Notices (course corrections shown once at session start) | `sy-hub/src/seen.rs`; `sy-service/src/notices.rs` | |
| MCP tool surface v2: `directions`, `harness`, `harness_gate`, `health`, `proposals`, `propose_change`, `propose_retire`, `read`, `rules`, `search` | `crates/sy-service/src/mcp/catalog.rs` | Every write is a proposal; destructive tools ask first. A natural first MCP server for Warpcore chat |
| Safe writer and proposals (diff, review, undo) | `crates/sy-write` | Agents never write workspace files directly |

### Workspace batons (SESSION-STATE.md)

| Capability | Where | Notes |
|---|---|---|
| Baton writes as proposals (compare-and-swap, diff, exact undo) | `crates/sy-write/src/baton.rs`, `baton_fix.rs` | Used by handoffs |
| Baton checks | `crates/sy-check/src/batons.rs` | |
| Asks (open decisions beside each baton, `asks.md`), copied to GitHub | `sy-hub/src/asks.rs`, `copies.rs` | |
| One working-order checklist (items plus blocking asks) | `sy-hub/src/order.rs` | |
| Project homes (checkouts a baton names) | `sy-hub/src/home.rs` | Could replace Warpcore's free-text project tag |
| Warpcore's task `Checkpoint` is already "the same shape as a SESSION-STATE baton" | `packages/contracts/src/engine.ts` | The bridge is designed in |

### Linear

| Capability | Where | Notes |
|---|---|---|
| `linear-sy` (also `jira-sy`, `github-sy`): MCP gateway entries placed in each agent app | `crates/sy-access/src/surfaces.rs`, `gateway.rs` | The agent runs `sy mcp linear`; the access process holds the token. Per-identity tool policy (`mcp_deny`, `mcp_writes = deny|ask`), audit log, token refresh |
| Which tracker leads a project (Linear when the Open Agent Engine has a lane, else the repo's tracker, else the checklist) | `crates/sy-service/src/sessions.rs` | |
| Status in this session | `linear-sy` failed to connect: it needs re-registering in sy-access from a plain terminal | Reported by this session's MCP status, not checked further |

### Coordination across devices

| Capability | Where | Notes |
|---|---|---|
| Signed per-device event stream | `sy-hub/src/stream.rs` | One writer per record, nothing merges |
| Transport (LAN/Tailscale direct; iroh seam) and relay (sealed store-and-forward, **Web Push**, git bundles) | `sy-hub/src/links.rs`; `relay/src` | The relay could carry Warpcore's missing push notifications |
| Pairing, device roster with scopes (desktop `full`, phone `phone`), recovery kit | `sy-hub/src/pair*`, `roster.rs`, `kit.rs` | |
| Phone surface: viewer and approver, sealed frames, no file content | `sy-hub/src/phone.rs`; `pwa/` | Overlaps Warpcore's phone role; worth settling which app owns phone approvals |
| Update helper for server apps (Warpcore first), signed `warpcore-server` channel | Stage L L5.12; Warpcore commit `9874930` | Already in use |
| Home-server hub on Unraid beside Warpcore | plan 18 §6.2, L5.11 | Would let Warpcore read the hub over the network |

---

## Warpcore's data model today

Postgres via Drizzle. Schemas: `apps/api/src/db/schema.ts` and `apps/api/src/monitor/schema.ts`. Migrations: `apps/api/drizzle/0000`–`0016`. Every user table filters on `owner_sub`.

**Enums:** `partition` (personal, work), `message_role` (system, user, assistant, tool), `message_status` (complete, interrupted, cancelled), `doc_kind` (canvas, note), `task_state` (planned, queued, running, paused, needs_you, done, stopped, failed).

| Table | What it is | Key columns | Relations |
|---|---|---|---|
| `sessions` | A conversation (the API calls chats "sessions") | id, owner_sub, title, project_tag (free text), partition, last_seq, created_at, updated_at, pinned_at, archived_at | Root of everything (the chat-root rule) |
| `messages` | One turn | id, session_id, seq (unique per session), role, content, status, tool_calls jsonb, tool_call_id, alias, model, routing, input/output_tokens, cost_usd; GIN search index | → sessions (cascade) |
| `docs` | Canvas or note | id, session_id (required), kind, title, state (Yjs bytea), text (for search) | → sessions (cascade) |
| `tasks` | A coding task | id, owner_sub, session_id, title, instructions, plan jsonb, alias, spend_cap_usd, policy, urgent, gaming jsonb, spent_usd, repo_remote, repo_base_ref, state, open_step, steps_done, waiting jsonb (question, proposal or monitor hold), checkpoint jsonb, diff, outcome, resolution, result_url, context jsonb (Synapse context), last_seq, timing columns | → sessions (cascade). No `engine` column |
| `task_events` | Everything the engine said, in order | task_id, seq, event jsonb | → tasks (cascade) |
| `task_allowances` | "Always for this project" answers | owner_sub, project_tag, question | — |
| `download_sources` | Egress allowlist entries | owner_sub, name, scheme, host, port, path_prefix, projects jsonb, key_header, key_sealed | — |
| `app_settings` | Server-wide key/value | key, value jsonb | — |
| `monitor_digests` | Daily digest | owner_sub, day, body, items, urgent, sent_at | personal only |
| `monitor_issues` / `monitor_work_issues` | Issue ledger (`MON-n`) | signature, code, severity, category, title, excerpt, count, sessions, first/last_seen, status, notes, receipt, linear_id, triage_opened_at | personal / work (work text sealed) |
| `monitor_links` / `monitor_work_links` | Turn references behind an issue | issue_id, session_id, task_id, ref | → issues, sessions |
| `monitor_reviews` / `monitor_work_reviews` | Per-session review | session_id, through, worst, issue_ids, body | → sessions |
| `monitor_holds` | Task pauses by the monitor | task_id, issue_id, code, state, action | both partitions |
| `monitor_weekly` | Weekly report | partition, week, body, velocity_dropping, open_fixes | — |

**Not in the database:** projects (only `project_tag` text), users or profiles (Access identity only), memory, attachments or files, agents or engines as rows, MCP or tool config, a reply in progress (API memory only), chat summaries (D13 proposes a new summary row). Provider keys and spend live in LiteLLM's own Postgres, not Warpcore's.

**Shared contracts** (zod, used by web and API): `packages/contracts/src/index.ts`, `engine.ts` (EngineId, TaskSpec, EngineEvent, Checkpoint, run tree), `tasks.ts`, `monitor.ts`, `sources.ts`, `spend.ts`, `updates.ts`.

**Points that matter for a redesign:**

- A conversation is the root of everything: docs and tasks can't exist without one (the chat-root rule). A redesign around projects or agent sessions has to revisit the chat-root rule.
- `tasks` has no `engine` column, and the runner hard-codes Claude Code. Adding engine choice means a column plus wiring the three adapters that already exist.
- `messages.tool_calls` is ready for tool use in chat but unused.
- The task `Checkpoint` already matches the baton shape, so a handoff to Synapse fits without changing the data.
