# Open-source agent chat surfaces and agent-session managers: feature survey

Survey date: 2026-11-21. Sources are public repos, docs, changelogs and news. Each notable claim has a link.
Legend: "—" means not present or not found. "(unverified)" means one secondary source only.

## Status at a glance (read this first)

Several tools in this space have just died or changed hands. That matters for anything Warpcore copies or depends on.

| Tool | Status, late 2026 | Source |
|---|---|---|
| Vibe Kanban | Company stopped (Apr 10 2026). Hosted cloud, remote issues and orgs removed. Local app now community-maintained. README says "sunsetting". | https://vibekanban.com/blog/shutdown · https://github.com/BloopAI/vibe-kanban |
| Conductor | Acquired by Meta (Nov 4 2026). Sign-ups closed. Cloud shut Nov 20. Local app gets fixes until early 2027. | https://siliconangle.com/2026/11/04/meta-acquires-ai-coding-startup-conductor-whose-app-runs-several-coding-agents-at-once/ |
| Crystal | Deprecated Feb 2026. Replaced by Nimbalyst (same maker, Stravu). | https://github.com/stravu/crystal |
| Roo Code | Extension shut down May 15 2026. Repo archived. Team pivoted to a cloud agent (Roomote). | https://roocode.com/blog/sunsetting-roo-code-extension-cloud-and-router |
| Continue | Shifted from IDE extension to "Mission Control" cloud agents plus the `cn` CLI (Mission Control in beta). | https://docs.continue.dev/agents/overview |
| Sculptor (Imbue) | Now open source (MIT). | https://github.com/imbue-ai/sculptor |
| Goose | Moved from Block to the Agentic AI Foundation (Linux Foundation). Repo now `aaif-goose/goose`. | https://github.com/aaif-goose/goose/releases · https://goose-docs.ai/ |

## Compact matrix

Columns: 1 Conversations · 2 Projects/workspaces · 3 Memory · 4 Models · 5 Tools/MCP · 6 Agent sessions · 7 Artifacts/previews · 8 Input · 9 Permissions/sandbox · 10 Git/diff/PR · 11 Project mgmt · 12 Multi-device/remote · 13 Settings.

### Group A: chat surfaces

| Tool | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Open WebUI | Chats, pins, tags, side chats (`/side`), share with "allow replies" | Folders = projects: prompt, knowledge, default agent/terminal/dir; board view by status | Auto memory + background review; recall as hidden tool result | Ollama, OpenAI-compatible, many | Native MCP (OAuth), tools, functions, pipelines | 13 CLI agents (Claude Code, Codex, Gemini) as "models" via Open Terminal; automations | Artifacts tab (HTML/SVG), code interpreter | Voice, files, web search | Ask/Auto with plain-language policy; approve from phone; per-model tool toggles | Git panel: changes, history, issues, PRs, "Work on this" | GitHub issues to agent; folder boards with custom statuses | Web app, PWA, desktop notifications ("Tether") | Admin + user, RBAC |
| LibreChat | Chats, fork, search (Meilisearch), resumable streams | Chat Projects: shared instructions + files (v0.8.7–0.8.9) | Memory agent, per-agent memory partitions | Most providers, Ollama | MCP (dynamic servers, MCP Apps), Tool Search | Agents builder, SDK agents on local/remote runtimes (exp.), steer mid-run | Artifacts (React/HTML/Mermaid), code interpreter | Files, voice | Tool approvals | — | — | Web; Agent Channels in Slack (beta) | Admin panel (2026 roadmap) |
| LobeHub (LobeChat) | Topics per agent, branching | Agent Groups/Teams; Pages (shared docs) | "White-box" editable structured memory | Many, Ollama | MCP marketplace (10k+ claimed) | Multi-agent group chat with Orchestrator; Schedule runs | Artifacts, Pages | Voice, files, vision | Plugin-level | — | — | Web, desktop, PWA, IM integrations, cloud sync | Rich |
| Jan | Threads | Projects (files, assigned assistants) since v0.7.7 | — | Local-first (llama.cpp, router mode) + cloud APIs | MCP with inline approval (v0.8.0) | — | — | Files, images | MCP approval prompts | — | — | Desktop; local API server | Model/back-end settings |
| AnythingLLM | Threads inside workspaces | Workspaces = isolated docs + settings | "Memories & personalization" | Local (Ollama, LM Studio, built-in) + cloud | MCP, Agent Flows (no-code), skills | `@agent` in chat; scheduled jobs | — | Files, voice | Multi-user roles (Docker) | — | — | Desktop, Docker, mobile app, embed widget | Per-workspace |
| Zed agent panel | Threads, auto titles, regenerate title, "New From Summary" | Threads Sidebar groups by project | Rules files | Many + Ollama | MCP, agent profiles | Native agent + ACP external agents + terminal threads; worktree isolation; idle/finished alerts | — | Editor context, mentions | Profiles limit tools | Per-hunk accept/reject review | — | Desktop editor; collab | Profiles, settings.json |
| Cline (+ Roo) | Tasks with history (prompt, time, tokens); resume | Per-workspace | Memory Bank (rules-driven files); auto-compact | Any, incl. local | MCP marketplace | Subagents, Agent Teams (CLI), **Cline Kanban** (research preview) | Browser tool | Files, images | Plan/Act, per-action approval, auto-approve | Checkpoints; Kanban commit/PR | Kanban cards | VS Code, JetBrains, CLI 2.0 | Rules, workflows |
| Continue | IDE chat (legacy); cloud agent runs | — | Rules | Any, incl. local | MCP, "hub" blocks | Cloud agents in Mission Control; `cn` CLI headless | — | — | Team permissions | AI Checks on every PR | Triggers/integrations (beta) | Cloud | Config YAML |
| OpenHands | Conversations, archive, context meter | Multi-repo conversations (Enterprise 0.103) | Skills (formerly microagents) | Any via LiteLLM, incl. local | MCP, skills slash menu | Agent Canvas: parent/child conversations, automations (schedule/trigger) | Markdown previews, Files panel | Files | Docker sandbox; cloud sandboxes | Commits drawer, PR from conversation | @openhands / label in Linear, Jira, GitHub, Slack (cloud, source-available) | Web, cloud, CLI | — |
| opencode | Sessions, auto titles, `/share`, `/compact`, undo/redo | Per directory | AGENTS.md | 75+ providers, local | MCP, plugins, custom commands, LSP | Build/Plan primaries; General/Explore subagents in child sessions; `opencode serve` API | — | Files, images | Ordered allow/ask/deny rules per agent | GitHub Action (`/opencode` in issues/PRs) | — | TUI, desktop, web via `opencode pair` | JSON config |
| Goose | Sessions, AI-named, rename, fork, duplicate, search (10 results) | Working directory only | Memory + Chat Recall extensions | Many, incl. local | MCP "extensions" | Subagents, recipes + sub-recipes, scheduler | MCP-UI | Voice (desktop) | Autonomous / approve / smart-approve modes | — | — | Desktop + CLI share one SQLite store | Config YAML |

### Group B: agent-session / orchestration managers

| Tool | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Vibe Kanban | Per-workspace agent chat | Projects (repos); workspace = branch + terminal + dev server | — | Wraps 10 CLIs (Claude Code, Codex, Gemini, Copilot, Amp, Cursor, OpenCode, Droid, CCR, Qwen) | MCP server exposing board to agents | Parallel worktrees, setup scripts, orphan cleanup | Built-in browser + devtools, inspect mode | Text | Agent's own | Inline diff comments back to agent; AI PR descriptions; merge | Kanban issues (remote/team features removed) | Tunnels, remote SSH "open in VS Code" | Env vars |
| Claude Squad | Raw agent TUI | — | — | Claude Code, Codex, Gemini, Aider, others via `-p` | — | tmux per session + worktree; list, new, kill, pause/checkout | Preview / diff tabs | Keys | `--autoyes` (experimental) | Commit + push (`s`); no PR | — | Terminal only | Profiles |
| Nimbalyst (ex-Crystal) | Agent chats | Workspace with project graph; "Workstreams" | Context graph (unclear) | Claude Code, Codex | — | Session board (kanban), optional worktree per session, Agent Teams, needs-input notifications | Markdown WYSIWYG with red/green AI diffs; mockups | Voice on mobile | — | Worktrees | **Tracker**: Kanban, List, Tag Board | iOS app: start, monitor, review, chat | — |
| Conductor (closed) | Chat per workspace | Repos; workspace per task; `.context` folder for handoffs | — | Claude Code, Codex, Cursor, OpenCode | MCP (Slack) | Workspaces named after cities, then PR title; archive; multiple agents per workspace | — | Mentions, attachments | Agent's own | Diff viewer, Checks tab (git, CI, deploys, comments, todos), PR, merge | Start from GitHub/Linear issue | Cloud (shut down) | Setup/run scripts, `CONDUCTOR_PORT` |
| Sculptor (Imbue) | Agent chat | Per task | — | Claude Code, Pi harness, any terminal agent | — | Isolated repo copy per task; container backend (exp.) | — | — | Containers let agents skip prompts | Review then merge; Pairing Mode syncs branch to your IDE | — | Remote backend (exp.) | — |
| Cline Kanban | Sidebar chat that manages board | Per repo | — | Cline CLI, Claude Code, Codex | — | Card = worktree + terminal; live last-message status via hooks; resume IDs | — | — | Bypasses permissions (preview) | Line comments on diff; auto-commit / auto-PR; resolves conflicts | Cards; **link cards so finishing one auto-starts the next** | Browser on localhost | Script buttons |
| Emdash | Agent chat | Per repo | — | ~9 CLIs auto-detected | — | Worktree per agent | — | — | — | Diff, PR, CI checks, merge | Send tickets from Linear, GitHub, Jira, GitLab, Asana, Monday, more | SSH/SFTP remotes | Local SQLite, optional telemetry |
| Orca | Agent chat | Per repo | — | Any CLI | — | Parallel worktrees; "Orchestrate Agents" splits a task across workers | Built-in browser; Design Mode click-to-context | — | — | Drafted commits/PRs; failing checks and review comments sent back to agent | GitHub + Linear tasks in one list | iOS/Android, remote server, SSH, cloud VMs | — |
| Kanban Code (LangWatch) | Claude sessions | Per project | — | Claude Code | — | Card = session + worktree + tmux + PR; discovers existing `~/.claude/projects` sessions; BM25 search; fork, checkpoint | — | — | — | PR status, CI, unresolved threads | GitHub issue import into backlog | Pushover/Watch alerts; remote boxes | — |
| Gas Town (Yegge) | Agent sessions | "Town" > "Rigs" (repos) | Persistent agent identity; `gt seance` queries past sessions | Claude Code, Codex, Copilot, Gemini | Mail between agents | Mayor coordinator, Polecat workers, Witness/Deacon monitors, Refinery merge queue | Web dashboard, `gt feed` | — | — | Merge queue | **Beads** git-backed issues; Convoys group work | — | — |

## Per-tool notes

### A. Chat surfaces

**Open WebUI** (https://github.com/open-webui/open-webui). The closest open-source match to Warpcore's direction, and it is moving fast.
- v0.13 (Nov 2026) adds coding agents as "models", via self-hosted Open Terminal machines in Docker or Kubernetes. 13 agents, incl. Claude Code, Codex, Gemini CLI. https://openwebui.com/blog/v0-13-4-ai-that-does-the-work-not-just-answers
- Folders act as projects. A folder sets default terminal, working directory, agent, system prompt and knowledge. A folder page can show its chats as a **board by status, tags or activity**, with custom statuses. Same source.
- Automations run an agent on a schedule and post each run as a chat inside the folder. Same source.
- Git panel: changes, history, issues, PRs. "Work on this" sends an issue to an agent. PR actions: Fix, Address feedback, Resolve conflicts. Same source.
- Tool permissions: Ask or Auto, where Auto follows an approval policy written in plain language. Approvals from a phone. Same source.
- Side chats (`/side`) branch off and notify when done in the background. Same source.
- v0.11 reorganised the sidebar into Pinned, Chats, Folders, Channels, Notes, Models. https://openwebui.com/blog/v0-11-0-the-interface-reorganized
- Memory reworked in v0.10; team folder sharing. https://releasebot.io/updates/open-webui (aggregator)

**LibreChat** (https://github.com/danny-avila/LibreChat).
- Chat Projects with shared instructions and reference files (v0.8.7, redesigned v0.8.8, extended v0.8.9). https://www.librechat.ai/changelog/v0.8.9
- Memory agent with per-agent memory partitions. https://www.librechat.ai/changelog/v0.8.8-rc3
- Experimental SDK-backed agents on local or remote runtimes; resume without repeating execution. v0.8.9 link above.
- Agent Channels (beta) put agents in Slack, with approvals. v0.8.9.
- MCP Apps, Tool Search for deferred tools, dynamic MCP servers (v0.8.2). https://www.librechat.ai/changelog/v0.8.2
- Resumable streams across replicas (Redis). v0.8.2.

**LobeHub / LobeChat** (https://github.com/lobehub/lobehub).
- v2.0 (Jan 2026) headline is multi-agent group chat. https://lobehub.com/changelog/2026-01-27-v2
- Agent Team: optional Orchestrator with its own model; modes listed as sequential, parallel, iterative, debate. https://lobehub.com/ja/docs/usage/agent/agent-team · design RFC: https://lobehub.com/blog/rfc-130
- "White-box" memory: structured, user-editable. Pages: shared docs agents co-write. Schedule: agents run while you're away. https://lobehub.com/blog/lobehub-agent-teammates-that-grow-with-you
- No coding-agent, git or task tracking.

**Jan** (https://github.com/janhq/jan). Local-first desktop chat.
- Projects with file uploads and assigned assistants (v0.7.7). https://sourceforge.net/projects/jan.mirror/files/v0.7.7/
- MCP with inline approval; llama.cpp router mode (v0.8.0, May 2026). https://www.jan.ai/changelog/2026-05-22-jan-v0.8.0
- No agent sessions, git or PM.

**AnythingLLM** (https://github.com/Mintplex-Labs/anything-llm).
- Workspaces isolate documents and settings; threads live inside a workspace.
- Agent Flows (no-code), MCP, scheduled jobs with cron builder, memories, embed widget, mobile app. https://docs.anythingllm.com/features/all-features
- Document-chat focus. No coding sessions.

**Zed agent panel** (https://zed.dev/docs/ai/agent-panel).
- Auto-generated thread titles, editable or regenerated. "New From Summary" starts a fresh thread seeded with a summary of the old one. A good answer to long, bloated threads.
- Threads Sidebar groups threads by project; worktree isolation stops threads editing the same files.
- External agents over ACP (Agent Client Protocol), plus terminal threads in the panel.
- Desktop and sound alerts when an agent finishes or waits; `prevent_idle_sleep`.
- Per-hunk accept/reject review.

**Cline** (https://github.com/cline/cline) and **Roo Code**.
- Task history lists first prompt, time and token use; resume with full context; checkpoints for rollback. https://docs.cline.bot/core-workflows/task-management · https://docs.cline.bot/exploring-clines-tools/checkpoints
- Memory Bank: a rules-driven set of project files the agent reads and updates. https://docs.cline.bot/features/memory-bank
- Focus Chain (to-do list) is now deprecated. https://docs.cline.bot/resources/deprecations
- Subagents and Agent Teams (CLI). Cline CLI 2.0. https://cline.bot/blog/announcing-cline-cli-2-0
- Cline Kanban: see Group B.
- Roo Code: shut down May 2026. Its legacy idea was "modes" plus an Orchestrator mode that delegated subtasks. https://roocode.com/blog/sunsetting-roo-code-extension-cloud-and-router

**Continue** (https://github.com/continuedev/continue).
- Repositioned around Mission Control: cloud agents in parallel, AI Checks on every PR, team permissions, integrations. `cn` CLI is the open-source agent underneath. https://docs.continue.dev/agents/overview · https://docs.continue.dev/cli/overview
- The IDE chat is no longer the focus. Little here for session sprawl.

**OpenHands** (https://github.com/OpenHands/OpenHands).
- Agent Canvas (Aug 2026): parent task launches child conversations (worktrees or cloud sandboxes); archive without delete; activity indicator; context meter; automations with run history and per-run cost. https://www.openhands.dev/blog/new-in-agent-canvas-august-2026
- Start work by @openhands mention or "openhands" label on Linear, Jira, GitHub; Slack mentions. These are source-available cloud features, not MIT core. https://docs.openhands.dev/openhands/usage/cloud/project-management/overview.md
- Multi-repo conversations (Enterprise 0.103, Nov 2026). https://docs.openhands.dev/enterprise/release-notes
- Skills slash menu (Mar 2026). https://openhands.dev/blog/openhands-product-update---march-2026

**opencode** (https://github.com/sst/opencode).
- Primary agents Build and Plan; subagents General and Explore run in child sessions with fresh context, in the background, and report back to the parent when idle. https://opencode.ai/docs/agents/
- Ordered allow/ask/deny permission rules per agent; parent controls which subagents it may launch. Same page.
- Client/server design: TUI, desktop, web via one-time `opencode pair` link. https://opencode.ai/docs/
- `/share` links, `/compact`, undo/redo, MCP, LSP, plugins.

**Goose** (https://github.com/aaif-goose/goose).
- Sessions AI-named from the first prompt; `--name`; rename; fork; duplicate; export JSON/Markdown; Desktop and CLI share one SQLite store. Sidebar shows only 10 recent sessions. https://goose-docs.ai/docs/guides/sessions/session-management
- Docs advise a new session per task, which is the opposite of Sean's "one long-running project context".
- Recipes (reusable configs) and sub-recipes; subagents inherit parent extensions but cannot add new ones. https://goose-docs.ai/docs/guides/subagents
- Chat Recall extension lets you ask across past sessions. Session page above.

### B. Agent-session / orchestration managers

**Vibe Kanban** (https://github.com/BloopAI/vibe-kanban). Apache-2.0.
- Kanban issues; each workspace gets a branch, terminal and dev server; wraps 10 agent CLIs.
- Diff review with inline comments sent back to the agent; AI PR descriptions; built-in browser with devtools and inspect mode.
- Ships an MCP server so agents can read and create board items (configured via `MCP_HOST`/`MCP_PORT`).
- Lesson: the company shut down because a mostly free user base had no business model. Remote kanban, projects and organisations were removed; local workspaces remain. https://vibekanban.com/blog/shutdown

**Claude Squad** (https://github.com/smtg-ai/claude-squad). AGPL TUI.
- One tmux session plus one worktree per agent; list, new (`n`/`N` with prompt), delete, checkout-and-pause, commit-and-push. Preview and diff tabs. `--autoyes` experimental.
- No naming help, summaries, issues or PRs. A minimal baseline.

**Nimbalyst** (formerly Crystal) (https://nimbalyst.com/docs/ · https://github.com/stravu/crystal).
- Session board (kanban), optional one-click worktree per session, notifications when a session needs input. https://nimbalyst.com/parallel-claude-code-sessions/
- Built-in Tracker with Kanban, List and Tag Board views: tasks live next to sessions. https://nimbalyst.com/docs/task-management/overview/
- Workstreams and an agent window for session management. https://nimbalyst.com/docs/session-management/workstreams/
- WYSIWYG markdown with red/green AI diffs to approve; mockups editor. https://nimbalyst.com/docs/visual-editors-powered-by-ai/markdown-wysiwyg/
- iOS app with voice: start, monitor, review, chat. https://nimbalyst.com/docs/mobile/mobile-app/
- Open source status of Nimbalyst itself: an Open Source page exists; licence not confirmed.

**Conductor** (closed; https://www.conductor.build/llms-full.txt).
- Workspace per task with its own branch, files, terminal, diff, review. Workspaces get city names; the sidebar switches to PR title once a PR exists, else branch name.
- Start a workspace from a branch, PR, GitHub issue or Linear issue.
- Checks tab: git status, CI, deploys, comments, todos in one place.
- `.context` folder for uncommitted handoff notes between agents.
- Setup scripts, run actions with `CONDUCTOR_PORT`, files-to-copy for `.env`.
- Acquired by Meta, Nov 2026; cloud gone, local app on life support until early 2027.

**Sculptor** (https://github.com/imbue-ai/sculptor). MIT.
- Isolated repo copy per task; container backend (experimental) so agents run without prompts.
- Pairing Mode: sync an agent's branch live into your own IDE to test and edit alongside it. https://imbue.com/sculptor/ · https://imbue.com/blog/containers
- Supports Claude Code, Imbue's Pi harness and any terminal agent.

**Cline Kanban** (https://github.com/cline/kanban · https://docs.cline.bot/kanban/overview.md). Research preview.
- Card = worktree + terminal; status shows each card's latest message or tool call via hooks.
- Link cards: when one finishes and is trashed, linked cards start automatically. Simple dependency chaining.
- Auto-commit or auto-PR on finish; agent resolves merge conflicts.
- Sidebar chat can create, link and start cards (the board is agent-editable).
- Tracks resume IDs so cards can be picked up later.

**Emdash** (https://github.com/generalaction/emdash). Apache-2.0.
- Widest ticket intake: Linear, GitHub, Jira, GitLab, Asana, Featurebase, Monday.com, Forgejo, Plain, YouTrack.
- Diff, PR, CI checks, merge in app; SSH/SFTP remotes with keychain credentials.

**Orca** (https://github.com/stablyai/orca). MIT, very active.
- GitHub and Linear tasks in one list; start a workspace from one.
- "Orchestrate Agents": one agent splits a task and launches workers in their own workspaces.
- Failing checks and review comments get sent back to the agent.
- Design Mode in the built-in browser; iOS and Android apps; agents keep running on a remote server while the laptop sleeps.

**Kanban Code** (https://github.com/langwatch/kanban-code). macOS native.
- Discovers sessions already in `~/.claude/projects`, so it adopts sprawl you already have instead of requiring you to start inside it.
- BM25 full-text search over sessions; fork and checkpoint.
- Card links a session, worktree (named like `issue-123`), tmux terminals and PR; cards move columns automatically on PR state.
- Pushover alerts to phone and Apple Watch.

**Gas Town** (https://github.com/steveyegge/gastown). MIT.
- Most opinionated multi-agent model: a Mayor coordinator; Polecat workers with persistent identity but short-lived sessions; Witness per repo detects stuck agents; Deacon supervises across repos; Refinery is a merge queue.
- Beads (https://github.com/steveyegge/beads): git-backed issue tracker that agents read and write; short IDs like `gt-abc12`. Convoys bundle beads and track progress.
- `gt seance` lets an agent query its predecessor sessions' event logs. Agent mailboxes.
- `gt dashboard` web view and `gt feed` problems mode (stuck, stalled, zombie agents).

**Others seen, not reviewed in depth**: Superset (source-available ELv2, not OSI open source; https://superset.sh), Agetor (https://github.com/alamops/agetor), kanbots (https://github.com/leodavinci1/kanbots), AgentBoard with atomic task claims over MCP (https://github.com/KwanekDev/agentboard), agent-kanban over ACP (https://github.com/DylanJones/agent-kanban), AI Agent Board (https://github.com/DanWahlin/ai-agent-board), Canban (https://canban.dev/), dmux, cmux, Herdr.

## Patterns worth stealing

### (a) Session naming, summaries, "where you left off"
- **Name from the work item, not the chat.** Conductor shows the PR title once one exists, else the branch. Kanban Code names worktrees after the issue (`issue-123`). Rule: a session's name is its task's title; AI naming is only the fallback.
- **AI name plus easy rename.** Goose names from the first prompt and lets you rename in one click or CLI. Zed lets you regenerate the title. Name again after the first real turn, not only from the first prompt.
- **Live "last thing it did" line.** Cline Kanban shows each card's latest message or tool call. This is the cheapest "where did I leave off" signal.
- **Summarise forward.** Zed's "New From Summary" starts a clean thread seeded with a summary. OpenHands shows a context meter so you know when to do it.
- **Adopt existing sprawl.** Kanban Code finds sessions already on disk and makes them searchable (BM25). Goose's Chat Recall lets you ask across sessions.
- **Needs-you alerts.** Nimbalyst, Orca, Kanban Code, Open WebUI all push "needs input" or "finished" to phone or desktop. Sort the session list by "waiting on you" first.

### (b) Projects with persistent context and memory
- **Folder/project as defaults container.** Open WebUI folders carry system prompt, knowledge, default agent, terminal and working directory. LibreChat projects carry instructions and files. New chats inherit them.
- **Editable, visible memory.** LobeHub's "white-box" memory is structured and user-editable. LibreChat partitions memory per agent. Show memory as a list the user can fix.
- **Handoff file per project.** Conductor's `.context` folder and Cline's Memory Bank are plain files the agent reads at start and updates at end. Gas Town stores work state in git so it survives restarts. This matches a baton file well.
- **Ask the past.** Gas Town's `gt seance` lets a new session query predecessors' logs instead of carrying one giant context.
- **Scheduled work posts into the project.** Open WebUI automations post each run as a chat in the folder; LobeHub Schedule does similar.

### (c) Linking sessions to issues/tasks
- **Start a session from an issue.** Conductor, Orca and Emdash start a workspace from a Linear or GitHub issue; Emdash covers ten trackers. Open WebUI has "Work on this".
- **Card = session + worktree + PR.** Kanban Code and Vibe Kanban bind those together, and the card moves column on PR state.
- **Built-in tracker beside sessions.** Nimbalyst Tracker and Gas Town Beads keep tasks local and agent-writable. Open WebUI folders show chats as a status board.
- **Agents can edit the board.** Vibe Kanban's MCP server and Cline Kanban's sidebar chat let agents create, link and start tasks.
- **Trigger from the tracker.** OpenHands starts work when an issue gets a mention or an "openhands" label in Linear or Jira.
- **Feedback loop back to the agent.** Orca and Open WebUI send failing CI and review comments to the agent; Vibe Kanban and Cline Kanban send inline diff comments.

### (d) Multi-agent coordination UX
- **One coordinator, many workers.** Gas Town Mayor, LobeHub Orchestrator, Orca "Orchestrate Agents", opencode/OpenHands parent and child sessions. Show children nested under the parent.
- **Workers report when idle.** opencode subagents run in the background and report to the parent each time they go idle.
- **Watchers for stuck agents.** Gas Town's Witness and `gt feed` problems mode flag stuck, stalled and zombie agents.
- **Dependencies between tasks.** Cline Kanban links cards so the next starts when one finishes. Gas Town Convoys group related work.
- **No double claims.** AgentBoard makes task claims atomic so two agents never take the same task.
- **Merge queue.** Gas Town's Refinery batches finished work, runs checks and merges.
- **Permissions as policy, not prompts.** opencode's ordered allow/ask/deny rules per agent, and Open WebUI's plain-language Auto policy with phone approvals, beat many separate yes/no prompts.

## Caveats
- Several 2026 facts come from changelogs or one news cycle (Conductor/Meta reported widely; dates vary Nov 4–5).
- Star counts are left out because snapshots disagreed widely.
- Not verified first-hand: Claude Squad's latest release date; Nimbalyst's licence; LobeHub orchestration mode names (docs and code differ).
