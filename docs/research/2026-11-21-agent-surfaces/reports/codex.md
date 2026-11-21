# OpenAI Codex: feature inventory (desktop app + CLI)

Static analysis only. Nothing was launched. No auth, session or Application Support files were read.

## Versions

| Part | Version | Evidence |
|---|---|---|
| Desktop app | 26.1117.41037 | `/Applications/ChatGPT.app/Contents/Info.plist` CFBundleShortVersionString; `app.asar/package.json` name `openai-codex-electron`, productName `Codex` |
| CLI bundled in the app | 0.171.0-alpha.13 | `Contents/Resources/codex-cli/codex-package.json` |
| CLI installed by Sean | 0.170.0 | `/Users/snds/.local/bin/codex --version` (it links to `~/.codex/packages/standalone/releases/0.170.0-aarch64-apple-darwin/bin/codex`) |

**Key finding:** `ChatGPT.app` is one Electron "super app". It has a mode switch between ChatGPT, Codex and Work (`sidebarElectron.productMode.*`, `codex.commandDescription.switchToCodex`). The Codex part is a front end for the Rust **app-server** (the `codex app-server` JSON-RPC protocol, a remote call format sent as JSON). The CLI's terminal UI (TUI) and the desktop app share the same threads.

## Method and evidence keys

- **REA `extract-artifact`** unpacked `app.asar`. It needed `--integrity-policy record-and-continue`, because one native `.node` file inside the archive had a hash mismatch. Output: `/tmp/claude-501/rea-extracted-2a11766b-…/`.
- **REA `analyze-javascript-application`** (on `early-bootstrap.js` and `app-server-host.js`) produced only a partial result. It ended with `cleanup_incomplete` because the sandbox blocks reading the process table. Its IPC (inter-process message) summary came back empty, so the IPC channels below were found with grep.
- **i18n** means interface text. These are the formatjs `id:"…",defaultMessage:"…"` pairs pulled from `webview/assets/**/*.js`: 59,057 unique strings, saved in `scratchpad/rea/codex-ollama/i18n.txt`. Each entry below is cited by its message id.
- **proto** means app-server method names found in the JS bundles, saved in `scratchpad/rea/codex-ollama/appserver_methods.txt`.
- **gate** means a named Statsig feature flag, found as `checkGate("…")` or `getFeatureGate("…")`. Most gates are numeric hashes. Only the named ones are listed.
- **cli** means `codex <cmd> --help` (read-only), or a string from the CLI binary, saved in `scratchpad/rea/codex-ollama/codex-cli-strings.txt`.
- **Confidence:** *seen in code* (text or code exists in the shipped bundle) · *flag-gated* (behind a named gate or a `features.*` flag) · *inferred* · *from public docs*.

---

## 1. Conversations

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Threads ("chats") | Each conversation is a thread. The server stores its history in "rollout" files plus SQLite. | proto `thread/start`, `thread/read`, `thread/list`, `thread/items/list`, `thread/turns/list`; .vite `sqlite-writer.js`; gate `codex_rollout_desktop_global_state_sqlite` | seen in code |
| Auto-generated titles | A small "ephemeral" model writes the title from the first prompt, with a character limit. It can also write a description. | `.vite/build/early-bootstrap-916-*.js` `async generateTitle({…maxTitleChars…})` uses `statsig.ephemeralGenerationModel`, logs "Failed to generate thread title"; `generateDescription(...)`; proto `thread/name/updated` | seen in code |
| Rename | Manual rename, with the hint "Keep it short and recognizable". Also available as `/rename`. | i18n `sidebarElectron.renameThreadDialogSubtitle`, `composer.renameSlashCommand.*`; proto `thread/name/set`; cli "rename the current thread" | seen in code |
| Branch (fork) | Branch from the latest turn or from an older turn. You choose the same worktree or a new one. | i18n `localConversation.forkFromOlderTurnDialog.title` "Branch chat from here", `composer.forkSlashCommand.*`; proto `thread/fork`; cli `codex fork [--last]` | seen in code |
| Edit / rewind | Revert the thread to an earlier point. | proto `thread/revert` (replaces `thread/rollback`), `thread/reverted` | seen in code / public docs |
| Steer and queue | Send a "steering" message during a run, or queue follow-ups. Queued messages can be edited, reordered, deleted or opened in a side chat. | i18n `codex.commandDescription.composer.steer`, `.composer.queue`, `composer.queuedMessage.*`; proto `turn/steer`, `thread/queue/add|list|update|reorder|delete|start`; cli `codex queue --thread --message` | seen in code |
| Send in background | Send a message without opening its chat. | i18n `codex.commandDescription.composer.submitInBackground` | seen in code |
| Side chat | A temporary follow-up beside the main chat that does not interrupt it. It expires. | i18n `localConversation.sideChat.*`, `composer.sideSlashCommand` "Start a side chat"; cli "start a side conversation" | seen in code |
| Search | Search all chats, projects, images and docs. There is also a find bar inside a chat, diff or browser page. | i18n `codex.chatGptSearch.*`, `codex.threadFindBar.*`; proto `thread/search`, `thread/search/partial`, `thread/searchOccurrences`; .vite `chat-search-worker.js` | seen in code |
| Pin | Pin chats and projects, and reorder the pins. ChatGPT pins have a limit of 10. | i18n `sidebarElectron.pinThread`, `pinnedOrder.saveError`, `chatgptProjectHome.totalPinLimit` | seen in code |
| Archive / unarchive / delete | Archive one chat, a selection, or every chat in a project. Archiving a running chat stops it, and also removes its scheduled tasks. An archive view has filters (project, type local/cloud) and search. Permanent delete also removes subagent and side chats. | i18n `sidebarElectron.archiveProjectThreads.*`, `archivedTasks.*`, `deleteThreadDialog.description`; proto `thread/archive`, `thread/unarchive`, `thread/delete`; cli `codex archive|unarchive|delete <id or name>` | seen in code |
| Archive suggestions | After you archive several chats in a group, the app offers to archive the rest. | i18n `sidebarElectron.archiveSuggestion.scopedDescription` | seen in code |
| Read/unread | Mark a chat read or unread, or mark all read. | i18n `sidebarElectron.markThreadUnread`, `notifications.clearAllUnreads.*`; proto `thread/readState/update`, `thread/readState/changed` | seen in code |
| Compact | Summarize the context to free room. Shows "% full". Also runs automatically. | i18n `composer.compactSlashCommand.descriptionWithUsage`; proto `thread/compact/start`, `thread/compacted` | seen in code |
| Share snapshot | Create a link to a read-only snapshot. Viewers can "Continue in a new chat". | i18n `codex.sharedSnapshot.shareSlashCommand.*`, `codex.sharedSnapshot.*` | seen in code |
| Export | Copy the chat as Markdown, a deeplink, or its path. | i18n `codex.commandDescription.copyConversationMarkdown`, `copyDeeplink`; cli "export the conversation as markdown" | seen in code |
| Temporary chat | A chat that does not appear in history. | i18n `codex.commandDescription.temporaryChat` | seen in code |

## 2. Projects / workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Local projects = folders | Adding a project means adding a local folder (a "workspace root"). Chats are grouped under it. You can rename, pin, remove, reveal in Finder, or set an icon and color. | i18n `sidebarElectron.addGenericWorkspaceRoot`, `removeProject.dialog.description.local`, `projectHoverCard.*`, `codex.projectAppearance.color/icon.*` | seen in code |
| Project hover status | Hovering a project shows its chat count, active, waiting and unread counts. | i18n `sidebarElectron.projectHoverCard.activeCount|waitingCount|unreadCount` | seen in code |
| Projectless chats | Chats outside any project. | i18n `codex.commandDescription.newProjectlessTask`, `composer.chatSlashCommand` "Don't work in a project" | seen in code |
| Remote projects | A project can live on another machine you are connected to. | i18n `sidebarElectron.addRemoteProjectCoachmark.*`, `connectionGroup.*` | seen in code |
| Unified projects (ChatGPT + Codex) | A ChatGPT project can be linked to local folders. Its instructions, sources (files, URLs, Google Drive, Linear, Slack) and memory apply to cloud chats. | i18n `chatgptConversations.projectSettings.localFolders.description`, `chatgptProjectHome.connector.addLinear|addSlack|addDrive`, `chatgptProjectHome.tabs.sources`; gate `codex_unified_projects` | flag-gated |
| Project-only memory | A project can use only its own memory, hidden from outside chats. Shared projects always do this. | i18n `chatgptConversations.projectSettings.memoryProjectOnlyDescription`, `memorySharedImmutable` | seen in code |
| AGENTS.md | The repo file holds instructions for the agent. `/init` writes one. Settings let you edit the per-computer AGENTS.md. `AGENTS.override.md` takes precedence. | i18n `composer.initSlashCommand.description`, `settings.personalization.agents.fileDescription`, `.overrideNotice`; cli "create an AGENTS.md file with instructions for Codex" | seen in code |
| Custom sections | Your own sidebar sections, to group chats and projects however you like. | i18n `sidebarElectron.customSections.dialogSubtitle`; proto `thread/section/changed`, `thread/section/move`; gate `codex-app-server-custom-sections` | flag-gated |
| Sidebar organization | Group by project or by connection, or show one flat list. Filter to All, Chat or Work. Sort by created, updated or manual order. | i18n `sidebarElectron.flatProjectSidebar.*`, `groupByMenu.*`, `sortMenu.*` | seen in code |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Codex memories (per host) | The agent creates memories from chats on each machine and uses them in later chats. You can delete all of them. | i18n `settings.memory.enableMemoriesDescription.host`, `.resetDialogTitle.host`; proto `memory/status`, `memory/reset`; flag `features.memories`; gate string `codex-dream-memory` | seen in code / flag-gated |
| Per-chat memory switches (`/memories`) | Turn on or off whether this chat generates memories. Import memories from ChatGPT. | i18n `composer.memoriesSlashCommand.*`; proto `thread/memoryMode/set`, `thread/memory/read` | seen in code |
| Tool-assisted memory opt-in | Choose whether memories come from chats that used MCP tools or web search. | i18n `settings.memory.allowMemoryGenerationFromToolAssistedTasksDescription` | seen in code |
| Memory in the summary panel | Shows which memories were used. You can delete one, correct it, or ask "Why this memory?" | i18n `chatgptConversations.summaryPanel.sources.memory.*` | seen in code |
| Computer History ("Chronicle") | Optional capture of your activity across apps, summarized into memory. You can clear the last 10 minutes, hour or day, or everything. It suggests skills and automations. | i18n `settings.chronicle.*` (for example `.history.clearHour`, `.createSuggestedAutomation`) | seen in code |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model and effort picker | Pick a model and a reasoning effort (none to high). Keyboard shortcuts cycle the effort. There is a list of recent model combinations. | i18n `codex.commandDescription.composer.openModelPicker`, `.cycleReasoningEffort`, `.openRecentModels`; proto `model/list`; cli `/model` | seen in code |
| Speed tiers | Standard, Fast and Ultrafast. | i18n `codex.commandDescription.composer.toggleFastMode` | seen in code |
| Mid-chat model change | Switching models warns that performance may drop and the context may compact. | i18n `localConversation.modelChanged.warning.line1/2` | seen in code |
| Safety reroute | A request can be routed to another model to reduce cyber-abuse risk. | i18n `localConversation.modelRerouted.*`; proto `model/rerouted` | seen in code |
| Local / OSS models | The CLI can use Ollama or LM Studio as the model provider. | cli `--oss`, `--local-provider <lmstudio|ollama>` | seen in code |
| Gateways (Bedrock, GCP) | Send requests through Amazon Bedrock or GCP with your own credentials. | i18n `settings.gateways.*`; proto `account/bedrock/setup`, `account/gcp/setup` | seen in code |

## 5. Tools: MCP, plugins, skills, web search

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| MCP servers | Add, list, log in to (OAuth) and reload MCP servers. Each server shows a status. A server can ask the user for input (elicitation). MCP apps can render their own UI. | cli `codex mcp list|get|add|remove|login|logout`; i18n `composer.mcpSlashCommand`, `localConversation.mcpToolActivity.*` (722 strings), `mcpServerElicitation`; proto `mcpServerStatus/list`, `mcpServer/oauth/login`, `config/mcpServer/reload`; flag `features.mcp_app_ui` | seen in code |
| Plugins + marketplaces | Install plugins from marketplaces (GitHub repo, Git URL or local folder). A plugin can bundle skills and MCP servers. | cli `codex plugin add|list|marketplace|remove`; i18n `skills.*` "Add plugin marketplace"; proto `plugin/install|list|search|share/*` | seen in code |
| Skills | Browse installed and recommended skills. Use them with `$`/@ mentions. Reload the catalog. | i18n `codex.commandDescription.openSkills`, `forceReloadSkills`, `composer.skillMentionList.*`; proto `skills/list`, `skills/changed`, `skills/config/write` | seen in code |
| Hooks | Lifecycle hooks such as PermissionRequest, PostCompact and Interrupt. A changed hook must be trusted again. | i18n `settings.hooks.event.*`; proto `hooks/list`; cli `--dangerously-bypass-hook-trust`; flag `features.hooks` | seen in code |
| Web search | Live or cached web search tool. | cli `--search`; flags `features.web_search`, `web_search_cached`, `standalone_web_search` | seen in code |
| In-app browser + browser use | Built-in browser with bookmarks and annotations. The agent can drive it. Chrome extension. | i18n `settings.browserUse.*`, `codex.commandDescription.browser.*`; gate `codex_browser_bookmarks`; flag `features.browser_use` | seen in code / flag-gated |
| Computer use | The agent controls Mac apps, with an always-allowed list. "Locked use" works while the Mac is locked. | i18n `settings.computerUse.*`; flag `features.computer_use`; `Resources/cua_node` | seen in code |
| Ambient suggestions | The home page suggests next steps from project files and connected apps. | i18n `settings.agent.ambientSuggestions.rowLabel` | seen in code |

## 6. Agent sessions (deep dive)

### 6a. Where a session runs

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Local | The chat runs on this computer. | i18n `composer.runLocation.local.description` "This chat stays on this computer" | seen in code |
| New worktree | Starts the chat in a fresh git worktree, a separate working copy of the repo. Codex manages it. Cleanup is automatic when you archive. You can choose to "Ask before deleting worktrees" and to auto-delete old worktrees. A recovery snapshot is saved before deletion. | i18n `composer.worktreePrompt.education.benefit.*`, `settings.worktrees.autoCleanup.*`, `.delete.*`; cli `--worktree`; gates `codex_app_worktrees`, `codex-worktree-creation-preference` | seen in code / flag-gated |
| Cloud | Runs in a Codex Cloud environment (a container set up per repo, with a maintenance script). Cloud is "now the default". You can continue on web or mobile, with access to files on a connected computer. | i18n `composer.runLocation.cloud.*`, `composer.runLocation.cloudDefaultNux.description`, `settings.cloudEnvironments.*`; cli `codex cloud exec|list|status|diff|apply`; `codex apply <TASK_ID>` | seen in code |
| Remote host | Runs on another machine over SSH or remote control. Pair a device with a code. | i18n `settings.remoteConnections.*`, `settings.remoteControlConnections.*`; cli `codex remote-control start|stop|pair`, `--remote ws://…`; gate `codex_desktop_quic_ssh`; flags `features.remote_connections`, `features.remote_control` | seen in code / flag-gated |

### 6b. Handoff: move a live chat between places

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Local → worktree | Moves the chat and its changes to a new worktree branch. Rolls back on failure. | i18n `localConversation.moveToWorktree.*` | seen in code |
| Worktree → local | Applies the worktree's changes to your main checkout. Blocks if the checkout has uncommitted changes. | i18n `localConversation.moveToLocal.confirm.localChangesBlocked`, `.error.applySourceStashFailed` | seen in code |
| To another host | Moves the chat's rollout file to another machine and continues there on a new branch. | i18n `localConversation.moveToHostWorktree.*`, `.error.rolloutMissing` | seen in code |
| Handoff guards | Blocks the move while messages are queued or pasted attachments are pending. Shows "Handing off to {destination}" inline. | i18n `localConversation.threadHandoff.*` | seen in code |
| Cloud thread fork | Fork a cloud chat. | gate `codex-app-cloud-thread-fork` | flag-gated |
| Writer conflict | If the chat is open in another app, you are told to close it there or branch the chat. | i18n `localConversation.writerConflict.*` | seen in code |

### 6c. Parallel work and multi-agent

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Subagents panel | Shows active and done subagents, with each one's model, effort and status (working, waiting, done). You can tag agents with @. "Stop all" stops them. | i18n `localConversation.subagentsPanel.*`, `composer.backgroundSubagents.*`, `localConversation.multiAgentAction.agentState.*`; flag `features.multi_agent`, `features.enable_fanout`; cli "switch between this session's subagents" | seen in code / flag-gated |
| Custom agents | @-mention custom agents. | i18n `composer.atMentionList` "Custom agents" | seen in code |
| Many windows and tabs | Open a chat in a new window, use tabs, or split view. | i18n `codex.commandDescription.openThreadInNewWindow`, `newTab`, `stepWorkspaceLayout` | seen in code |
| Prevent sleep | Keeps the Mac awake while agents run. | i18n `settings.general.power.preventSleepWhileRunning.label` | seen in code |

### 6d. Session list, status and "where I left off"

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Priority / Activity view | One sidebar view of chats that are unread, active or awaiting a response. It has a "Nothing needs attention" empty state, "Clear read chats", and "Focus on active chats". | i18n `sidebarElectron.priorityThreads.coachmark.description`, `.focusOnActiveChats`, `.refresh`; `codex.commandDescription.togglePriorityFilter` | seen in code |
| Jump to the next chat needing you | A keyboard shortcut goes to the next chat that is awaiting input or has unread activity. | i18n `codex.commandDescription.nextThreadNeedingAttention` | seen in code |
| Thread status events | The server pushes live status changes (running, waiting, closed). | proto `thread/status/changed`, `thread/loaded/list`, `thread/closed` | seen in code |
| Unreads + Activity feed | Notifications feed with filters and search. | i18n `sidebarElectron.unreads.*`, `codex.activity.*` | seen in code |
| Thread goal (`/goal`) | A saved objective for long-running work. States: pursuing, paused, stalled, achieved, budget- or usage-limited. Shows token progress used/budget. Can resume "when the chat is idle". | i18n `composer.threadGoal.*` (for example `.resumeConfirmation.subtitle`, `.summary.*`, `.tokenProgress`); proto `thread/goal/set|get|clear|updated`; cli "set or view the goal for a long-running task"; flag `features.token_budget` | seen in code |
| Pinned summary panel | A side panel with Goal, Plan, Progress (pending, in progress, done), Outputs, Sources, Subagents and Cloud browser. | i18n `chatgptConversations.summaryPanel.*`; `codex.commandDescription.togglePinnedSummary` | seen in code |
| Plan mode + plan panel | Plan first, then implement. The plan can open in a side panel or be downloaded. | i18n `composer.planSlashCommand.title`, `localConversation.planSummary.*`; proto `turn/plan/updated`, `item/plan/requestImplementation` | seen in code |
| `/status` | Shows the chat ID, context usage and rate limits. | i18n `composer.statusSlashCommand.description` | seen in code |
| Timeline history | Thread timeline. | proto `thread/timeline/list`; gate `codex-app-thread-timeline-history` | flag-gated |
| Agent command center (CLI) | A terminal UI to browse and switch sessions. | cli `codex agents` "Open the agent command center to browse and switch sessions" | seen in code |
| Resume (CLI) | Resume by picker, by `--last`, or by **session name** or UUID. | cli `codex resume [SESSION_ID or name] [--last] [--all]` | seen in code |
| Import from other agents | Import sessions, AGENTS rules and settings from Claude Code and Cursor. Cursor rules become AGENTS.md. Can keep syncing. | i18n `electron.onboarding.welcomeV2.externalAgentImport.provider.claudeCode|cursor`, `.cursorInstructionsTooltip`, `settings.import.autosync.*`; proto `externalAgentConfig/import/readHistories` | seen in code |
| Codex Micro hardware | A six-key "agent keys" pad that shows each chat's state (working, awaiting approval, unread). | i18n `settings.codexMicro.agentKeyPreview.status.*`, `.agentKeys.priorityChats` | seen in code |

### 6e. Automations / scheduling

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Scheduled tasks | Name, prompt, project, model and effort, on a schedule (RRULE weekdays, hourly, one-time). Each run goes to a new chat, or all runs go to one dedicated chat. Successful runs can auto-archive. | i18n `settings.automations.*` (`.destination.newChatEachRun`, `.newDedicatedChat`), `automations.configuration.autoArchive`; sidebar "Scheduled" (`inboxRouteNavLink`) | seen in code |
| Event triggers | Triggers on GitHub PR events, new Slack messages, webhooks, or polling connected apps. These need cloud execution. | i18n `automations.configuration.githubDescription`, `.slackDescription`, `automations.editor.webhook.*`, `automations.polling.description` | seen in code |
| Run notifications | Notify on all runs, failed runs only, or important updates. | i18n `settings.automations.notifications.*` | seen in code |

## 7. Artifacts / previews / file outputs

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Pages, Canvas, Slides, Sheets | Editable artifacts with drawing tools and annotations. | i18n `codex.commandDescription.artifacts.*`, `codex.space.page.*`, `presentationEditor.*`, `spreadsheetEditor.*` | seen in code |
| Visualizations | Inline interactive visual answers. | i18n `codex.visualization.*`; `settings.personalization.visualAnswers.help` | seen in code |
| Sites / previews | Generated sites, and cloud previews. | sidebar `sitesRouteNavLink`; gate `codex_desktop_cloud_previews` | flag-gated |
| Outputs list | The summary panel lists the chat's outputs (Doc, Page, Plan, Slides, Site, image). | i18n `chatgptConversations.summaryPanel.outputs.*` | seen in code |
| Code viewer | File tree, go to definition, find references, blame. | i18n `codex.commandDescription.file.goToDefinition`, `git.toggleBlame` | seen in code |
| Terminal panel | Built-in terminal, plus background terminals. | i18n `codex.commandDescription.toggleTerminal`; proto `thread/backgroundTerminals/clean`; cli "list background terminals" | seen in code |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Files, folders, photos | Attach files or folders (folders only in local chats). Large pasted text becomes an attachment. | i18n `composer.fileAttachment.*`, `codex.commandDescription.composer.addFiles` | seen in code |
| Screenshots / "appshots" | Capture a screen area or an app window into a chat. | i18n `codex.commandDescription.screenshotToCurrentChat`, `composer.captureAppshot` | seen in code |
| @ mentions | Mention files, chats, browser tabs, custom agents and skills. | i18n `composer.atMentionList.*`, `composer.skillMentionList.*` | seen in code |
| Slash commands | /init, /compact, /fork (Branch), /side, /goal, /plan, /model, /reasoning, /memories, /mcp, /status, /rename, /archive, /new, /review, /share, /feedback and more. | i18n `composer.*SlashCommand.*`; cli strings (TUI list) | seen in code |
| Dictation + voice chat | In-app and system-wide dictation, and realtime voice chat. | i18n `composer.dictation.*`, `composer.realtime.*`, `codex.commandDescription.globalDictationHold`; proto `thread/realtime/*` | seen in code |
| PR attachment | Attach a pull request. | i18n `composer.pullRequestAttachment.*` | seen in code |

## 9. Permissions, sandbox, approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Sandbox modes | read-only, workspace-write, or full access. Full access asks for confirmation and spells out files, terminal and internet. | cli `-s read-only|workspace-write|danger-full-access`; i18n `composer.mode.agentMode.fullAccessConfirm.*`, `composer.permissionsDropdown.*` | seen in code |
| Approval policy | Untrusted, on-request, on-failure or never. | i18n `settings.agent.configuration.approval.*`; cli `-a` | seen in code |
| Auto-review | A reviewer model approves or denies risky actions. Use `/approve` to override a denial. | cli `--approve-for-me`; i18n `localConversation.automaticApprovalReview.*`, `composer.autoReviewDenialsSlashCommand`; proto `item/autoApprovalReview/*`, `thread/approveGuardianDeniedAction`; flag `features.guardian_approval` | seen in code / flag-gated |
| Per-request approvals | Approve commands, file changes and permission requests. Remember a decision for the session or permanently. | proto `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`; cli "persisted Codex network access" | seen in code |
| Admin requirements | `requirements.toml` can lock settings. | i18n `composer.permissionsDropdown` "Disabled by requirements.toml" | seen in code |
| Custom rules | Rules of the form "When X wants to…, it should…". | i18n `settings.userRules.*` | seen in code |

## 10. Git, diff, PR, code review

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Changes tab | Live diff with a unified or split view. Revert or reapply, and copy a `git apply` command. | i18n `codex.review.*`, `codex.unifiedDiff.*`; proto `turn/diff/updated` | seen in code |
| Git actions | Commit, push, create branch, draft or ready PR, merge. Commit and PR messages are generated. Settings for branch prefix (`codex/`), commit and PR instructions, force-with-lease. | i18n `localConversation.gitActions.*`, `settings.git.*`, `codex.commandDescription.git.*` | seen in code |
| PR status in the chat | Check results show in the chat. Add PR comments to the chat. | i18n `localConversation.pullRequest.actions.*` | seen in code |
| Code review | `/review` for uncommitted changes or against a base branch. A Code Review page for GitHub PRs, with merge blockers and fixing failed checks. | i18n `composer.reviewMode.*`, `codeReview.*`, `pullRequestDetail.*`; proto `review/start`; cli `codex review`, `codex exec review` | seen in code |

## 11. Project management / task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Plans + progress checklist | A plan per turn, with a progress list (pending, in progress, done) in the summary panel. | proto `turn/plan/updated`, `item/plan/delta`; i18n `chatgptConversations.summaryPanel.progress.*` | seen in code |
| Goals | See 6d. | — | seen in code |
| Linear / Slack / Drive as project sources | These feed project context. They are not a task board. | i18n `chatgptProjectHome.connector.linearDescription` "Add a Linear team or project" | seen in code |
| GitHub / Slack triggers | Automations start from PRs or messages. | i18n `automations.configuration.*` | seen in code |
| No built-in kanban or issue tracker | No string for a task board or issue list was found for Codex. | absence in i18n | inferred |

## 12. Notifications, multi-device, sync, remote

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Desktop notifications | Alerts when a turn completes, needs approval, or asks a question. Custom sound. | i18n `notifications.turnMode.label`, `notifications.permissions.threadDescription`, `notifications.questions.*`, `notifications.sound.*`; `Resources/codex-notification.wav` | seen in code |
| Slack notifications | DMs for shares and access requests. | i18n `settings.notifications.slack.description` | seen in code |
| Web / mobile continuation | Cloud chats continue on web or mobile. Mac push registration. | i18n `composer.runLocation.cloudDefaultNux.description`; gate `codex_app_daily_mac_push_registration`; string `codex-mobile-has-connected-device` | flag-gated |
| Remote control of devices | Control other machines from this one, and be controlled. Device identity uses TPM or keystore. | i18n `settings.remoteConnections.accessOtherDevices.*`, `settings.remoteControlConnections.*` | seen in code |
| Settings sync | Instructions and appearance sync across desktop and web. | i18n `settings.personalization.instructions.syncedDescription`, `settings.appearance` "couldn't sync to other devices" | seen in code |

## 13. Settings and customization

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Custom instructions | Separate instructions for ChatGPT, Codex (cloud) and AGENTS.md (per computer). Personality and tone. | i18n `settings.personalization.instructions.*`, `codex.commandDescription.personalitySettings` | seen in code |
| Appearance | Themes you can import or share, accent color, fonts, contrast. | i18n `settings.general.{variant}…`, `settings.appearance.*` | seen in code |
| Keyboard shortcuts | A full command palette, and rebindable shortcuts. | i18n `codex.commandDescription.*` (~160), `settings.keyboardShortcuts.*` | seen in code |
| Local environments | Per-project setup and toolbar actions (Run, Test, Debug). | i18n `settings.localEnvironments.actions.*` | seen in code |
| Storage | Storage breakdown by folder, and archived-chat cleanup. | i18n `settings.storage.*`, `settings.dataControls.*` | seen in code |
| Feature flags | `codex features list|enable|disable`; `--enable/--disable <FEATURE>`. Profiles. | cli `codex features`, `-p <profile>` | seen in code |
| Pets / Mini overlay | Desktop pet and a floating "Mini" window. | i18n `composer.petOverlaySlashCommand`, `codex.commandDescription.showMiniOverlay` | seen in code |

## Named feature gates seen (Statsig)

`codex_unified_projects`, `codex_app_worktrees`, `codex-worktree-creation-preference`, `codex-app-server-custom-sections`, `codex-app-server-queued-follow-ups`, `codex-app-cca-queued-follow-ups`, `codex-app-cca-worktrees`, `codex-app-cloud-thread-fork`, `codex-app-cloud-custom-instructions`, `codex-unified-custom-instructions`, `codex-app-thread-timeline-history`, `codex-app-bounded-cloud-history`, `codex-app-synced-skill-import`, `codex_desktop_cloud_previews`, `codex_desktop_quic_ssh`, `codex_browser_bookmarks`, `codex_cloud_artifact_tools`, `codex_cloud_add_user_message`, `codex_app_daily_mac_push_registration`, `codex_rollout_desktop_global_state_sqlite`, `codex_desktop_secret_auth_storage`, `codex-app-daybreak-access`, `codex-airpods-mute`.

## IPC (Electron main ↔ renderer)

The renderer talks to the main process through a small set of `codex_desktop:*` channels, for example `message-from-view`, `message-for-view`, `connect-app-server-manager`, `connect-git-worker`, `get-initial-sidebar-bootstrap` and `check-for-updates`. Almost all features go over the app-server JSON-RPC protocol, not through separate IPC channels.

## What matters most for Warpcore

1. **"Where did I leave off" is solved with views, not names.** The Priority/Activity view shows unread, active and waiting chats. A shortcut jumps to the next chat that needs you. Project hover cards show active, waiting and unread counts. Goal and Plan/Progress sit in a pinned summary panel.
2. **Titles are auto-generated** by a small model with a length cap. They are easy to rename. In the CLI, a session can be resumed by name.
3. **Cleanup is built in.** Archive one chat, a selection, or a whole project. After a few archives the app offers to archive the rest. Worktrees are deleted automatically, with a recovery snapshot.
4. **Long-running context = Goal + compaction + memory.** A goal persists, can pause and resume, and tracks a token budget. Context auto-compacts. Memory can be project-only.
5. **Handoff** moves a live chat between local, worktree, another host and cloud.
