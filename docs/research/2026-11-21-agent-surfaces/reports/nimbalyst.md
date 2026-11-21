# Nimbalyst: feature inventory for Warpcore

- **Versions checked:**
  - **Source:** desktop app 0.84.3 (CHANGELOG entry dated 2026-11-20). I read `main` at commit `813acfb4ce14` (2026-11-20) of github.com/Nimbalyst/nimbalyst. The root `package.json` says 0.33.1, and `packages/electron/package.json` says 0.84.3.
  - **Binary:** the latest *published* GitHub release is **v0.83.0** (2026-11-10). I downloaded `Nimbalyst-macOS-arm64.dmg` (555,337,061 bytes). Its SHA-256 `7928a2e6…d8be65` matches the digest GitHub publishes for that asset. I unpacked it with `7zz` and never ran or installed it. `Info.plist`: `com.nimbalyst.electron`, version 0.83.0.
- **Licence:** MIT ("Copyright (c) 2024-2026 Nimbalyst Inc.", `LICENSE`, `LICENSING.md`). The team sync server (`wss://sync.nimbalyst.com`, a Cloudflare Worker) is a separate project that is *not* in this repo. The app is free for individuals, and team features run on Nimbalyst's hosted service.
- **What it is:** an Electron desktop app (macOS, Windows, Linux) for running coding agents. It has native iOS (SwiftUI) and Android (Kotlin) companion apps and a team web console. Local data is SQLite (`packages/electron/src/main/database/sqlite/schemas/*.sql`, 55 migrations). Crystal, its predecessor, is deprecated (nimbalyst.com/crystal).
- **Paths:** paths are relative to the repo root. `E/` = `packages/electron/src/main/`, `S/` = `E/database/sqlite/schemas/`.
- **Evidence notes:**
  - The project keeps its own curated feature list in `docs/FEATURE_INVENTORY.md`, which I cite as **INV**. Wherever I could, I confirmed it against code or schema.
  - **REA:** the full `analyze-javascript-application` run on `app.asar` failed twice. Its worker ran out of memory on `out/main/index.js`, even with `--max-heap-mb 6144` and `--source-path out/main/index.js`. Error output is in `scratchpad/rea/nimbalyst/overview.md`, `main.md` and `*.err`. As a substitute "from binary" check, I counted plain strings in the shipped `app.asar` (`scratchpad/rea/nimbalyst/asar-string-counts.txt`). Those strings confirm that the session-tree, board, wakeup, loop and tracker code ships in v0.83.0.

---

## 1 Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Session transcript | Each AI session stores raw provider messages (`ai_agent_messages`) plus a normalised event stream for display and search (user/assistant/tool_call/interactive_prompt/subagent/turn_ended). | `S/0001_initial.sql` (`ai_agent_messages`, `ai_transcript_events`), `docs/TRANSCRIPT_ARCHITECTURE.md` | from source |
| Full-text session search | Cmd+L searches titles. Shift+Tab inside it searches message text (SQLite FTS). | `S/0004_fts_on_searchable_text.sql`, INV "Navigation" | from source |
| Branch / fork | `branched_from_session_id`, `branch_point_message_id`, `branched_at`. | `S/0001_initial.sql` | from source |
| Drafts, pin, archive, read state | `draft_input`, `is_pinned`, `is_archived`, `last_read_message_id`/`last_read_timestamp`. | `S/0001_initial.sql` | from source |
| Queued prompts | Prompts typed while the agent works, or sent by other sessions, are queued and delivered together, each labelled with its author. | `queued_prompts` table, INV "Agent Mode" | from source |
| Share and export | End-to-end encrypted share links (1/7/30 days), HTML export. | INV "Shared Links" | from docs |
| Import external CLI sessions | Optionally follows Claude Code and Codex CLI sessions started *outside* Nimbalyst into the list (off by default). | `S/0044_external_session_cursors.sql`, binary string "Follow external agent sessions" | from source + binary |

## 2 Projects / workspaces / folders (deep)

**What a "project" is.** A project is a **workspace**: a local folder, usually a git repo, opened in a window. Its state lives in that folder: `.nimbalyst/` for tracker schemas and `run.json`, `nimbalyst-local/` for ai-actions, crew and plans, and `CLAUDE.md`/`AGENTS.md`. Sessions, worktrees and tracker items carry `workspace_id`. Team features add `orgs`, `projects` and `project_access`, linking a local workspace to a shared project by `git_origin_hash`.

| Entity | Key columns | Notes |
|---|---|---|
| (workspace) | path, used as `workspace_id` | There is no local "workspace" table in the SQLite schema. The workspace is the folder path. |
| `projects` | `id, org_id, slug, git_origin_hash` | A team or personal project in the cloud (`S/0013_orgs_and_projects.sql`). |
| `orgs` / `org_members` / `project_access` | `flavor personal\|team`, `role owner\|admin\|member\|guest`, `project_role admin\|editor\|viewer` | Team access. |
| `worktrees` | `id, workspace_id, name, path, branch, base_branch, display_name, is_pinned, is_archived` (+ source folder, PR link) | `S/0001`, `S/0009`, `S/0040`. |

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Multi-project rail | Several projects per window, 8 by default with an unlimited option. Reorder them, or drag one to another window. | INV "Window & Application" | from docs |
| Multi-folder projects | Attach extra folders or repos. Each repo gets its own git status and commits. | INV "File Management" | from docs |
| Per-project settings | AI provider overrides, agent permissions, tracker config, GitHub, extensions, default base branch for worktrees, and appearance. | INV "Settings", "Git Worktrees" | from docs |
| Project knowledge for agents | `CLAUDE.md`/`AGENTS.md` plus the Nimbalyst Memory index over the project's markdown (see 3). | `packages/extensions/nimbalyst-memory/README.md` | from source |
| Wiki | A local or team page tree with typed pages, decisions and open questions. It can be published as a static site. | INV "Collaboration", `packages/local-wiki` | from source |
| Project Graph | A graph and timeline of plans, trackers, sessions, commits and files. | INV "Built-in Extensions", `packages/extensions/project-graph` | from source |

## 3 Memory

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Nimbalyst Memory ("project brain") | A local, rebuildable index of the project's markdown (design docs, plans, `CLAUDE.md`, trackers, voice memory). It offers hybrid keyword and embedding search plus lasting "facts", served over MCP to the coding and voice agents. Facts are injected when a session starts. | `packages/extensions/nimbalyst-memory/README.md` (Phases 1-3 done; auto-distillation not started) | from source |
| Memory search UI | Cmd+Shift+O searches Docs, Trackers and optionally Sessions. | INV "Navigation" | from docs |
| Session recall tools | Agents call `list_recent_sessions`, `get_session_summary` and `get_workstream_overview` to look back at earlier work, for example "implement the plan from our session about X". | `E/mcp/sessionContextServer.ts` (~l.698-760) | from source |
| Crew personas (alpha) | Long-lived agent personas, each with notes, a journal, shift schedules and token budgets, stored as markdown in `nimbalyst-local/crew/`. | INV "Built-in Extensions", `packages/extensions/crew` | from source |
| Planned memory v2 | Scoped personal and team memory, review queue, nightly distillation. | memory README (refers to a plan file) | announced only |

## 4 Models (including local)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Coding-agent lanes | Claude Code (Agent SDK), Claude Code CLI in a terminal, Codex (SDK/app-server and ACP), GitHub Copilot CLI, Grok Build, Cursor Agent, Gemini (Antigravity) and OpenCode. Extensions can add more. | INV "AI Providers", `docs/AI_PROVIDER_TYPES.md` | from docs |
| Chat providers | Anthropic API, OpenAI API, LM Studio (local, auto-discovered). | INV "AI Providers" | from docs |
| Bring your own login | Uses your Claude or Codex subscription CLI login, or your API keys. Nothing is read from environment variables. | INV, nimbalyst.com/crystal | from docs |
| Custom gateway models | Models listed under `modelPicker` in your Claude settings are sent to your gateway by name. | INV "AI Providers" | from docs |
| Model and effort pickers | Per session or workstream. Context-window and pace display. | INV "Agent Mode" | from docs |

## 5 Tools / MCP / plugins

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Internal MCP servers | Session context, session naming, meta-agent, settings control (allow-listed), Super Loop progress, git commit proposal, display, voice bridge. | `E/mcp/*.ts` (`sessionContextServer`, `metaAgentServer`, `sessionNamingServer`, `settingsServer`, `superLoopProgressServer`) | from source |
| User MCP servers | Configured with OAuth. Presets include **Linear's hosted MCP** (`https://mcp.linear.app/mcp`). | `E/../renderer/components/GlobalSettings/panels/MCPServersPanel.tsx` l.313-317 | from source |
| Extensions SDK | Manifest-based. Extensions can add editors, MCP tools, slash commands, tracker importers, AI sessions, terminals and settings panels. There is a marketplace (alpha). | `packages/extension-sdk`, `docs/EXTENSION_ARCHITECTURE.md` | from source |
| Tools and token cost panel | Estimated context cost for each tool group, with eager or on-demand loading. | INV "Settings" | from docs |

## 6 Agent sessions (deep)

**Data model** (`S/0001_initial.sql` + `docs/SESSION_HIERARCHY.md`):

| Entity / column | Meaning |
|---|---|
| `ai_sessions.id, workspace_id, provider, model, title, has_been_named` | One agent conversation. `has_been_named` stops later automatic renames. |
| `session_type` `session\|workstream\|blitz` | A `workstream` is a user-made folder-like group of peer sessions, with no agent and no transcript. A `blitz` holds the same prompt running in parallel across worktrees. |
| `parent_session_id` | Tree placement, up to 256 levels deep. |
| `created_by_session_id` | The **manager**: the session that receives completion reports. This is separate from the parent, so moving a session never creates a reporting edge. |
| `agent_role` (default `standard`) | Role of a meta or coordinating agent. |
| `status` `idle\|running\|waiting_for_input\|error`, `last_activity` | Live state for the list, tray, menu bar and phone. |
| `mode` `planning\|agent` | Plan mode. |
| `worktree_id` → `worktrees` | Many sessions per worktree. One worktree per session. |
| `provider_session_id`, `provider_config` | The provider's native session id, used for resume. |
| `metadata` JSON | Board `phase` and `tags`, `workflowPreset`, hierarchy sync intent, and more. |
| `session_files (session_id, file_path, link_type edited\|referenced\|read)` + `ai_tool_call_file_edits` | Which files each session touched, linked to the exact tool call. |
| `session_commits (commit_sha, session_id, attribution)` | Which commits came from which session (`S/0031`). |
| `queued_prompts` | Durable inbox per session (`pending\|executing\|completed\|failed`). |
| `ai_session_wakeups (prompt, reason, fire_at, status …)` | Self-scheduled re-invocations. |
| `super_loops` / `super_iterations` | Autonomous loops: one worktree, up to `max_iterations`, one session per iteration. |

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Parallel sessions with worktrees | Cmd+Alt+W makes an isolated git worktree for a session. Several sessions can share one worktree. | `docs/WORKTREES.md`, `worktrees` table | from source |
| Session tree and workstreams | Nested sessions with collapsible orchestrators and rollups of activity, unread and uncommitted files. Sessions can be dragged to a new parent, with undo. | `docs/SESSION_HIERARCHY.md`, `E/services/sessionHierarchy.ts`, binary `created_by_session_id` ×75 | from source + binary |
| Agent-to-agent spawning | `spawn_session` / `create_session` with `isolated`, `besideCaller` (flat handoff chain) and `reporting` set to none, final or mid-run. The spawn tool's own text names the three uses: unrelated work, **handoff to a successor when context is too long**, and coordinated workers. A manager may run four sessions at once. | `E/mcp/metaAgentServer.ts` ~l.252, SESSION_HIERARCHY "Placement and management" | from source + binary (`spawn_session` ×13) |
| Messaging between sessions | `send_prompt` queues an instruction (it wakes an idle session) or a report (it doesn't). `consume_session_inbox`, `get_session_status`/`get_session_result`, `list_spawned_sessions`, `respond_to_prompt`. | `E/mcp/metaAgentServer.ts` | from source |
| Workflow presets | `default`, `implement-review-test` (one worktree), `research` (fans out to child sessions). | `E/mcp/sessionNamingServer.ts` l.124 | from source |
| Naming | AI auto-names a session after its first turn through the `update_session_meta` naming tool. The tool refuses to rename an already-named session unless the user asks. | `E/mcp/sessionNamingServer.ts` l.97, `has_been_named` column | from source |
| Status and "needs you" surfaces | Agent badge listing sessions awaiting input, running or unread. macOS menu-bar fleet strip, dock badge, tray, OS and sound notifications. | INV "Agent Mode", "Window & Application", binary `waiting_for_input` ×36 | from source + binary |
| Resume | Sessions continue on their own after an app restart. They resume through `provider_session_id`. Opt-in auto-resume after a Claude usage limit resets. | INV "AI Sessions", "Agent Mode" | from docs |
| Scheduled wakeups | The agent calls `schedule_wakeup` to re-invoke itself later. It survives restarts but fires only while the app runs. One wakeup per session, with a banner offering Fire now or Cancel. | `E/mcp/sessionContextServer.ts` ~l.799, `ai_session_wakeups` | from source + binary |
| Automations | Markdown files with YAML frontmatter that run on a schedule (interval, daily or weekly). Output goes to a new file, is appended, or replaces the file. | `packages/extensions/automations/src/scheduler`, INV "Automations" | from source |
| Super Loops and Blitz | An autonomous loop with learnings carried forward in `progress.json`, or the same prompt run across N worktrees and models. | `super_loops`, binary `super_loops` ×21, INV | from source + binary |
| Headless and remote runners | A Node runner, or a Cloudflare sandbox on your own account, runs sessions without the desktop app. | INV "CLI and Remote Execution", `packages/node`, `packages/cloudflare-sandbox` | from docs |

## 7 Artifacts / previews / notes

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Built-in editors | Markdown (Lexical), code (Monaco), CSV spreadsheet, Excalidraw, data model (`.prisma`), mockups, canvas, animations, PDF, SQLite and an embedded Chromium browser that agents can control. | INV "Editors" | from docs |
| AI diff review in the editor | Approve or reject each file's AI edits, or all of them. Red and green diff per tool call. | INV "Cross-Editor Features", `docs/FILE_WATCHER_DIFF_SYSTEM.md` | from docs |
| Planning docs | `plans/*.md` with YAML `planStatus` (status, type, priority, owner…) that can launch sessions. | `docs/PLANNING_SYSTEM.md` | from source |
| Action buttons in documents | A "Start session" button runs a stored prompt with the page as context. | INV "Cross-Editor Features" | from docs |

## 8 Input

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Composer | @ file mentions, slash commands, image attachments, action-prompt presets (`nimbalyst-local/ai-actions.md`), and a global "new session" popup (Cmd+Shift+N). | INV "Agent Mode", "AI Sessions" | from docs |
| Suggested next prompt | After a turn, a suggested prompt appears in the input. Tab fills it in. | INV "Agent Mode" | from docs |
| Voice mode and dictation | GPT Realtime or Live voice that can answer prompts and approvals by voice. Dictation is local macOS speech by default. | INV "Voice Mode", "Dictation" | from docs |

## 9 Permissions / sandbox / approvals

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Four autonomy levels per project | Agent-verified (recommended: the provider's own auto-reviewer), Allow everything, Allow edits only, Ask every time. | `docs/AGENT_PERMISSIONS.md` (`permissionMode`, `allowAllUsesClassifier`) | from source + binary (`allowAllUsesClassifier` ×58) |
| Pattern approvals | Approve "just this time", "for this session" or "always in this project". Always-rules are saved to `.claude/settings.local.json`. The bash parser allows `npm test` but blocks `rm -rf`, and there are URL patterns. | `docs/AGENT_PERMISSIONS.md` | from docs |
| Codex mapping | Maps each level to Codex sandbox and approval settings (`approvals_reviewer=auto_review`, etc.). | `docs/AGENT_PERMISSIONS.md` table | from source + binary |
| Workspace-scoped by default | Agents cannot read or write outside the project unless granted. | `docs/AGENT_PERMISSIONS.md` principle 4 | from docs |
| Durable interactive prompts | AskUserQuestion, plan approval, git commit proposal and tool permission prompts survive restarts and can be answered from the phone or by voice. | INV "Agent Mode", "Mobile (iOS)" | from docs |
| AI can't approve reviews | In trackers, an agent may move work *into* review but only a person can approve it. | INV "Tracker System" (Review lane) | from docs |

## 10 Git / diff / PR

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Worktree lifecycle | Create, merge into base, rebase, squash, conflict pre-check, "Resolve with Agent", archive with background cleanup, pin and rename. | INV "Git Worktrees", `docs/WORKTREES.md` | from docs |
| Commit proposals | The agent proposes a commit. You pick individual hunks, or folders. It can target another worktree. Auto-commit is optional. | INV "Git Integration" | from docs |
| Session ↔ commit links | The commit history shows which AI session produced each commit. | `S/0031_session_commits.sql` | from source |
| PR review mode | Cmd+U: PR list, diffs, checks, approve and merge using `gh` auth. Open a PR in a worktree with an agent. PRs are linked to tracker items and review sessions. | `S/0009_worktree_pr_linkage.sql` (`pull_requests`), INV "Pull Request Review Mode" | from source |

## 11 Project management / task tracking (deep)

**Two separate boards:**
1. **The Session board** puts sessions in phase columns: `backlog, planning, implementing, validating, complete`. The agent sets the phase itself through `update_session_meta` or `update_session_board`, and is told not to mark its own work complete until the user commits.
2. **The Tracker** holds typed work items in list, table, grid, kanban, tag-board, timeline and triage-inbox views.

**Tracker data model** (`S/0001_initial.sql` + later migrations, `packages/tracker-builtins/src/builtinCatalog.json`):

| Entity / column | Meaning |
|---|---|
| `tracker_items.id, issue_number, issue_key` | Local key, for example `NIM.75`. |
| `type`, `type_tags[]` | Built-in types: plan, decision, bug, task, idea, milestone, release, source, capture, citation, github-issue and github-pr. You can add custom types through YAML in `.nimbalyst/trackers`. |
| `data` JSON → generated `title`, `status`, `kanban_sort_order` | Fields per type. bug/task: `title, status, priority, owner, description, dependsOn, blocks, collection, goal, tags`. |
| Status lists | task/bug: `to-do, in-progress, in-review, changes-requested, approved, done, wont-do, duplicate`. plan: `draft … completed, rejected, blocked`. github-issue: `needs-triage, investigating, …, adopted`. |
| `document_path, line_number, source, source_ref` | Items can live **inline in markdown** (`#task …`) or be imported (GitHub). |
| `sync_status, sync_id, body_version` + `tracker_body_cache`, `tracker_transactions` | Encrypted team sync, with an outbox of pending changes. |
| `tracker_relationship_index`, `tracker_personal_state` (favorite, last opened, snooze), `tracker_shared_saved_views`, `tracker_item_revisions` | Relations, per-person state, shared saved views, history. |
| `github_issues`, `github_issue_comments`, `github_issue_events`, `github_issue_poll_state` | A polled GitHub issue mirror (`S/0035`). |

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Session kanban | Sessions move between phase columns, and the columns can be configured. `/session-cleanup` proposes phase fixes and archive candidates for you to approve. | `E/mcp/sessionNamingServer.ts` l.118, binary `update_session_board` ×4, `session-cleanup` ×3 | from source + binary |
| Tracker views | List, table, editable grid, kanban, tag board, timeline, triage inbox and a Ready view of unblocked work. Saved and shared views. | INV "Tracker System", `docs/TRACKER_FILTERS.md` | from docs |
| Item ↔ session links | From an item you can open its linked sessions, or start a new session or worktree. Live `#NIM-123` chips show the current status in docs and transcripts. | INV "Tracker System" | from docs |
| Collections and releases | Milestones and releases group items. `nim release notes` writes a changelog. | builtin `milestone`, `release` types | from source |
| Review lane | in-review → changes-requested / approved. Only a human can approve. | builtin status lists | from source |
| GitHub issues | Browse and triage, then adopt an issue into a native item with a back-link. Re-snapshot from the source. | `S/0035_github_issues.sql`, `packages/extensions/github-issues-importer` | from source |
| Linear | **No sync built in.** Linear is offered only as an MCP preset. `trackerOrigin.ts` mentions legacy `linear:NIM-123` imports. Jira: none found. | `MCPServersPanel.tsx` l.313, `packages/runtime/src/core/trackerOrigin.ts` l.29, binary: `api.linear.app` 0, `atlassian.net` 0 | from source + binary |
| CLI | `nim` reads and writes trackers, sessions and docs with JSON or CSV output. | `packages/cli` | from source |
| Radar | A since-you-left digest of teammate activity and stalled work. Agents can read it through `work_radar`. | INV "Tracker System" | from docs |

## 12 Multi-device / mobile / sync / notifications

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| iOS app (native SwiftUI) | Session list and transcripts. Create, cancel or archive sessions. Answer prompts and approvals. Queued prompts, model picker, voice mode and image attachments. Pairs with the desktop by QR code. | `packages/ios`, INV "Mobile (iOS)" | from source |
| Push notifications | Push when an agent finishes. A **Live Activity / Dynamic Island** card ranks the sessions waiting on you by wait time. It is started by the server. | INV "Mobile (iOS)", binary "Live Activity" ×3 | from source + binary |
| Android app | Native Kotlin. Mostly the same as iOS, without voice. | `packages/android`, INV "Mobile (Android)" | from source |
| Personal sync | End-to-end encrypted (zero-knowledge) desktop ↔ phone sync through `sync.nimbalyst.com`. The desktop remains the place where agents run. | INV "Collaboration" (encryption posture), binary `sync.nimbalyst.com` ×11 | from source + binary |
| Team sync | Encrypted at rest with a key per team, but *not* zero-knowledge. This is what makes the web console and CLI access possible. | INV "Collaboration" | from docs |
| Web console | Team docs, wiki and trackers in a browser. It cannot drive sessions. | INV "Web Console" | from docs |

## 13 Settings

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Three scopes | Application, Account and Project, with typed deep links. | INV "Collaboration", "Settings" | from docs |
| Agent-editable settings | The agent can change settings through an allow-listed MCP surface. It never sees keys, and there is a kill switch. | `E/mcp/settingsServer.ts` | from source |
| Release channels | Stable, beta or alpha. Updates wait for running sessions before restarting. | INV "Settings", "Window & Application" | from docs |
| Database controls | Backup retention, pruning old tool output, recovery copies. | INV "Settings" | from docs |

---

### What Warpcore could borrow
- **Parent vs manager.** Separate `parent_session_id` (where a session sits) from `created_by_session_id` (who gets its reports). Moving a session is organisational only.
- **Workstream container rows.** A `session_type` of `workstream` makes a folder-like group with no agent.
- **`besideCaller` handoff** for "context too long, continue in a fresh session".
- **A small session state enum**: `status` idle/running/waiting_for_input/error.
- **Agent-set board `phase`.** The rule: the agent never marks its own work complete. A commit counts as the user's approval.
- **`has_been_named`** to stop erratic renames.
- **`session_files` and `session_commits` provenance.**
- **`queued_prompts` and `ai_session_wakeups`** as durable tables.
- **Typed tracker items** stored as a `data` JSON column with generated `title`/`status` columns, and items allowed to live inline in markdown.
- **A Live Activity style "waiting on you" ranking** for the phone.

Gaps: no Linear or Jira sync (only through an MCP preset), agents run only on the desktop or a headless runner, and team data is not zero-knowledge.
