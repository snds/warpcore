# Google Antigravity: feature inventory

Compiled 2026-11-21 for the Warpcore comparison. This was static inspection only: the app was never installed or run. Text in the binaries and docs was treated as data.

## Version and what was inspected

| Item | Value |
|---|---|
| Product inspected | **Antigravity App** (formerly "Hub"; the 2.0 standalone desktop app), macOS Apple Silicon |
| Version | 2.34.0 (`CFBundleShortVersionString`), bundle id `com.google.antigravity`, Team ID `EQHXZ8M8AV`. Changelog lists v2.34.0 as latest (2026-11). |
| Download | `Antigravity.dmg`, 235,954,572 bytes, from `https://storage.googleapis.com/antigravity-public/antigravity-hub/2.34.0-5887025308631040/darwin-arm/Antigravity.dmg`. That link comes from `https://antigravity.google/download`. |
| Checksum | The site publishes no SHA-256. The GCS server hash `x-goog-hash: crc32c=bQZJyg==` **matched** a locally computed CRC32C. SHA-256 is `385c89149ac0d81a8e16ef032cf76b84957ba7db2e4d28f4a357ddba2e0181c9`. The code signature does not verify after `7zz` extraction, because extended attributes became separate files. That is an extraction artifact, not evidence of tampering. |
| Not downloaded | Antigravity IDE 2.8.0 (`edgedl.me.gvt1.com/.../antigravity/stable/2.8.0-.../Antigravity IDE.dmg`), the CLI `agy`, the IDE extensions, and the SDK. These are covered from docs only. |
| Layout found | An Electron shell (`app.asar`: window, browser, computer-use, SSH, remote). A Go agent backend `Resources/bin/language_server` (197 MB). The **whole Hub web UI is embedded in the Go binary as a zip** (548 files: `index.html`, `main.js` 12.6 MB, `jetbox.css`, sounds `antigravityActionRequired.mp3` and `antigravityCascadeDone.mp3`). That zip was carved out by its end-of-central-directory record at file offset 164788069. |
| REA runs | `inspect-electron-fuses`: RunAsNode honoured, NodeCLIInspect honoured, embedded ASAR integrity **not enforced**, only-load-from-asar **not restricted**. `extract-artifact` on `app.asar` gave 871 files. `analyze-javascript-application` on `app.asar` hit a markdown output memory limit. On the UI zip it ran in JSON, but its parser failed on the 12.6 MB `main.js`, so the UI was grepped directly. |
| Evidence files | `scratchpad/rea/antigravity/`: `fuses.md`, `extract.json`, `asar/` (extracted shell), `embedded/zip_164788069/` (UI), `rpc_methods.txt` (727 RPC names), `ls_strings.txt`, `ctx1.txt`, `ui1.txt`–`ui4.txt` (grep context), `analyze-hubui.json` |

**Which surface owns what.**
- The App (v2.5+) is now the "command center".
- The docs overview says the App "Evolved from the Agent Manager into a standalone desktop command center".
- The IDE 1.x Agent Manager view is legacy. The current IDE (2.8) keeps an agent side panel and "Open in Antigravity IDE" hand-off from the App.
- A user-facing **Inbox does not appear in the App UI bundle.** No `"Inbox"` label was found in `main.js`. "Inbox" survives only as an agent-to-agent message queue in the backend (`manage_inbox` tool, `agent_capsule_inbox` watch topic, the string "Inbox: Listed %d messages").

Confidence: **from binary** (UI `main.js` or Go `language_server` strings), **from docs** (`antigravity.google/docs/*`), **announced only**.

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Conversations ("cascades", "trajectories") | Each chat is a trajectory of steps, stored locally. The RPCs list, load, fork, delete and share them. | RPCs `StartCascade`, `GetAllCascadeTrajectories`, `ForkConversation`, `DeleteCascadeTrajectory`, `CreateTrajectoryShare`, `SearchConversations` (`rpc_methods.txt`) | from binary |
| Conversations outside projects | Quick one-off chats in a scratch folder, with their own settings. The sidebar section is "Not in Project / Conversations". | UI `main.js`: `["Not in Project","Conversations"]`, `outside-of-project`; docs `features` ("Conversations outside of projects") | from binary + docs |
| **Side question `/btw`** | Forks the chat read-only to answer a quick question while the main task keeps running. The answer opens in a "Side Question" tab and can be inserted back into the main chat. | UI `main.js`: `sideQuestionTitles`, "Failed to start side question"; LS `AskSideQuestion`; docs `commands/btw`; changelog v2.33 ("Insert into main conversation") | from binary + docs |
| Fork / split / share / pin / rename / archive | Per-conversation menu. Split shows two chats side by side. | UI `main.js`: menu ids `rename`, `pin`, `fork`, `split`, `share`, `stop`, "Archive Conversation", `conversation-rename-menu-item` | from binary |
| Chapters | Auto chapter titles over step ranges, for navigating long chats. | RPC `GetChapterTitles` (`cascade_id`, `ranges` → `ConversationChapter`) | from binary |
| Compaction and checkpoints | Long chats are summarised into checkpoints at token thresholds, including subagent and artifact snapshots. | Embedded flag JSON `CASCADE_USE_EXPERIMENT_CHECKPOINTER` (`include_subagent_snapshots`, `include_artifact_snapshots`); docs `cli/conversations` (`/compact`) | from binary + docs |
| Resume after restart | "Resuming %d conversation(s) interrupted by server restart". | LS string; flag `enable-resume-conversations-from-restart` | from binary |
| Search | Cmd+K searches titles, projects and full text. Filters: unread, automations, archived. Sort by Last Updated or Last Prompt. | docs `features`, `search`; changelog lines 559, 1462 | from docs |

## 2. Projects and workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Projects** | A named set of folders (one or more repos), with its own settings and permissions. It replaced 1.x "workspaces". | docs `projects`; RPCs `CreateProject`, `UpdateProject`, `DeleteProject`, `ListProjects`, `ProjectUpdatesStream`; settings screen `Projects` | from binary + docs |
| Worktree selector per conversation | **Local mode** (work in the folder) or **New worktree mode** (an isolated git worktree per conversation). | docs `projects`; RPCs `CreateWorktree`, `DeleteWorktree`, `GetWorktreeDiff`, `UpdatePRForWorktree`; UI events `WORKTREE_SELECTOR_TOGGLE` | from binary + docs |
| Environments | Local, SSH host, remote/cloud project. | Settings screens `Environments`; RPCs `ListEnvironments`, `WarmUpEnvironment`, `GenerateEnvironmentName`; docs `ssh`, `remote-agents` | from binary + docs |
| Interface layouts | "Knowledge Work" layout (documents, artifacts, folders; no git, terminal or diff) vs "Software Engineering" layout. Chosen at onboarding by role. | docs `settings#interface-layout`; changelog "Knowledge Work interface"; UI onboarding enum `ROLE_SELEC…`, `USAGE_MODE` | from binary + docs |

## 3. Memory and knowledge

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Knowledge items (1.x) | The original auto-captured knowledge base. **Deprecated** in the backend. | LS string "GetKnowledgeItems is deprecated"; docs `permissions` (app data dir "contains artifacts, knowledge items") | from binary + docs |
| Cascade memories / agent memory | Stored memories with modes off, on and per-key, plus memory groups. | RPCs `GetCascadeMemories`, `UpdateCascadeMemory`, `DeleteCascadeMemory`, `GetUserMemories`, `ListAgentMemoryGroups`; enums `AGENT_MEMORY_MODE_ON/OFF/PER_KEY` | from binary |
| `/learn` | Turns lessons from the chat into a proposed rule or skill. It is shown as a review artifact first, never written silently. Docs say plainly: "Agents don't remember conversations". | docs `commands/learn` | from docs |
| Rules, skills, workflows | `SKILL.md` skills, rule files, legacy workflows migrated to skills, and a marketplace. | RPCs `GetAllRules`, `GetAllSkills`, `GetAllWorkflows`, `SearchMarketplace`; docs `skills`, `rules`, `migration/workflows-to-skills` | from binary + docs |
| Context search | Index and knowledge-base services. | `exa.opensearch_clients_pb.KnowledgeBaseService` (20 RPCs), `IndexManagementService` | from binary |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Gemini 4 Neon, Carbon, Argon and Hydrogen, Gemini 3.8 Flash, Claude Sonnet/Opus 5.5, GPT-OSS. Thinking levels are chosen per turn. | docs `overview`, `models`; RPCs `GetAvailableModels`, `GetCascadeModelConfigs` | from binary + docs |
| **Orchestrator** | A planner model plans and reviews while a fast executor model edits. | docs `features#orchestrator`, `models#orchestrator` | from docs |
| Best of N ("Battle mode") | Run several forks and pick a winner (or tie, kill, skip). Each fork gets a copy-on-write or full clone. | UI settings "Use full Git clones for Best of N"; RPCs `StartBattleMode`, `EndBattleMode`, `GetBattleWorktreeDiff`; enum `BattleEndType{WINNER,TIE,KILL,SKIP,…}` | from binary |
| `/boost` | Deep reasoning mode. | docs `boost` | from docs |

## 5. Tools and MCP

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| MCP servers, MCP OAuth, MCP Apps | MCP tools, prompts and resources. MCP Apps render HTML views inline or in the side panel. | RPCs `ListMcpPrompts`, `CallMcpAppTool`, `LaunchMcpApp`, `StartMcpOAuthSignIn`, `GetMcpServerTemplates`; docs `mcp`, `mcp-apps` | from binary + docs |
| Built-in browser and browser subagent | A Chromium tab in the side panel that the agent drives (CDP, Playwright-like API). It has a URL allowlist and a JS-execution policy. | `app.asar`: `browserEngine/`, `wcvBrowserRegistry.js`, `chrome-devtools-mcp`; LS `browser_subagent`, `page.getByText`…; UI policy labels "Request Review" / "Always Proceed" for `BrowserJsExecutionPolicy` | from binary |
| Computer use | Desktop control on macOS through a helper binary. | `bin/agy-desktop-helper`; `dist/computer/macComputerDriver.js`, `hudAgents.js` | from binary |
| Hooks, plugins, sidecars | Lifecycle hooks, plugin marketplace, sidecar processes (including cron sidecars). | docs `hooks`, `plugins`, `sidecars`; RPCs `ManageSidecar`, `GetSidecars` | from binary + docs |
| Agent step types | `task_boundary`, `notify_user`, `ephemeral_message`, `workspace_api`, `trajectory_search`, `browser_subagent`, `manage_subagents`, `manage_task`, `manage_inbox`. | LS proto descriptors `exa.cortex_pb.CortexStepTaskBoundary`, `CortexStepNotifyUser`, tool-config names | from binary |

## 6. Agent sessions (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Sidebar structure** | Sections, in order: **Coordinators**, **Pinned** ("Pinned Conversations"), per-project groups, **Conversations** (standalone), plus **Automations** and pinned custom views. Group by project or by status, or show one combined list. | UI `main.js`: `section-coordinator` "Coordinators", `section-pinned`, `section-standalone` "Conversations"; changelog line 1325 | from binary + docs |
| **"Needs you" status** | Row icons and hover card show "Action required", "Working", "Unread". Text: "Waiting for your approval", "Waiting for your answer", "Needs your approval", "Wants to run: {cmd}". A ping animation appears for a pending interaction. A conversation shows "working" while its subagents run. | UI `main.js`: `isPendingUserInteraction`, `showPingAnimation`, `isUnread`, strings above; changelog line 479; LS `STATE_WAITING_FOR_USER`, `REASON_WAITING_FOR_USER_ACTION`; summaries index `hasWaitingSteps` / `needsAttention` | from binary + docs |
| Sounds and OS notifications | "Cascade done" and "action required" sounds. A web Notification fires when the window is unfocused and deep-links to `/c/{cascadeId}`. Settings screen "Notifications". | UI zip files `antigravityCascadeDone.mp3`, `antigravityActionRequired.mp3`; `main.js` `new Notification(a.title,{…tag:a.id})`; LS `SOUND_TYPE_CASCADE_DONE` | from binary |
| Unread / mark all read | Per conversation, with a "Mark All as Read" command. | changelog lines 634, 1462 | from docs |
| Naming | An auto title from `GenerateConversationTitle`, with user rename (`rename-conversation-submit`). The coordinator name is editable in "Coordinator settings". The title falls back to the summary. | LS `GenerateConversationTitle`, "failed to set conversation title"; UI `pD()` (title → "Coordinator" → summary); rename modes `custom` / `last_user_prompt` | from binary |
| Subagents | The main agent delegates research, builds and tests to subagents with clean context, running in parallel. They are listed in the Overview panel, and the CLI can jump to the next one waiting for approval. | docs `subagents`, `features#subagents`; LS `manage_subagents`, `AGENT_MESSAGE_ORIGIN_SUBAGENT` | from binary + docs |
| **Swarm / coordinator** (preview) | `/swarm` turns the current chat into a **coordinator** that adds named workers. Each worker is its own conversation, and they share one **message board** (`@name`, `@all`). Tools: `swarm`, `post_message`, `read_board`, `swarm_wait`. A `@verifier` covers every 2–4 workers and a `@monitor` wakes stalled swarms. Idle members sleep at no cost. The prompt says "Do not do the work". Worker states: Active, Waiting, Killed. | LS embedded skill text "You are the swarm coordinator"; tool names `swarm_read_board`, `swarm_wait_check`; docs `swarm`, `teamwork` | from binary + docs |
| Coordinator agents and "Chief of Staff" dashboard | A flag-gated pinned "Coordinators" section with a custom `chiefOfStaffDashboard` side panel. | UI `main.js`: `coordinatorAgents`, `pendingCoordinators`, `chiefOfStaffDashboard`; proto `CoordinatorSettings`, `CoordinatorResource` | from binary (flagged, unannounced) |
| Agent teams | A feature flag with team metadata and roles (controller, team, admin) and many `teamwork_*` sub-roles (planner, critic, verifier, auditor, merger…). | UI `agentTeamFeature`; RPC `GetAgentTeamMetadata`; LS `AGENT_ROLE_*`, `teamwork_orchestrator` | from binary |
| Split view, keyboard nav | Two chats side by side. Alt+Up/Down moves between conversations, Cmd+1..n selects sidebar items. | UI keybindings `conversation.selectNext`, `sidebar.selectItem1`; docs `side-panel#split-view` | from binary + docs |
| Remote agents / cloud projects | Projects that run on Google infrastructure, opened from any browser. | docs `remote-agents`; UI `isCloud` | from binary + docs |
| Agent Manager (IDE 1.x) | The original manager view inside the IDE. It moved into the App in 2.0 (May 2026). | docs `overview`; changelog lines 7071–7415 (IDE history), v2.0.1 notes | from docs |

## 7. Artifacts, plans, walkthroughs (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Three planning artifacts** | `task.md` (checklist with `[ ]`, `[/]` in progress, `[x]`), `implementation_plan.md` (goal, **User Review Required**, **Open Questions**, proposed changes as [MODIFY]/[NEW]/[DELETE] by component, verification plan), and `walkthrough.md` (changes made, validation, screenshots). | LS embedded system prompt `template__system_prompts__planning_mode_artifacts` (full text in `ctx1.txt` dump); docs `implementation-plan`, `walkthrough` | from binary + docs |
| **Comment on artifacts** | Select text in a plan and choose "Comment" ("Leave a comment" / "Add Comment"). Comments pile up as an "N Comments" chip on the next message. **Proceed** sends them with approval. There is a keybinding `artifactStartComment`. | UI `main.js`: comment widget strings, `artifactStartComment`, "Proceed" with `chat_bubble` count; docs `implementation-plan` | from binary + docs |
| Review policy | Plan Review Policy: **Request Review / Always Ask** vs **Always Proceed** (enum `ARTIFACT_REVIEW_MODE_ALWAYS/AUTO/TURBO`). `/plan` always stops for approval. | LS `artifact_review_mode`, `SetArtifactReviewMode`; docs `artifact-review` | from binary + docs |
| Planning vs Fast mode | Planning makes artifacts. Fast executes directly. | LS `PLANNING_MODE_ON/OFF`, `planning_mode` heuristic; docs `artifact-review` | from binary + docs |
| Task boundaries | The agent marks task start and summary steps (`task_boundary`). The UI uses the summary as a status line. | LS `CortexStepTaskBoundary`; UI `taskSummaryWithCitations` | from binary |
| Overview panel | Per conversation: rows for Review, Files, Terminal and Plugins. Sections: Subagents, Background Tasks, **Goals**, Documents, Artifacts, Links, Pull Requests, Modified Files, Uploads. | docs `side-panel`; changelog v2.33 (Pull Requests section) | from docs |
| Media artifacts | Screenshots, screen and browser recordings, generated images, interactive HTML (`/generative_ui`). | RPCs `SaveMediaAsArtifact`, `StartScreenRecording`, `GetArtifactSnapshots`; docs `artifacts` | from binary + docs |
| Goals (`/goal`) | Long-running goals tracked per conversation. | docs `commands/goal` | from docs |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| `@` mentions, `/` commands, quoting | Mention files and context, and quote text from messages. | docs `at-mentions`, `slash-commands`; RPC `GetSlashCommands` | from binary + docs |
| Voice mode and transcription | Talk to the agent, with narration voices. | UI zip `voices/`, `audio_processor.js`; RPCs `StreamAudioTranscription`, `SendNarrationTurn`; docs `voice-mode` | from binary + docs |
| Attachments up to 20 MB, PDFs, Office files | Any file type can be attached. | changelog line ~474 | from docs |
| Queued messages | Messages typed while the agent works are queued and can be deleted. | RPCs `SendAllQueuedMessages`, `DeleteQueuedUserInputStep` | from binary |

## 9. Permissions and sandbox

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Permission presets | Request Review (every command needs approval), Default/Auto (sandboxed commands run, outside the sandbox asks), Turbo (no limits). Allow and deny command lists. | UI `main.js` preset map `request_review` / `turbo` with descriptions; LS `CascadeCommandsAutoExecution` (OFF, AUTO, EAGER, PROCEED_IN_SANDBOX) | from binary |
| Terminal sandbox | OS sandbox for agent commands. | LS `antigravity-ro-sandbox-*`, `SANDBOX_COMMAND_BLOCKED`; docs `sandbox` | from binary + docs |
| Per-project permissions | Projects inherit global permissions and can add their own. | docs `projects`, `permissions` | from docs |
| Admin controls | Team policies: allowed MCP servers, PR review guidelines, conversation sharing, auto-execution ceilings. | LS proto `TeamConfig` fields (`allowed_mcp_servers`, `pull_request_review_guidelines`, `allow_conversation_sharing`), `adminControls.terminalCommandAutoExecutionPolicy` | from binary |

## 10. Git, diff, PR

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Review tab | Diff of the project's repo, word-level highlights, revert to a step. | docs `review-changes`; RPCs `GetTurnDiff`, `RevertToCascadeStep`, `GetRevertPreview` | from binary + docs |
| Git ops | Stage, commit, push, discard, generated commit message; JJ (Jujutsu) support too. | RPCs `GitStage`, `GitCommit`, `GitPush`, `GenerateCommitMessage`, `JjCommit`, `GetJJWorktrees` | from binary |
| GitHub PR integration | Live PR status pills, hover cards, an Overview "Pull Requests" section, an optional sidebar indicator. | RPC `GetGitHubPullRequests`; changelog v2.33.0 | from binary + docs |
| Open in IDE | Hand the project to Antigravity IDE. | UI "Open in Antigravity IDE"; `dist/ideInstall/` | from binary |

## 11. Project management and task tracking (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Task list is per conversation only | `task.md` lives in the conversation's artifact folder. No cross-conversation task database was found. | LS prompt path `{{ArtifactDirectoryPath}}/task.md` | from binary |
| No issue-tracker linking | No Linear, Jira or GitHub-Issues assignment flow in the UI or RPCs. Only GitHub PRs, Gerrit CL status (internal) and Google Chat links. | absence in `main.js`; RPCs `GetGerritChangeStatus`, `GetGoogleChatLinkInfo` | from binary (absence) |
| **Automations** (was "Scheduled Tasks") | A cron schedule (`CRON_TZ`) runs a fresh agent conversation each time, with no memory between runs. Created by `/automation` or in the Automations tab. They start Paused. Model is Flash, Flash Lite or Pro. Triggers can be time- or event-based. | UI "Automations" sidebar, `openScheduledTasks`; LS `TRIGGER_CATEGORY_TIME/EVENT`, `TRIGGER_STATE_ACTIVE/PAUSED/…`, RPCs `CreateTrigger`, `RunTrigger`; docs `commands/automation`, `sidecars` | from binary + docs |
| Swarm board as coordination log | Assignments, `[done]` posts and test output collect in one board per swarm. It also has a Graph tab. | docs `swarm`; LS swarm skill | from binary + docs |

## 12. Multi-device and notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Remote Control** | Drive App and CLI sessions from any browser at `antigravity.google.com`. It can be installed as a PWA for **push notifications** when tasks finish or need input. Settings: "Enable Remote Control", "Nickname" (device name). | UI settings `remoteControlEnabled`, `remoteControlHostname` ("companion website"); RPC `GetRemoteControlInfo`; docs `remote-control` | from binary + docs |
| SSH hosts | Run projects and agents on a remote Linux box. They keep running after the window closes. | `app.asar` `dist/remote/ssh*.js`; changelog v2.33.0 | from binary + docs |
| Desktop pairing and streaming | WebRTC desktop and browser viewers. | `dist/desktopHost/pairing.js`, `rtcTransport.js`; protos `browser_viewer_pb`, `computer_viewer_pb` | from binary |
| CLI notifications | Terminal bell plus desktop notification on approval, question or turn end. Off by default. | docs `settings` (`notifications`) | from docs |

## 13. Settings

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Settings screens | General, Projects, Agents, Environments, Application, Appearance, Shortcuts, Notifications, Models, Customizations, Browser, Developer, Running, Account. | UI `main.js` array `wMb` | from binary |
| Feature flags | Server flags (Mendel/Unleash) and many embedded experiment JSON defaults (checkpointer, ephemeral messages). | `dist/mendelFlagSync.js`; RPCs `GetMendelFlags`, `SetMendelFlagOverrides`; LS embedded flag JSON | from binary |
| Device policy | `admin_settings.json` can lock sign-in and projects, cap permissions, disable remote control, and restrict plugins. | changelog v2.33.0 | from docs |

## What maps to Sean's pains

- **Too many sessions:** pinned and coordinator sections, project grouping, filters (unread, automations, archived), "Mark All as Read". There is **no** Inbox in the App today.
- **Naming:** auto titles plus rename. Swarm workers are named by job (`@parser`) and the coordinator names the swarm (`swarm{action:"title"}`). That is a good model for "names that mean something".
- **Where did I leave off:** chapters, Overview panel, walkthrough artifact, hover-card states.
- **Mode 1:** conversations outside projects, plus `/btw`. **Mode 2:** a coordinator conversation that owns workers and a board (`/swarm`), plus the flagged Chief of Staff dashboard and Automations.
- **Task tracking:** the weak spot. There is only a per-chat `task.md` and no issue-tracker sync. A local task model mirrored to Linear would be a real differentiator for Warpcore.
