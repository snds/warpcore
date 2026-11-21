# Cursor: AI agent and chat feature inventory (static analysis)

- **App:** /Applications/Cursor.app, version **3.30.14**, commit `5f54c817`, built 2026-11-13 (from `product.json`).
- **Method:** static only; Cursor was never launched. REA v6.7.0 `analyze-javascript-application` ran on `extensions/cursor-agent-host` (`dist/main.js`: 827 modules, 112 endpoints, 3 native addons). REA's graph mostly shows structure: sandbox path lists and HTTP headers such as `mcp-session-id` and `x-cursor-server-region`. So most feature evidence comes from targeted string and protobuf extraction over the bundles. Raw outputs are in `scratchpad/rea/cursor/`: `ids-all.txt`, `services.txt`, `ui-strings.txt` and `agent-host.json`.
- **Key files.** Paths are relative to `Contents/Resources/app/`.
  - **G** = `out/vs/workbench/workbench.glass.main.js` (47.9 MB). This is the **"Glass" Agents Window**, the agent-first app that sits beside the editor.
  - **W** = `out/vs/workbench/workbench.desktop.main.js` (39.4 MB), the classic editor workbench with the Composer/Chat pane.
  - **Ext** = `extensions/cursor-*`: agent-host, agent-exec, agent-worker, mcp, browser-automation, computer-use, retrieval, shadow-workspace, resolver, deeplink, ndjson-ingest, worktree-textmate.
- **Naming in code:**
  - "composer" = an agent chat.
  - "backgroundComposer" / "BC" = a cloud agent.
  - "glass" = the Agents Window.
  - The `agent.v1.*` protobufs are the local agent host. The `aiserver.v1.*` protobufs are the Cursor backend.
- **Confidence legend:**
  - **seen**: the UI string, command or RPC exists in code.
  - **flag**: seen, but behind a named feature flag or an experiment.
  - **inferred**: the purpose is deduced from names only.

---

## 1. Conversations

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| New chat / new agent | Start a fresh agent chat, optionally with a chosen model or keeping the pane | `composer.newAgentChat`, `glass.newAgent`, `glass.newAgentWithModel`, `glass.newAgentKeepPaneFromKeyboard` (G) | seen |
| Chat tabs | Several chats open as tabs; next/previous; jump to tabs 1–9 | `composer.createNewComposerTab`, `composer.nextChatTab`, `glass.goToTab1..9`, `glass.nextAgent` (G) | seen |
| Rename chat | Manual rename | `composer.renameChat`, "Rename Chat"; `AgentHostService.SetSessionTitle` (G) | seen |
| Auto-naming | Server names the agent from the first user message, and only if no name is set yet | `agent.v1.AgentService.NameAgent` (fields `user_message`, `only_set_name_if_empty`); `AiService.GetChatTitle`; `composer.updateTitle`; telemetry `glass.agent-rename-refused`, flag `local_dropped_bad_title` | seen |
| Transcript overview | Model-written overview of a whole transcript | `AgentService.CreateTranscriptOverview` (`formatted_conversation` → `overview`) | seen (use in UI inferred) |
| Fork / duplicate | Fork a chat (including shared chats); duplicate; "fork and submit the current prompt" | `composer.duplicateChat`, `composer.forkSharedChat`, "Fork this chat and submit the current prompt", `AgentHostService.ForkSession`, `BackgroundComposerService.ForkBackgroundComposer` | seen |
| Checkpoints / restore | Restore files to a message's checkpoint; "Discard all changes up to this checkpoint?" | `composer.checkout_to_message`, `AgentHostService.RestoreFileCheckpoints`, "Agent checkpoints", "File checkpoints" | seen |
| Edit / resend queued messages | Queue follow-ups while the agent works; edit, reorder, steer or interrupt | `composer.queue.steer`, `composer.queue.interrupt`, `composer.queue.moveToNewChat`, `AgentHostService.EditQueuedTurn`/`ReorderQueuedTurns`/`CancelQueuedTurn`; settings "Choose the default behavior of messages sent while Agent is working" | seen |
| Reply to message / copy / export | Reply to a specific message; copy; export as Markdown | `composer.reply_to_message`, `composer.copy_message`, `composer.exportChatAsMd` | seen |
| Find in chat | In-conversation find | `composer.find.*`, `glass.chat_find.opened` | seen |
| Conversation search (global) | Full-text index across all conversations, including cloud ones, with corruption recovery | `glass.conversation_search.*` (index, `search_ms`, `result_selected`), `composer.conversationSearchIndexing` | seen |
| Agent can search past chats | Tool lets the agent search conversations and read another agent's transcript | `agent.v1.SearchConversationsToolCall` (`objective`), `ReadAgentTranscriptToolCall` | seen |
| Conversation minimap | Turn-by-turn minimap for jumping within a long chat | `glass.conversation_minimap.toggled`, `.turn_selected` | seen |
| Unread jump pill | Pill that jumps to unread messages above or below | `glass.unread_jump_pill.action` | seen |
| Pin / archive / unread | Pin agents (max ≈75), archive, unarchive, mark unread, "Archive Prior Chats", "Archive All Below" | `AgentHostService.SetSessionPinned/Archived/Unread`, `glass.agents.pin_toggled`, `glass.pin-agent-limit-reached`, "Archive all chats older than this one" | seen (limit inferred from constant) |
| Delete old chats | Bulk-delete chats older than N days (default 30) | `glass.deleteOldChats`, prompt "Delete chats older than how many days?" | seen |
| Summarize / long context | Manual or automatic summarization; "Start New Thread With Summary" when a chat gets too long | `composer.manual_summarization`, `ConversationSummary`, `ConversationSummaryArchive`, error `CONVERSATION_TOO_LONG` | seen |
| Response comparison | Compare two responses and pick one (best-of-N) | `agent.response_comparison.presented/selected`, `best_of_n_group_id` | seen |
| Share chat | Share a chat by URL; others can fork it | `composer.shareChat`, `composer.sharedChatUrlHandler`, `BackgroundComposerService.CreateAgentShare` | seen |
| Import Claude Code chats | Import Claude Code conversations, read-only, with sync | "Import Claude Code Conversations", `glass.claude_code_import.*`, `glass.claudeCodeSessionRegistry.v1`, "Claude Code threads cannot accept messages." | seen |
| Feedback | Thumbs up or down per message or agent | `ReportAgentMessageFeedback`, `agent.feedback_popup.*` | seen |

## 2. Projects and workspaces (rules, context, indexing, docs)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Projects (new, major)** | "AI teammates" that "take on whole initiatives, remember everything and keep every agent, task and PR in one place". One **coordinator** chat delegates to **workers** (subagents or cloud agents). | UI strings in G; `glass.projects.*` (≈55 events); flags `glass_project_creation`, `glass_projects_nux_2026_11` | flag |
| Create, rename or archive a project | Create Project flow (repo or repoless), icon/appearance, archive | `glass.createProject`, `glass.projects.create_*`, `.renamed`, `.archive_toggled`, `UpdateProjectAppearance/Avatar` | flag |
| Move a chat into a project | "Move this chat into a project. The chat moves in with its full history." | `glass.projects.agent_added`, `ReparentBackgroundComposer`, `convert_to_project` | flag |
| Project suggestion / staged projects | Backend groups existing chats into suggested ("staged") projects to promote or dismiss | `SuggestProjectForChat` (`title`, `branch`, `repo_url`, `last_active_at_ms`), `SeedStagedProjects`, `ListStagedProjects`, `glass.staged_projects.*` | flag |
| Project notes | Shared `notes.md` per project, with a notes page, filters, manual status and a PR-stack pill | "Project notes", "Open Project Notes Page", flags `glass_project_notes_document`, `_filters`, `_manual_status`; `agent_shared_notes_folder` | flag |
| Project library / files / apps / PRs | Tabs for project files, artifacts, apps and PRs | "Project artifacts", "Project apps", flags `glass_project_library_v2`, `glass_project_prs_page`, `glass_projects_pr_index` | flag |
| Project sharing | Invite teammates or share a link; each member gets their own coordinator chat with shared tasks and context | `InviteToProject`, `GetProjectShareLink`, `JoinProject`, "People who join this project get their own copy of the project coordinator…" | flag |
| Project ↔ Slack | Chat with a project from Slack; teammates @-mention it | `InstallProjectSlackApp`, `SetProjectSlackPublicJoin`, "Chat with this Project on Slack"; goal kind `KIND_PROJECT_SLACK` | flag |
| Project "updates" | Start or stop proactive project updates (the agent reports progress) | `agent.v1.StartProjectUpdatesToolCall`/`StopProjectUpdatesToolCall`, "Start Project updates" | flag |
| Project hero / nudges | Nudges to start in a project: "Start in a project to keep tasks and PRs organized in one place." | `glass.projectsNudge.*`, `glass_new_chat_project_nudge` | flag |
| Last active project | Opens the app to the last active project | `glass.last_active_project.cold_open_decision`, flag `glass_last_active_project_redirect` | flag |
| Rules | Project, User and Team rules; rule types Always / file-glob / Agent-fetched ("Apply Intelligently") / manual; team rules come from the dashboard; create a rule from a selection | `agent.v1.CursorRule`, `CursorRuleType{Global,FileGlobs,AgentFetched,ManuallyAttached}`, `CURSOR_RULE_SOURCE_TEAM/USER`, `cursor.createRuleFromSelection`, `cursor.rules.convertLegacyAgentAppliedRules` | seen |
| Import configs from other tools | Reads Claude project `settings.json`/hooks and "agent configs from other tools" | "Claude project settings.json", "Loaded Claude project hooks", "Automatically import agent configs from other tools" | seen |
| Codebase indexing | Semantic index, local grep index, PR-history index, git graph | ext `cursor-retrieval`; `RepositoryService`, `GitIndexService`, `SearchPRHistory`; "Automatically index repositories locally to speed up Grep searches" | seen |
| Docs | Crawl and index external docs for @Docs | `UploadService.UploadDocumentation`, `RescrapeDocs`, `AiService.DocumentationQuery` | seen |
| Multi-root workspaces | Group the sidebar by Workspace, Repository or Environment | "Group by Workspace/Repository/Environment" (G `use-sidebar-customize-commands`) | seen |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Memories (per user and repo) | Knowledge-base entries with title, content and git origin; add, list, update, remove | `aiserver.v1.KnowledgeBaseAdd/List/Update/Remove`, `KnowledgeBaseParams.knowledge_to_store`, "Memories", "User Generated Memory" | seen |
| Auto-generated memories | Backend decides after a turn whether to save a memory | `AiService.PotentiallyGenerateMemory` → `saved_memory`; `ISuggestMemories` | seen |
| Memory storage note | "Agent memories are stored on Cursor's servers…" | UI string (G) | seen |
| Project memory | A project's memory, docs and PRs are shared with all members; "Each Project learns from you and gets smarter over time" | UI strings; `glass_project_*` | flag |
| Automation memory | Each automation has its own persisted memory (`memoryEnabled`) | `AutomationsService.ListAutomationMemories`/`Get`/`Update`/`DeleteAutomationMemory` | seen |
| Bot memories → team | Promote a personal bot's memories to the team | `listGrokBotUserBotMemories`, `promoteGrokBotMemoriesToTeam` | flag/inferred |
| Chat history as context | Agent can search and read past conversations and transcripts | `SearchConversationsToolCall`, `ReadAgentTranscriptToolCall`, `ConversationHistory*` types | seen |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Choose a model; cycle model or parameter; choose which models appear | `composer.cycleModel`, `composer.cycleModelParameter`, "Choose which models appear in the model picker", `cursor.modelCatalog.v1` | seen |
| Auto | "Choose a model or use the cost- and availability-aware default" | `ReportAutoRoutingResultFeedback`, "Error checking if Auto model is selected" | seen |
| MAX mode | Bigger context and more tool calls; required for cloud agents | `composer.maxMode`, "Enable MAX Mode", "Max mode is required for cloud agents." | seen |
| Thinking / effort | Toggle thinking; per-model effort; "Coordinator effort" for projects | `composer.thinking_toggled`, `composer.effortFirstModelPickerAssignment`, `AgentHostModelParameter` | seen |
| Subagent / Explore models | Separate model for subagents and the Explore subagent | `cursor.composer.subagentModel`, "Explore Subagent Model" | seen |
| BYO keys / gateway | OpenAI, Azure, Google and Anthropic keys; custom local LLM gateway | "OpenAI API Key", "Configure the local agent LLM gateway base URL and API key" | seen |
| Private inference | Local or private inference runtime | ext `cursor-local-agent-runtime`, `PrivateInferenceService`, `cursor.modelCatalog.privateInference.v1` | flag |

## 5. Tools: MCP, extensions, commands, hooks, skills, plugins

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| MCP | stdio/HTTP servers, tools, resources, OAuth, elicitation, MCP Apps widgets; account-level ("cloud") MCP servers synced across machines | ext `cursor-mcp`; `McpToolCall`, `ListMcpResourcesToolCall`, `McpAuthToolCall`, `McpElicitationResponse`, `composer.mcpAppWidgets`, `MCPRegistryService`, `glass.cloudMcpServers.` | seen |
| MCP tool groups / policy | Allow or block groups of MCP tools | `AgentHostMcpToolGroupPolicy`, `McpPolicyBlockedReason` | seen |
| Hooks | Events: `beforeSubmitPrompt`, `beforeShellExecution`/`after…`, `beforeMCPExecution`/`after…`, `beforeReadFile`, `afterFileEdit`, `afterAgentResponse`, `afterAgentThought`, `preToolUse`, `postToolUse`, `postToolUseFailure`, `sessionStart`/`End`, `subagentStart`/`Stop`, `preCompact`, `stop`, Tab hooks; project, user and Claude-compatible `hooks.json` | strings in G; `AgentHostService.ListHookRuns`, `HooksConfigInfo`, "Project hooks.json" | seen |
| Skills | Agent Skills with a skill store, publish/unpublish, `/` to invoke | `cursor.skillStore.*`, `cursor.publishSkill.*`, `AgentHostService.ListSkills`, "Plan, Build, / for skills, @ for context" | seen |
| Custom subagents | User-defined subagents (name, tools, model, prompt, permission mode, background) | `agent.v1.CustomSubagent`, "New subagent", "Help me create this subagent for Cursor:" | seen |
| Plugins / marketplace | Bundle rules, skills, subagents, commands, MCP servers and hooks; team marketplace | "Plugins bundle rules, skills, subagents, commands, MCP servers, and hooks…", `cursor.plugins.installedIds` | seen |
| Slash commands | Custom commands with usage ranking | `cursor.slashUsage.v1`, `cursor.slashTeamRanking.v1`, `glass.repoSlashInventory.` | seen |
| Built-in tools | read, edit, grep, glob, ls, shell (+background, stdin), web search/fetch, X search, image and video generation, lints, semantic search, blame, canvas read/write, ask-question, switch mode, reflect, report bug | `agent.v1.*ToolCall` list (see `ids-all.txt`) | seen |
| Browser and computer use | Built-in browser tab driven via CDP (navigate, screenshot, console, network, device emulation); macOS computer use | ext `cursor-browser-automation`, `cursor-computer-use`; `cursor.browserView.*`, `ComputerUseToolCall` | seen |
| Debug log ingest | Local HTTP server that writes NDJSON logs to `.cursor/debug.log` for debug mode | ext `cursor-ndjson-ingest` | seen |

## 6. Agent sessions: tabs, cloud, parallel, worktrees, list, naming, resume, handoff (deep dive)

### 6a. Session model (local agent host)
| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Out-of-window agent host daemon | Agents run in a separate host or daemon, so they survive window reloads; session storage moves to the host | ext `cursor-agent-host` (setting `cursorAgentHost.experimentalHostOwnedSessionStorage`), `AgentHostService.GetDaemonInfo`/`ShutdownDaemon` | seen/flag |
| Session catalog API | Create, fork, list, watch, attach or delete sessions; watch turns, background work and interactions | `agent.v1.AgentHostService`: `CreateSession`, `ForkSession`, `ListSessions`, `WatchSessions`, `AttachSession`, `WatchSessionBackgroundWork`, `WatchTurns`, `InterruptTurn` | seen |
| Session list filters | List by workspace, parent, `active_only`, `include_archived`, pagination by `updated_before` | `ListSessions` request fields (`workspace_paths_filter`, `active_only`, `include_archived`, `parent_session_id`) | seen |
| Owning project link | Each session can belong to a project | `AgentHostOwningProject{project_agent_id, project_name}` | seen |
| Auto-resume after restart | "Automatically resume working on agents and their subagents after a reload or restart" | `glass.autoContinueInterruptedAgentsContribution` | seen |
| Legacy chat migration | Old composer chats migrate into the host store | `cursorAgentHost.developer.migrateLegacyChats`, `agent.migration.*`, `AgentHostService.MigrateSessions` | seen |

### 6b. Agents Window (Glass) list and layout
| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Agents Window | Separate agent-first window, optionally opened on startup, plus "Open in IDE"; IDE↔agent "unification" can merge it into the editor sidebar | `cursor.openGlassModeWindow`, "Open Agents Window on Startup", `glass.openIde`, `cursor.agentIdeUnification.*` | seen/flag |
| Sidebar grouping | Group by **Workspace / Repository / Updated / Status / Environment / Source** | `FL_` array in `use-sidebar-customize-commands.react.js` (G) | seen |
| Status in the list | Running, Completed, "Completed, unread", "Needs attention"; filter agents; status filters | strings "Needs attention", "Completed, unread", "Show status filters", "Filter agents" | seen |
| Pinned and projects sections | Pinned agents; project sections in the sidebar | `glass.agents.pin_toggled`, flag `glass_sidebar_project_sections` | seen/flag |
| Agent appearance | Per-agent color or icon; per-project bot "look" and avatar | `glass.agents.appearance_changed`, `glass.projects.bot_look_changed`, flag `glass_project_bot_avatars` | flag |
| Tiles / panes | Several agent panes side by side, with focus next or previous tile; project pane layouts | `glass.focusNextTile`, `glass.agentConversationPanes.`, `glass.projects.pane_layout_changed` | seen |
| Side chats | Ask a side question without derailing the main thread (one level only; limit per agent); local and cloud | "New Side Chat", "Cannot create a side chat inside a side chat", `StartSideChatBackgroundComposer`, `ProjectSideChatDetails` | seen |
| Subagent preview tray | Peek at running subagents | `glass.openSubagentPreviewInAgentsTray` | seen |
| Deep links | Copy a deep link to an agent; open agents by id | `glass.copy-agent-deeplink`, `glass.openAgentById`, ext `cursor-deeplink` | seen |
| Main bot ("Your always-on teammate") | A persistent personal agent with its own conversation, model picker and tasks panel | `glass.mainBot.*`, `EnsureMainBot`, flags `glass_enable_main_bot`, `glass_main_bot_chat`, `glass_main_bot_rhs_tasks`; goal kind `KIND_MAIN_BOT` | flag/inferred |

### 6c. Parallel, cloud and handoff
| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Cloud (background) agents | Agents in isolated VMs with a repo clone; pause, wake, archive, followups; PR creation | `aiserver.v1.BackgroundComposerService` (≈200 methods), `backgroundComposer*.js`, "Cloud agents run in isolated, secure VMs…" | seen |
| Pending followups queue (cloud) | Queue, edit, reorder or "submit now" followups for cloud agents | `ListPendingFollowups`, `ReorderPendingFollowup`, `SubmitPendingFollowupNow` | seen |
| Local → cloud handoff | "Send to cloud" moves a running local chat to the cloud | `composer.send_to_cloud.*`, `composer.cloud_handoff.*`, "Starting cloud handoff" | seen |
| Cloud → local / worktree | Pull a cloud agent into a local worktree | flags `cloud_to_worktree`, `glass_cloud_to_worktree`, `local_to_worktree` | flag |
| IDE ↔ Agents Window handoff | Hand the workspace between windows | `glass.applyIdeWorkspaceHandoff` | seen |
| Worktrees | Cursor-managed git worktrees per agent: create, open terminal or window, copy path; auto-cleanup (max count 25, size cap in GB, interval 6 h); LSP in worktrees | `cursor.worktreeMaxCount`, `cursor.worktreesGlobalMaxSizeGb`, `cursor.worktreeCleanupIntervalHours`, `composer.openTerminalInWorktree`, "Enable LSPs for Worktrees" | seen |
| Multitask mode | Mode that orchestrates several subagents in parallel ("Build in Parallel", "Build Plan in Parallel") | `AGENT_MODE_MULTITASK`, `cursor.openGlassAndChangeToMultitask`, "Orchestrate multiple subagents in parallel" | seen |
| Subagents | Typed subagents (Explore, Bash/Shell, Browser Use, Computer Use, Debug, Media Review, Watch Video, VM setup, Cursor Guide, Custom); local or cloud; background; resume or fork | `SubagentType*`, `SubagentPersistedState` (todos, plan, summary, branch), `CloudSubagentReference`, `AgentHostLocalSubagentLimits` | seen |
| Agent-to-agent messaging | Agents create, stop, message and get status of other agents (with tracked-task keys) | `CreateAgentToolCall`, `SendToAgentToolCall`, `GetAgentStatusToolCall`, `StopAgentToolCall`, `SendMessageToolCall` | seen |
| Remote Control | Control desktop agents from phone or other devices; pairing; keep-awake; convert a local agent to remote-controlled | `RemoteAgentHostPresenceService` (pair/approve/revoke controllers), `glass.remoteControl.openPairing`, "Allow agents on this computer to be controlled remotely from mobile" | seen |
| Self-hosted / private workers | Run cloud-style agents on your own machines or worker pools | `ListPrivateWorkers`, `RegisterPrivateWorkerPool`, "Enable local self-hosted workers" | flag |
| System-pressure guard | Warn about or kill heavy agent processes | `cursor.agentSystemPressure.*`, `glass.agent-heavy-load-process-killed` | seen |

**Notes for Sean's pains:**
- **Too many sessions:**
  - pin (cap about 75), archive, "Archive Prior Chats"/"Archive All Below", delete chats older than N days
  - group by status, updated, workspace and more
  - projects that absorb chats, and server-suggested "staged projects"
- **Erratic names:** names come from the first message (`NameAgent`, `only_set_name_if_empty`), with a "bad title dropped" safeguard. Renames are manual. There is no evidence of auto-renaming as the task drifts.
- **Where did I leave off:** "Completed, unread", "Needs attention", unread jump pill, conversation minimap, auto-resume after restart, last-active-project cold open, transcript overview, `GetTurnSummaryBackgroundComposer` for cloud agents.

## 7. Artifacts, previews and browser

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Canvas | Agent-written canvases (a "Cursor Pages" skill) with inline preview, sharing and diagnostics | `WriteCanvasToolCall`, `ReadCanvasToolCall`, `cursor.canvas.openVisibleInlinePreview`, "Canvas sharing", `~/.cursor/skills-cursor/.kits/cursor-pages/canvas` | seen |
| Browser tab | Built-in browser: auto-opens localhost links, responsive mode, find, lock | `cursor.browserView.*`, `glass.browser.responsive_design_mode`, "Automatically open localhost links in the Browser Tab" | seen |
| Design mode | Annotate the live UI and send notes to the agent | `glass.toggleDesignMode`, `glass.design_mode.annotation_committed`, "Annotation queue" | seen |
| App publish / deploy | Publish an agent-built app (Cursor hosting, Vercel) with secrets and access lists | `AppPublishService` (`PublishApp`, `ProposeAgentPublish`, `SetAppSecrets`), `glass.vercel_publish_pill_*`, `glass.deploy_*` | flag |
| Cloud agent artifacts | List, share or stream files made by a cloud agent; agent store | `ListBackgroundComposerArtifacts`, `ShareBackgroundComposerArtifact`, `AgentStoreService` | seen |
| Visualizations | Export a chat diagram or chart as PNG | `cursor.visualization.copyPng/savePng/attachPng` | seen |
| Cloud desktop | Open a cloud VM's desktop or browser | `OpenUrlInMachineDesktopBrowser`, `DesktopLease` | seen |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| @ context | Files, symbols, folders, docs, PRs, project items; "Add context: specs, files, designs, and threads" | `composer.openAddContextMenu`, `composer.addfilestocomposer`, "Add Project Item to Chat", `cursor.mentionLinkToolbar` | seen |
| Images / screenshots | Paste or attach images; area screenshot with drawing; videos and documents (cloud limits apply) | `composer.image_picker.clicked`, "Capture Area Screenshot", "Draw on screenshot region", `glass.cloud-non-image-attachment-rejected` | seen |
| Voice dictation | Speech to text in the composer, with custom "submit words" | `composer.toggleVoiceDictation`, "Custom words that submit a voice prompt" | seen |
| Realtime voice chat | Two-way voice call with an agent (voice, speed, language); can switch the call between project workers | `cursor.realtimeVoice.voiceChat`, `glass.realtimeVoiceAgentMove`, flag `glass_realtime_voice`, goal kind `KIND_VOICE_CALL` | flag |
| Slash commands | `/` for skills and commands; `/review` | "Plan, Build, / for skills, @ for context", `composer.review_command.submitted` | seen |
| Prompt quality / autocomplete | Prompt autocomplete; prompt-quality view | `composer.autocomplete.heuristic.*`, `composer.openPromptQuality` | seen |
| Empty-state starters | Quick-start pills, recommended actions, onboarding checklist | `glass.empty_state.*`, `RecommendedActionsService`, `OnboardingChecklistService` | seen |

## 9. Permissions, sandbox, auto-run

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Approval modes | Unrestricted ("Run Everything") / Allowlist / Ask every time | `AgentExecApprovalMode{UNRESTRICTED,ALLOWLIST,ASK_EVERY_TIME}`, "Enable Run Everything for this agent" | seen |
| Auto-review classifier | A model classifies each action as safe and auto-runs it, using the sandbox when possible | "Automatically run operations that Auto-review classifies as safe…", `AiService.ClassifyAgentAutoReview`, `SmartModeClassifier*` | seen |
| Sandbox | Workspace read-write or read-only, or none; read boundary system or workspace; per-workspace `sandbox.json` network allow/deny | `SandboxPolicy.Type`, `READ_BOUNDARY_MODE_*`, "Edit allowed/denied domains in sandbox.json in your workspace" | seen |
| Allowlists | Command, MCP, fetch-domain and browser-origin allowlists | "Command Allowlist", "Edit Fetch Domain Allowlist", `cursor.browserOriginAllowlist.*`, `composer.approvePendingShellToolDecisionAllowlist` | seen |
| Mode switching consent | Agent may switch to Plan or Debug without asking (falls back after 15 s) | "Allow agent to switch to modes like Plan or Debug without asking…" | seen |
| Admin locks | Network or browser automation locked by admin; team permissions file | "Network access is locked by your admin", `dashboard_terminal_allowlist_overridden_by_permissions_file` | seen |
| 1Password for cloud | Cloud agents ask for credentials via 1Password, with approve or deny | `SandBoxService.ApproveOnePasswordCredentialRequest` | flag |

## 10. Git, diff, PR and code review

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Inline diffs / Review Changes | Accept or reject per file or hunk; changed-files drawer; review editor | `composer.accept_all`, `composer.reject_all`, "Review Changes Editor", `composer.toggled_changed_files_drawer` | seen |
| Commit / push / PR from chat | Commit, push, create a branch and open a PR; generate commit messages | "Commit, push, and open a pull request for", `cursor.generateGitCommitMessage`, `MakePRBackgroundComposer` | seen |
| PR tab in app | Full PR view: diff, checks, commits, timeline, review threads (reply or resolve), merge, auto-merge, merge queue, edit title | `aiserver.v1.SCMService` (`MergePullRequest`, `EnablePullRequestAutoMerge`, `RemovePullRequestFromMergeQueue`), `glass.pr_tab.*` | seen |
| Bugbot | AI PR reviewer; run on the editor or on commit; "Fix Bugbot Findings" with Agent; autofix modes and severity filter | `cursor.runEditorBugbot`, `cursor.openBugbotPane`, `cursor.enableAutoReviewOnCommit`, `BugbotService`, flags `bugbot_autofix_mode`, `bugbot_autofix_severity_filter` | seen |
| Local review | `/review`, `StreamReview`, slow review, code tour of a PR | `ReviewService.StreamReview/StreamSlowReview/StreamCodeTour`, `GetPrCodeTourToolCall` | seen |
| Babysit PR | A cloud agent watches a PR (CI and reviews) and fixes problems | "Babysit PR", `SelectedAgenticGitActionBabysitPrInCloudParams` | seen |
| CI investigation | A subagent records CI failure findings | `RecordCiInvestigationFindingsToolCall`, `glass.ci-investigation-failed` | seen |
| Conflict resolution | Resolve merge conflicts in chat | `composer.resolveConflictInChat`, `composer.resolveAllConflictsInChat` | seen |
| Origin (Cursor git hosting) | Cursor-hosted git remote mirrored with GitHub | "Choose whether pull requests are created on GitHub or Origin…", `glass.origin_sync.*` | flag |

## 11. Project management and task tracking (deep dive)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Todos (per chat)** | Agent keeps a structured to-do list: pending, in progress, completed or cancelled, with **dependencies**; merge updates | `agent.v1.TodoItem{id,content,status,dependencies}`, `TODO_STATUS_*`, `UpdateTodosToolCall`, `ReadTodosToolCall` | seen |
| **Plan mode** | Mode that writes an editable markdown plan file; Approve / Adjust / Build / "Build Plan in Parallel"; plan registry; plans moved to the home dir | `AGENT_MODE_PLAN`, `CreatePlanToolCall`, `ConversationPlan`, `composer.acceptPlan`, `composer.planRegistry`, `composer.plan_mode.*`, "Markdown Plan Editor" | seen |
| Execute plan via subagents | "Execute the plan across parallel subagents." | `ExecutePlanAction`, `ExecutePlanInfo`, flag `glass_plan_execution` | flag |
| **Goals** | Long-running objective the agent keeps pursuing across turns (auto-continuation); pause, resume, edit or clear | `GoalState{objective,status,continuation_count,active_duration_ms}`, `CreateGoalToolCall`, `UpdateGoalToolCall`, `AgentHostService.PauseGoal/ResumeGoal`, flag `agent_goal_continuation` | flag |
| **Tracked tasks (project board)** | A project-level task tracker: key, title, custom statuses with categories and colors, owner (a person or an agent session), parent/subtasks, tags, links (agent, PR, doc, URL), internal notes, versioning with conflict detection | `TrackedTaskView`, `NewTrackedTask`, `TrackedTaskStatusView`, `TrackedTaskConflict`; tools `Create/Update/Delete/ListTrackedTasks`, `UpdateTrackedTaskStatuses`, `UpdateTrackedTaskTags`; RPCs `GetProjectTrackedTasks`, `MutateProjectTrackedTasks` | flag |
| Auto status rollup | "Status from its subtasks", "Status from merged PRs" | UI strings (G) | flag |
| Board / list views | Project board, TaskList/TaskBoard, project views, project database (YAML, v1 schema, 256 KiB cap) | "Project board", "A group or column must be rendered inside its TaskList or TaskBoard", "Project database must declare version 1" | flag |
| Notes → tasks migration | Migrate `notes.md` tasks into tracked tasks | "Migrate to Tracked Tasks", `MigrateProjectTrackedTasks`, flag `glass_projects_migrate_db_tasks` | flag |
| Coordinator delegates tasks to workers | Route a task to a named worker; workers link back to tasks; get agent status by task keys | "Optional Project worker spoken name or id to route this task to directly", `GetAgentStatus` → `tracked_task_keys`, `CreateProjectWorker` | flag |
| Long-horizon "grind" | Planning and execution phases for long jobs | `StartGrindPlanningToolCall`, `StartGrindExecutionToolCall` | flag/inferred |
| AI Project planner (older) | Clarify → plan → breakdown → steps with feedback | `aiserver.v1.AiProjectService` (`AiProjectClarification`, `AiProjectPlan`, `AiProjectBreakdown`, `AiProjectStep`) | seen (possibly legacy) |
| Automations | Cloud agents on a schedule or on triggers (GitHub, Slack, Linear events, timers); templates; run history; test runs; per-automation memory; can belong to a project | `AutomationsService`, "A subscribed Linear event was received", "A scheduled timer fired", `SetAutomationProject`, `glass.automations.*` | seen |
| Event pipelines | Schedules, backfills, event subscriptions behind automations | `RelayService` (`CreateSchedule`, `CreateSubscription`, `EmitEvents`) | inferred |
| Integrations | Slack (agents, project chat), GitHub/GitLab, Linear (followup streaming, events), Jira/Teams (mentioned), Sentry (automations), Notion (marketing string), Datadog (open request) | `StartSlackStreamingForFollowup`, `StartLinearStreamingForFollowup`, `GetSentryAuthUrl`, "Bring teammates into the same agents from Slack, Teams, Jira, Linear and GitHub" | seen (Jira/Teams inferred) |
| Built-in team bots | Security bot, change monitor, debug bot, "full self-driving" suggestions | `GetSecuritybotResolutionStats`, `GetChangeMonitorTeamSettings`, `FullSelfDrivingService` | flag |

## 12. Notifications, multi-device, web/mobile, sync

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| System notifications | Notify when an agent completes or needs attention; accept or reject from the notification | "Show system notifications when Agent completes or needs attention", `composer.notifications.completed/cloudCompleted/pendingAction`, `composer.acceptPendingFromNotification` | seen |
| Chimes | Completion chime, custom sound; status chimes (task sent, result, decision needed, error) | `cursor.composer.shouldChimeAfterChatFinishes`, `customChimeSoundPath`, "Status Chimes" | seen |
| Mobile app + push + Live Activities | iOS app; push tokens; iOS Live Activities for agents | `RegisterPushNotificationToken`, `SyncLiveActivity`, `glass.account_menu_ios_download_clicked`, "Continue on phone" | seen |
| Remote Control | See §6c | `RemoteAgentHostPresenceService` | seen |
| Web agents | cursor.com agents dashboard; open a cloud agent on the web | `ListCloudAgentRunsForDashboard`, `glass.copy-cursor-com-link` | seen |
| CLI | Install the `cursor` CLI; "Allow CLI to access desktop agents" | `cursor.installCli`, string | seen |
| Desktop bridge | External clients list threads and send messages to desktop agents | `composer.desktopBridge.listThreads/sendMessage`, `cursor.desktopBridge.enabled` | flag |
| Sync | Account-level MCP servers, skills, plugins, themes and settings across machines | "Changes apply wherever you use it from your Cursor account…", `cursor.themeSync.enabled` | seen |

## 13. Settings and customization (agent-related)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Conversation density / text size | Chat density and text size; plan text size | `cursor.composer.conversationDensity`, `textSizeScale`, `planTextSizeScale` | seen |
| Tool-call detail level | "Choose how much detail Agent tool calls show in the conversation" | UI string | seen |
| Queue behaviour | Default for messages sent while the agent works (queue or steer) | `cursor.composer.queueMessageDefaultBehavior`, `queueManualSendBehavior` | seen |
| Usage summary | Show usage at the bottom of chat: auto, always or never | `cursor.composer.usageSummaryDisplay` | seen |
| Auto-format / auto-save | Format files when the agent finishes; autosave in non-agent composers | "Automatically format files when Agent finishes", `shouldAutoSaveNonAgent` | seen |
| Web search / fetch toggles | Allow the agent to search the web or fetch URLs | "Allow Agent to search the web…", "Allow Agent to fetch content from URLs" | seen |
| Confetti | "Allow the agent to celebrate with a shower of confetti" | `glass.agent-confetti` | seen |
| Chat as editor / sidebar location | Open chat as an editor tab or pane; sidebar left or right; max width | `composer.openChatAsEditor`, `cursor.agentIdeUnification.sidebarLocation`, `cursor.chatMaxWidth` | seen |
| Custom modes | User-defined modes beside Agent / Ask / Plan / Debug / Triage / Multitask | `AGENT_MODE_*`, `CustomModeDescriptor` | seen |
| Themes | Agents Window themes, tints, custom theme | `glass.theme.*`, `glass.custom_theme.changed` | seen |
| Release track | Stable or Early Access | "In Early Access, pre-release builds may be unstable" | seen |

---

### Caveats
- Many Agents Window features are behind feature flags (`glass_*`), so what a given account sees may differ.
- Several partner names (Grok, xAI, SpaceX) appear in the code, but their user-facing role was not checked.
- "Inferred" rows are deduced from names only, with no UI string confirming them.
