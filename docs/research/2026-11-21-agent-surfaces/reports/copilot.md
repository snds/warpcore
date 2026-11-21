# GitHub Copilot agent surfaces: feature inventory

Compiled 2026-11-21 for the Warpcore comparison. Text in repos and docs was treated as data.

## Versions and sources

| Item | Value |
|---|---|
| VS Code source | `microsoft/vscode` main @ `bfbf12b35b99` (commit date 2026-11-21), `package.json` version 1.148.0 |
| Copilot extension (now in-tree) | `microsoft/vscode/extensions/copilot`, version 0.76.0 |
| Old extension repo | `microsoft/vscode-copilot-chat` @ `5863f5a7` (2026-05-20, v0.44.0). Archived that day and merged into `microsoft/vscode`. All citations below use the in-tree copy. |
| Surfaces covered | (1) VS Code editor window chat, (2) VS Code **Agents window** (formerly "Agent HQ / mission control", `src/vs/sessions`), (3) GitHub.com Agents tab and Copilot home, (4) GitHub Copilot app (desktop), (5) Copilot CLI, (6) GitHub Mobile. |
| Short paths | `S/` = `src/vs/sessions/`, `WC/` = `src/vs/workbench/contrib/`, `EXT/` = `extensions/copilot/src/extension/`, `GD/` = `https://docs.github.com/en/copilot/` |

Confidence values: **from source** (read in code or in-repo design specs), **from docs** (official documentation), **announced only** (marketing, no code or reference doc).

The biggest finding: VS Code now has a separate **Agents window**. It is a session manager whose design specs sit in `src/vs/sessions/*.md`. It already does much of what Warpcore wants. It has an **Inbox** grouping (Inbox / Working / On hold / Acknowledged), an attention service, quick chats, custom groups, pins, automations, comparisons, phone layout, and agent tools that read and reorganise the session list. On GitHub's side, the new **GitHub Copilot app** has **Projects**: a goal-level conversation that coordinates sessions and automations, with an Overview grouped by Needs input / Open / Working / Done. That is close to Sean's "mode 2".

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Chat modes: Ask, Agent, Plan, custom agents | One chat box, with a picker for how much the agent may do. | `WC/chat/common/promptSyntax/config/promptFileLocations.ts` (`.agent.md`, legacy `.chatmode.md`); `github.copilot.chat.planAgent.*`, `askAgent.*` in `extensions/copilot/package.json` | from source |
| Quick chat (workspace-less) | A session with no folder, for questions. It is listed in its own "Chats" section. | `S/SESSIONS_LIST.md` "Quick chats" (`ISession.isQuickChat`); `S/SESSIONS.md` "Workspaces and quick chats" | from source |
| Side question `/btw` | Ask a quick question in a fork without touching the main thread. | `WC/chat/browser/btwSlashCommand.ts`, `chatSideChat.ts`, `chatSideChatProvider.ts` | from source |
| Multiple chats per session (peer and side chats, fork) | One session can hold several chats. You can fork, move a chat to another session, or open a side chat. | `S/SESSIONS.md` "Multiple chats"; `github.copilot.chat.cli.forkSessions.enabled` | from source |
| Saved drafts and scheduled sends | Composer drafts persist per profile. A message can be scheduled to send later. | `S/SESSIONS.md` "Saved compositions and scheduled requests" (`ISessionDraftsService`, `IScheduledChatsService`) | from source |
| Send in background | Send to a session without leaving the current one (Cmd/Ctrl+Enter in Inbox mode). | `S/SESSIONS.md` (`sendRequestInBackground`); `S/SESSIONS_LIST.md` Inbox | from source |
| Chats in Copilot app | Sidebar "Chats" are conversations with no branch or worktree, for brainstorming. They can be archived. | `GD/how-tos/github-copilot-app/agent-sessions` | from docs |
| Query past sessions (`/chronicle`) | Ask in natural language "find the session where I refactored auth". It searches synced CLI, cloud and review sessions. | `GD/how-tos/use-copilot-agents/manage-agents` ("Query past sessions") | from docs |

## 2. Projects and workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Session workspace vs chat workspace | A session has a full workspace. Each chat may see a subset. Scratch folders are hidden. | `S/SESSIONS.md` "Workspaces and quick chats" | from source |
| Group by workspace, repository, environment, date or worktree | The list can be grouped many ways. A repository section merges local, CLI and cloud sessions of one GitHub repo. | `S/SESSIONS_LIST.md` "Grouping" | from source |
| Editor window shows only its workspace's sessions | The editor window lists only its own sessions. The Agents window lists all of them. | `S/SESSIONS_LIST.md` ("listing scope", `ISessionsListingScope`) | from source |
| **Copilot app Projects** (public preview) | Give Copilot a goal. It starts sessions, sets up automations and makes artifacts across repos, or with no repo. It has a Library (your files plus agent files), Overview and Automations tabs. | `GD/how-tos/github-copilot-app/working-with-projects` | from docs |
| Copilot Spaces | Shared bundles of context: repos, files, PRs, issues, notes, images. Chat answers from them, and they stay synced with source. | `GD/concepts/context/spaces` | from docs |

## 3. Memory and knowledge

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Local memory tool | The agent reads and writes notes under `/memories/` with three scopes: user, repo, session. There are commands to show and clear them. | `EXT/tools/node/memoryTool.tsx` (`MemoryScope = 'user' \| 'session' \| 'repo'`, `/memories/repo`, `/memories/session`); `github.copilot.chat.tools.memory.showMemories/clearMemories` | from source |
| Copilot Memory (GitHub) | Repo-level facts, shared with collaborators and cited to code, plus personal preferences. They are reused across the app, CLI, code review, cloud agent, Mobile, Slack and Teams. | `GD/concepts/prompting-and-context/copilot-memory` | from docs |
| Instructions files | Always-on or path-scoped rules: `copilot-instructions.md`, `*.instructions.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/rules`. | `WC/chat/common/promptSyntax/config/promptFileLocations.ts` | from source |
| Skills (`SKILL.md`) | Packaged procedures the agent loads on demand. | same file (`SKILL_FILENAME`, `DEFAULT_SKILL_SOURCE_FOLDERS`); `S/AI_CUSTOMIZATIONS.md` | from source |
| Delegation summary | Before handing off to cloud or CLI, the chat is summarised into a reference doc for the new agent. | `EXT/chatSessions/common/delegationSummaryService.ts` | from source |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Per-agent model and effort | Front matter in `.agent.md` sets `model`, `model-policy` and `reasoning-effort`. | `WC/chat/common/promptSyntax/promptFileParser.ts` (attribute names) | from source |
| Plan agent default model | A separate default model for the Plan agent. | `chat.planAgent.defaultModel`; `WC/chat/browser/planAgentDefaultModel.ts` | from source |
| BYOK | Bring your own model provider keys. | `EXT/byok/` | from source |
| Copilot Fusion / Auto | Picks and chains models per task. | `GD/how-tos/github-copilot-app/agent-sessions`; `github.copilot.chat.cli.autoModel.enabled` | from docs |
| Third-party agents | Claude and Codex run as harnesses alongside Copilot, on GitHub and in VS Code. | `GD/concepts/agents/agent-management`; `S/SESSION_COMPARISONS.md` ("multiple harnesses") | from docs + from source |

## 5. Tools and MCP

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Built-in agent tools | Edit file, ask questions, todo list, review plan, run subagent, set artifacts, task complete, confirmation. | `WC/chat/common/tools/builtinTools/` (`manageTodoListTool.ts`, `reviewPlanTool.ts`, `runSubagentTool.ts`, `setArtifactsTool.ts`, `askQuestionsTool.ts`, `taskCompleteTool.ts`) | from source |
| Tool sets | Named groups of tools, picked as one unit. | `WC/chat/browser/tools/toolSetsContribution.ts`, `promptSyntax/promptToolSetsCodeLensProvider.ts` | from source |
| MCP servers | Model Context Protocol (MCP) servers add tools, prompts and resources to chat. | `WC/mcp/` (whole contrib); `EXT/mcp/`, `EXT/githubMcp/` | from source |
| Subagents (search, execution, explore) | Helper agents with their own context and limits. | `EXT/tools/node/searchSubagentTool.ts`, `executionSubagentTool.ts`; `github.copilot.chat.executionSubagent.*`, `exploreAgent.enabled` | from source |
| Session-list tools for agents | `readSessionsList` and `organizeSessionsList` let an agent read and re-group your session list. | `S/SESSIONS_LIST.md` "Agent tools" | from source |
| Remote-session tools | `list_agent_hosts`, `create_remote_session`, `get_remote_session`, `send_remote_message` let one chat start and message sessions on other machines. | `S/SESSIONS.md` "Remote delegation" | from source |
| Hooks | Lifecycle hooks, compatible with Claude and Copilot CLI hook formats. | `WC/chat/common/promptSyntax/hookSchema.ts`, `hookClaudeCompat.ts`, `hookCopilotCliCompat.ts`; `.github/hooks` | from source |

## 6. Agent sessions (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Agents window** | A separate window (a layer above the workbench) that shows all sessions from every provider. Opened from the title bar or by deep link `…://agents/new?prompt=…&workspace=…`. | `S/README.md`; `S/SESSIONS.md` (product protocol link); `S/contrib/openAgentsWindow/`; `chat.titleBar.openInAgentsWindow.enabled` | from source |
| Provider-neutral session model | Providers: Copilot Chat (cloud only), Agent Host (local CLI and harnesses), Remote Agent Host (SSH, tunnels, WSL). Each session has a status, title, workspace, chats, changes and artifacts. | `S/SESSIONS.md` "Architecture"; `WC/sessions/providers/*/` | from source |
| Session status values | `Untitled`, `InProgress`, `NeedsInput`, `Completed`, `Error`. | `src/vs/workbench/services/sessions/common/session.ts` (`enum SessionStatus`) | from source |
| **"Needs you" signals** | (a) Blocked-session indicator with reasons `needsInput` and `failingCI`, with acknowledge/ignore. (b) OS toast notifications: "Attention needed in {workspace}", "Completed", "Failed", with an "Open Session" button. (c) Unread badge on the app icon. (d) Window notify settings. | `WC/sessions/browser/blockedSessions.ts`; `S/contrib/sessions/browser/blockedSessionsIndicatorModel.ts`; `S/contrib/sessions/browser/sessionsWindowNotifier.ts`; `sessions.applicationBadge.unread`; `chat.notifyWindowOnConfirmation`, `chat.notifyWindowOnResponseReceived` | from source |
| **Inbox grouping** | Opt-in triage view with the categories Inbox, Working, On hold, Acknowledged, plus Done/Archived. Sessions with PRs ready to merge go to Inbox. An attention service ranks rows by notification priority. Old history is admitted only if unread and changed in the last 7 days, or if it has an open question. | `S/SESSIONS_LIST.md` "Inbox grouping" (`sessions.list.inboxEnabled`, `ISessionAttentionService`, `ISessionsListModelService`) | from source |
| Placement precedence | Each session appears in exactly one place: Archived > Pinned > Custom group > External > Quick chat > workspace/repo/env/date group. | `S/SESSIONS_LIST.md` "Placement precedence" | from source |
| Custom groups (nested), pins, manual order, drag and drop | You organise the list. Groups nest without a depth limit. A session spawned by another lands next to its parent and inherits the parent's group. | `S/SESSIONS_LIST.md` | from source |
| Read/unread per chat | Unread is tracked for each chat. A session is unread if any user-visible chat is unread. "Mark all read" exists. | `S/SESSIONS.md` "Sessions and chats"; `sessions.automations.markAllRead` | from source |
| Naming | Titles are generated by the provider. Users can rename. Copilot CLI has an `update_session_name` tool, so the agent can rename its own session. A custom title service stores the name. CLI: `copilot --name "…"`. | `EXT/chatSessions/copilotcli/vscode-node/tools/updateSessionName.ts`; `EXT/chatSessions/copilotcli/common/customSessionTitleService.ts`; `GD/how-tos/copilot-cli/use-copilot-cli/work-with-multiple-sessions` | from source + from docs |
| Parallel sessions with worktrees | Each CLI session can get its own git worktree, branch and checkpoints. Disk use can be measured and cleaned up. | `EXT/chatSessions/common/chatSessionWorktreeService.ts`, `chatSessionWorktreeCheckpointService.ts`; `S/SESSIONS.md` "Operations" (worktree cleanup); `github.copilot.chat.cli.isolationOption.enabled` | from source |
| Handoff and delegation | Delegate from local chat to the CLI or the cloud agent through a session-type picker. The chat is summarised first. `.agent.md` supports `handoffs:` buttons to another agent. CLI: `/delegate` or a `&` prefix sends work to the cloud agent. | `WC/chat/browser/widget/input/delegationSessionPickerActionItem.ts`; `EXT/chatSessions/common/delegationSummaryService.ts`; `promptFileParser.ts` (`handoffs`); `chat.exitAfterDelegation`; GD multiple-sessions doc | from source + from docs |
| Session comparisons (best-of-N) | Run one task through 2–10 harnesses or models, each in its own worktree, with an optional Judge and Synthesizer that recommends a winner. | `S/SESSION_COMPARISONS.md` (`sessions.chat.compareAgents.enabled`) | from source |
| External sessions | Cloud tasks started outside VS Code are flagged `external` and can be shown or hidden. | `WC/sessions/providers/copilotChatSessions/COPILOT_CHAT_SESSIONS_PROVIDER.md`; `chat.agentSessions.showExternal` | from source |
| GitHub Agents tab / Copilot home | Start, watch, steer (each message costs credits), stop, archive and share sessions per repo. "Pick up where you left off" list. Session logs are linked from each commit. | `GD/concepts/agents/agent-management`; `GD/how-tos/use-copilot-agents/manage-agents` | from docs |
| Cross-client resume | A cloud-sandbox session moves between the app, Mobile, GitHub.com and the CLI with its history intact. | GD manage-agents ("Continue a session from another client") | from docs |
| CLI sessions sidebar | The terminal sidebar shows status dots: `!` permission prompt, `?` question, tinted dots for plan/autopilot. Also a searchable Sessions tab and `/resume`. | GD multiple-sessions doc | from docs |
| Copilot app session modes | Interactive, Plan or Autopilot, plus permissions Ask / Assisted (a model judges safety) / Approve all. "Manage sessions" view shows disk-use columns. | `GD/how-tos/github-copilot-app/agent-sessions` | from docs |

## 7. Artifacts, plans, walkthroughs (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Plan review tool | The agent presents a markdown plan with action buttons (one can be marked "autopilot", which asks for confirmation). The user can approve, pick an action, or give free-text feedback. The plan can be backed by an editable file. | `WC/chat/common/tools/builtinTools/reviewPlanTool.ts` (`vscode_reviewPlan`); `WC/chat/browser/widget/chatContentParts/chatPlanReviewPart.ts` | from source |
| **Line comments on plans** | You can comment on a line of the plan file. Comments are gathered and sent back with the review. | `WC/chat/browser/planReviewFeedback/planReviewFeedbackService.ts` (`addFeedback(planUri, line, column, text)`), `planReviewFeedbackEditorOverlay.ts` | from source |
| Agent feedback on diffs | Inline editor comments on agent changes become feedback attachments. PR review threads can seed them. | `S/contrib/agentFeedback/browser/` (`agentFeedbackService.ts`, `agentFeedbackPRReviewSeeder.ts`, `agentFeedbackPRThreadResolver.ts`) | from source |
| Session artifacts and references | The session records what it produced (artifacts) and what it points to (references), including GitHub issue and PR links. There is a pill catalog, removal, and live "canvases" you can pin to the sidebar. | `S/SESSIONS.md` "Artifacts, references, and customizations"; `WC/chat/common/tools/chatArtifactsService.ts`; `setArtifactsTool.ts`, `setArtifactRulesTool.ts` | from source |
| Todo list | The agent keeps a structured todo list shown as a widget. A background todo agent exists behind a flag. | `WC/chat/common/tools/chatTodoListService.ts`; `chatTodoListWidget.ts`; `chat.tools.todos.showWidget`; `github.copilot.chat.agent.backgroundTodoAgent.enabled` | from source |
| Goal summary | A summary of the chat's goal for headers and hovers. | `WC/chat/browser/chatGoalSummaryService.ts` | from source |
| CLI plan mode | Shift+Tab switches to plan mode, which asks clarifying questions before coding. An exit-plan-mode handler exists. | `EXT/chatSessions/copilotcli/node/exitPlanModeHandler.ts`; `GD/concepts/agents/about-copilot-cli` | from source + from docs |
| Copilot app Library | Per project: an "Agent" folder of generated artifacts and a "User" folder of your uploads. | GD working-with-projects | from docs |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| `#` issues, `@` files, `/` commands | Mention context inline. | GD copilot-app agent-sessions | from docs |
| Prompt files | Reusable prompts `*.prompt.md` with `argument-hint`. | `promptFileLocations.ts`, `promptFileParser.ts` | from source |
| Images, screenshots, phone attachments | Paste images. The phone can attach context. | `WC/chat/browser/chatImageActions.ts`; `chat.mobileAttachmentContext`, `chat.mobileScreenshotContext` | from source |
| Voice | Speech input (VS Code speech). | not inspected in depth | announced only |

## 9. Permissions and sandbox

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Tool confirmations and auto-approve | Ask per tool, auto-approve edits, URLs or everything (global). | `WC/chat/common/tools/languageModelToolsConfirmationService.ts`; `chat.tools.edits.autoApprove`, `chat.tools.urls.autoApprove`, `chat.tools.global.autoApprove` | from source |
| Autopilot | Fully autonomous mode, with advanced options. | `chat.autopilot.advanced.enabled`; `reviewPlanTool.ts` (`permissionLevel: 'autopilot'`) | from source |
| Terminal sandbox toggle per chat | The provider publishes whether a chat runs sandboxed. | `S/SESSIONS.md` "Observable state" | from source |
| Local and cloud sandboxes | Local: OS limits on files, network and credentials. Cloud: a GitHub-hosted environment. | GD copilot-app agent-sessions; `github.copilot.chat.cli.sandbox.enabled` | from docs + from source |
| Assisted permissions | A model approves safe requests and asks you about risky ones. | `GD/concepts/agents/about-copilot-cli` (`/permissions assisted`) | from docs |

## 10. Git, diff, PR

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Checkpoints and restore | Roll back the files and the chat to an earlier request. | `WC/chat/browser/chatEditing/chatEditingCheckpointTimeline*.ts`; `chat.checkpoints.enabled` | from source |
| Changes view and Create PR | Per-session change summaries, a multi-diff view, and a Create PR form. The PR can also be created by the agent in chat. | `S/SESSIONS.md` "Changes"; `EXT/chatSessions/vscode-node/pullRequestCreationService.ts` | from source |
| New session from PR, waiting-for-review list | Pick a PR (including "Waiting for My Review") and start a session on it. | `S/contrib/github/browser/createSessionFromPullRequestAction.ts`, `issueActions.ts` | from source |
| Failing-CI fix | Blocked indicator offers a CI fix. Agent Merge on GitHub watches a PR and fixes failed checks or conflicts. | `S/contrib/sessions/browser/blockedSessionsCIFixModel.ts`; `WC/sessions/browser/fixCIChecks.ts`; GD about-coding-agent | from source + from docs |
| Copilot code review | Reviews PRs on request or automatically, suggests fixes, uses memory. | `GD/concepts/agents/code-review` | from docs |
| Signed commits linked to logs | Cloud-agent commits are co-authored, signed, and link to the session log. | GD manage-agents | from docs |

## 11. Project management and task tracking (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Issues as artifacts | A session links verified PR-closing issues (`linkedIssues`) and shows them as issue pills. | `COPILOT_CHAT_SESSIONS_PROVIDER.md` ("linkedIssues"); `S/SESSIONS.md` | from source |
| Assign issue to Copilot | Assign a GitHub issue, or start from the dashboard, a failing Actions run, Mobile, the CLI or the API. | `GD/how-tos/use-copilot-agents/cloud-agent/start-copilot-sessions` | from docs |
| **Linear / Jira / Azure Boards / Slack / Teams** | Assign "GitHub Copilot" on a Linear issue. The agent takes the issue text and comments as context, opens a PR, and can be steered from Linear. | `GD/how-tos/copilot-integrations/integrate-cloud-agent-with-linear` (plus Jira, Azure Boards pages) | from docs |
| Automations | Schedule- or event-triggered agent runs (for example "issue opened"), personal or shared, with tool limits. Managed from the GitHub Agents tab, the app, the VS Code Agents window, or REST. In VS Code: create, run, pause, history, templates, "create with agent". | `S/AUTOMATIONS.md`; `chat.automations.enabled`, `chat.automations.cloud.enabled`, `sessions.automations.*` commands; `GD/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations` | from source + from docs |
| Project Overview board | Copilot app project Overview: **Needs input**, **Open** (has a PR, with +/- lines), **Working**, **Done**, and "Steer this session". | GD working-with-projects | from docs |
| No built-in task database | There is no local issue tracker. Tracking lives in GitHub Issues, Linear, Jira or ADO, and links come in as session artifacts. | absence across `S/` and `EXT/`; GD integrations | from source (absence) |

## 12. Multi-device and notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Phone layout of the Agents window | The same window adapts to a phone viewport (web build `agents.web.mobile.main.ts`). | `S/MOBILE.md`; `S/agents.web.mobile.main.ts` | from source |
| Remote agent hosts and tunnels | Run sessions on SSH or WSL hosts, or over a tunnel. | `chat.remoteAgentHosts*`, `chat.remoteAgentTunnels`, `chat.sshRemoteAgentHostCommand`; `S/contrib/tunnelHost/` | from source |
| OS notifications | Toasts for needs-input, completed and failed, with "Open Session". | `S/contrib/sessions/browser/sessionsWindowNotifier.ts` | from source |
| GitHub Mobile | Steer cloud sessions from the phone. | GD manage-agents | from docs |
| Session sync | Local CLI and app sessions sync to the GitHub account by default (`remoteExport`). Full records live in `~/.copilot/session-state/` plus a SQLite session store. | `GD/concepts/security-governance-and-network-settings/session-data` | from docs |

## 13. Settings

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| About 390 `github.copilot.chat.*` settings | Agent, CLI, cloud, subagents, memory, review. | `extensions/copilot/package.json` (392 matches) | from source |
| `chat.*` and `sessions.*` keys | Checkpoints, auto-approve, automations, remote hosts, Inbox, unread badge. | `WC/chat/common/constants.ts`; `S/`, `WC/sessions/` | from source |
| Profile-local list state | Grouping, sort, filters, collapse and pins are stored per profile and not shared between the editor and Agents windows. | `S/SESSIONS_LIST.md` "Persistence" | from source |

## What maps to Sean's pains

- **Too many sessions:** Inbox triage, the Acknowledged and Archived states, custom groups, pins, and agent tools that reorganise the list. Spec: `S/SESSIONS_LIST.md`.
- **Erratic names:** the agent can set its own name (`update_session_name`). Names are user-editable and kept in a custom title store.
- **Where did I leave off:** the Inbox "Working / On hold", the unread rule, GitHub's "Pick up where you left off" list, and `/chronicle` natural-language search.
- **Mode 1 (quick question):** quick chats, `/btw` side chats, and app "Chats". Mode 2 (long-running coordinator): Copilot app Projects, which have no source to read (docs only).
