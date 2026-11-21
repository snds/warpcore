# Windsurf / Devin Desktop — agent and chat feature inventory

## Version and date checked

- **Checked on:** 2026-11-21.
- **App analysed:** `Devin.app`. `product.json` gives version 1.141.2 (the VS Code base), `windsurfVersion` 3.14.30833, build date 2026-11-20, commit `a165b2eb`. The bundled Devin CLI (`extensions/windsurf/devin/bin/devin`) reports 3000.14.30833.
- **Latest changelog entry:** v3.14.30833, November 20, 2026. It matches the app. Source: https://docs.devin.ai/desktop/changelog.md
- **Rename:** Windsurf became "Devin Desktop" on June 2, 2026 (changelog v3.0.12 and https://devin.ai/blog/windsurf-is-now-devin-desktop). Cognition owns it. Old Windsurf docs are still online at docs.windsurf.com. The current docs live at docs.devin.ai/desktop.
- **Method:** I read the docs, the changelog and the blog first. Then I did static analysis of the unpacked app, which was never launched:
  - pulled the route-chunk names of the embedded Devin web app;
  - extracted UI strings and setting/command IDs from the JS bundles;
  - read the extension `package.json` and the bundled ACP connector notes (`dist/acp/AGENTS.md`);
  - read the bundled CLI man pages and docs.
  Bulky output is in `scratchpad/rea/windsurf/` and `scratchpad/rea/web/`.
- **Key point:** Devin Desktop is now three things in one shell:
  1. a VS Code-fork IDE;
  2. the **Agent Command Center**, an "Agent Window" that since v3.11.212 runs *the same interface as the Devin web app*;
  3. **Devin Local**, a Rust agent shared with Devin CLI that replaced Cascade.

  Cascade is now "legacy" and gone from the agent selector. Its parts are deprecated: Memories, Workflows, App Deploys and conversation sharing.
- **Confidence labels:**
  - *from binary* = a string or ID seen in the shipped app;
  - *from docs* = official docs or changelog;
  - *announced only* = blog or marketing only.

Path shorthand: `APP` = `Devin.app/Contents/Resources/app`. `WEB` = `APP/out/vs/workbench/devin-webapp-host/assets`. The English UI strings are in `WEB/chunk-entry-host-editor-mode-menu-2k2EH-7U.js`.

---

## Spotlight: Agent Command Center, Spaces and Kanban

**Short answer.** The Command Center has three layers of "organise my agents":

1. A **Kanban of sessions by status**. Every local, cloud and ACP session is a card.
2. **Spaces**, which group a task's sessions, PRs, files and context. Since v3.11.212 (Oct 23, 2026) a Space has been turned into a **parent session with child sessions**.
3. In the embedded Devin web app, **Boards of tickets**. This is a real project tracker with a persistent manager agent.

The docs never name the Kanban columns. The column names below are inferred from status labels in the shipped bundle. Some session-list strings in the bundle come from the VS Code "Agents window" that Devin Desktop is built on (VS Code 1.141.2), so for those I name the source string and do not claim they are Cognition-only.

Evidence files (in `scratchpad/rea/windsurf/`):
- `nls-agent-strings.txt`: 1,830 workbench UI strings about sessions;
- `webapp-i18n-all.txt`: 10,956 English i18n pairs from the embedded web app;
- `boards-i18n-block.txt`: raw Board, Ticket and Plan i18n block from `out/vs/sessions/sessions.desktop.main.js`;
- `spaces-kanban-strings.txt`;
- `devin-ids.txt`.

### S1. What a Space holds

| Claim | Evidence | Confidence |
|---|---|---|
| A Space is a task-level group of **agent sessions, PRs, files and context**. Switching Spaces switches tasks. | changelog v2.0.44 (Windsurf 2.0, Apr 15, 2026); https://devin.ai/blog/windsurf-2-0 (example: an "Onboarding Flow Redesign" Space with 1 local and 2 cloud sessions) | from docs |
| New sessions in a Space **inherit what the Space knows**. The setting `devin.spaces.shareContext` (old name `windsurf.spaces.shareContext`): "the first message sent into a space automatically includes a summary of all other sessions in that space as context for the agent." This is the Space's only "memory". It is a summary handed to new sessions, not a separate memory store. | `nls-agent-strings.txt` ("When enabled, the first message sent into a space…", "Deprecated: Use 'devin.spaces.shareContext' instead."); `devin-ids.txt`; changelog-next v2.2.1001 "automatic context sharing across sessions in a space"; blog "inherit what the space knows" | from binary + docs |
| You can **@-mention a whole Space** in a conversation. | changelog-next v2.2.1001 | from docs |
| Repos are **not** a Space attribute in any doc or string I found. A Space holds sessions, and each session has its own folder, worktree or cloud machine. | absence in docs and i18n; per-session `Files`/`Changes` tabs (changelog v3.11.212) | inferred |
| **Now a parent session.** "Sessions grouped into Spaces now appear under a parent session in the sidebar." A one-time migration shows "Setting up your workspace — Your Spaces are becoming parent sessions — {done} of {count} Spaces". Migrated groups are titled "Migrated space". The sidebar row is a "space header" with disclosure, inline rename ("Rename space"), "Space options", and the empty-state text "Sessions and resources appear here." | changelog v3.11.212; `webapp-i18n-all.txt` keys `spacesMigration.{title,description,progress_*}`, `migratedSpaceTitle`; ID `devin.desktopShell.spacesMigration`; `WEB/chunk-sidebar-space-header-*` | from binary + docs |
| A parent session holds **nested chats and child sessions**. Strings: "New Nested Session", "Sessions with multiple user-facing chats show those chats nested beneath the session in the Sessions list", "View parent session / View child sessions", "Collapse/Expand child sessions", "Manage this session's child sessions". A child can be marked done or archived on its own. Plan approval: "This will create a new child session to implement the plan". | `nls-agent-strings.txt`; `webapp-i18n-all.txt` (`implementTooltip`, `agentsDescription`, `collapseChildren`) | from binary |
| The Command Center **follows the selected Space**, not a fixed folder. "New session in space" is in the session menu. | changelog v3.8.20, v3.4.22 | from docs |

### S2. How sessions look on the Kanban

| Claim | Evidence | Confidence |
|---|---|---|
| The Kanban shows **all local and cloud agent sessions, organised by status**. Its aim is to show "what agent is working on what, what is blocked, and what's ready for review". ACP third-party agents get the same Kanban. | changelog v2.0.44; https://devin.ai/blog/windsurf-2-0; https://devin.ai/blog/windsurf-is-now-devin-desktop | from docs |
| There are two layouts: **Board** and **List**. Commands "Open Agent Kanban View" and "Open Agent List View" (v3.3.1009, Jun 19, 2026). The list view of the agent inbox has per-row checkboxes for batch archive and unarchive. "Sessions board and list views" are pre-filled from a cache on startup. | changelog-next v3.3.1009; changelog v3.9.19, v3.7.25; icon `windsurf-kanban-view` in `out/vs/sessions/sessions.desktop.main.js` | from docs + binary |
| **Likely columns and status values.** Labels in the bundle: *Draft, Queued, Running/Working, Waiting for approval, Needs attention / "Needs you", Blocked, Ready for review, Sleeping, Suspended, Stopped, Finished/Completed, Done, Archived*. The session-row "lead" states are *Draft, Working, Idle/Resting, Needs attention, Stopped, Unread, Spinner*. Each also shows a location badge: *Cloud*, *Cloud, local tools connected* or *Third-party connector*. The exact column set is **not documented**. | `webapp-i18n-all.txt` (`working`, `needsAttention`, `openInbox: Needs you`, `waitingForApproval`, `blocked`, `readyForReview`, `sleeping`, `suspended`, `stopped`, `finished`, `done`, `archived`, `draft`, `queued`); `WEB/chunk-session-lead-states-*` | from binary (columns inferred) |
| **What a card or row shows.** Title; status lead icon; unread dot; PR state icon (open / draft / merged / closed, with PR-state filters such as "Awaiting review", "Changes requested", "Waiting for CI", "In merge queue"); diff stats `+X −Y`; mode badge (Fast / Ultra / Fusion); agent and location; ETA ("~{duration} left", from a critic model's prediction); "N sessions working". Users can pick colour status (`windsurf.sessionStatus.{blue,green,orange,purple,red}`, "Configure Session Status Pills"). | changelog v3.6.21 (pill tabs with state/PR icons, mode badge); `boards-i18n-block.txt` (`sessionEtaLeft`, `sessionsWorking_*`, PR-state values); `devin-ids.txt`; `nls-agent-strings.txt`; `WEB/chunk-useSessionStatusPill-*` | from binary + docs |
| **Done handling.** "Mark as Done" (Cmd/Ctrl+Shift+E) moves a session to a Done folder ("Stopped the agent and moved to done folder"; cloud: "Closed PRs, stopped VM, and moved to done folder"). A prompt asks "All PRs merged. Mark this session as done?". There is optional auto-mark-done after N inactive days for merged sessions, with worktree cleanup and confetti. | `webapp-i18n-all.txt` (`markedDoneDescription*`); `nls-agent-strings.txt` ("Automatically mark merged sessions as done", "Controls the number of inactive days…"); changelog v3.11.212 | from binary (some strings likely VS Code upstream) |

### S3. Creating, moving and assigning cards

| Claim | Evidence | Confidence |
|---|---|---|
| A **card is created by starting a session**. Pick an agent (Devin Local, Devin Cloud, or an ACP agent such as Claude, Codex, OpenCode) and a location (Local / Worktree / Cloud / SSH or WSL host). A "+" per workspace group, "New session in space" and "New session in folder" are also available. | changelog v3.9.19, v3.10.23, v3.11.212; `webapp-i18n-all.txt` (`newSessionInFolder`, `newSessionInWorkspace`) | from docs + binary |
| **Cards move by status, not by drag-and-drop between columns.** Status follows what the agent is doing. Your moves are Mark done, Archive, Mark unread and Snooze (inbox). I found no "drag to change status" string for *session* cards. | absence; `webapp-i18n-all.txt` (`onHold: Snoozed`, `snoozeBringBack: Unsnooze`) | inferred from binary |
| **Drag sessions onto Kanban cards to create a Space** (v2.1.1010, Apr 25, 2026). Drag a session onto an open session to split-view up to 8. Drag sessions into folders ("Drag sessions here"). | changelog-next v2.1.1010; changelog v3.11.212; `webapp-i18n-all.txt` (`emptyFolderDnd`) | from docs + binary |
| **Folders and pins.** Right-click to organise into folders, Move to folder, Pin for me / for everyone, and folder → "Make a Bot from this folder" (sessions become tickets the Bot claims). | agent-command-center.md; `webapp-i18n-all.txt` (`moveToFolder`, `makeBotFromFolder`, `botFromFolderBoardDescription`) | from docs + binary |
| **Assignment.** Sessions are assigned to *agents*, not people. For people there is session sharing with user groups and multi-user Slack sessions. Tickets on Boards (see S6) have an owner, and a ticket can be dispatched to Devin. | `webapp-i18n-all.txt` (`lockedByDefaultWithGroups`, `groupChatSessions*`); `boards-i18n-block.txt` (`dispatchDialogTitle`) | from binary |

### S4. Links to Devin Cloud sessions and multi-agent management

| Claim | Evidence | Confidence |
|---|---|---|
| **Cloud and local sessions sit together** on the board and sidebar. A cloud session stays in sync with app.devin.ai: server-side queue, Copy link, "Remote ACP is disconnected → Reconnect", an IDE button that opens Remote SSH on the session VM, and states such as "Waking up the Devin session machine…". | https://docs.devin.ai/desktop/devin.md; changelog v3.11.212; `nls-agent-strings.txt` | from docs + binary |
| **Handoff** from local to cloud (one click from a plan, or `/handoff`) and back from cloud to local (pull the PR branch). An in-app progress view (`cognition.ai/cloudHandoff`). A "continue an in-progress session in the Agents Window" tip (`chat.agentsHandoffTip.mode`). | devin.md; bundled `share/devin/docs/handoff.mdx`; `dist/acp/AGENTS.md`; `nls-agent-strings.txt` | from docs + binary |
| **Multi-agent.** Any number of agent windows. Side-by-side up to 8. Subagents appear as "pills" you can open to the side, nested subagent links, and "N sub-Devins working". "Created by" links show which session started which. There is an org setting "Allow auto-start of child sessions". | changelog v3.8.20, v3.11.212, v3.13.4; `nls-agent-strings.txt`; `WEB/chunk-needs-you-card-*`; `webapp-i18n-all.txt` | from docs + binary |
| **Triage across agents.** A "Needs you" inbox with item kinds *Decision, FYI, Report, Permission request, Network access, Blueprint/Skill change, Usage limit increase, Local Hands connection*. It has auto-advance, reply ("Ask a question or give direction") and snooze. There are commands "Switch to Highest Priority Session", "Switch to Next/Previous Session", and a title-bar "Agent Status" badge showing unread and in-progress counts. | `webapp-i18n-all.txt` (inbox `kind.*`, `actionType.*`, `autoAdvance`); `devin-ids.txt` (`devin.cascade.switchToHighestPrioritySession`); `nls-agent-strings.txt` | from binary |

### S5. Naming and notifications

| Claim | Evidence | Confidence |
|---|---|---|
| **Names.** Titles are auto-generated (injected context excluded since v3.3.18). Rename from the sidebar button, by double-click, from the tab dropdown or the right-click menu. Space and nested-chat titles can be renamed inline. Board and ticket titles are separate. | changelog v3.3.18, v3.8.20, v3.6.21; changelog-next v2.2.1001; `nls-agent-strings.txt`; `chunk-sidebar-space-header-*` | from docs + binary |
| **Notifications.** One native OS notification per session when it finishes or needs input (`devin.agentNotifications`, off by default; "System notifications" switch). A window badge and toast when a confirmation or question needs input. Collapsed sidebar sections show needs-input, CI-failure and unread markers. Inbox notifications include "Session needs your attention" and "1 session needs your attention". | agent-command-center.md#notifications; changelog v3.6.21, v3.11.212; `nls-agent-strings.txt`; `webapp-i18n-all.txt` | from docs + binary |

### S6. Task and issue integration (Boards, Linear, Jira, GitHub)

| Claim | Evidence | Confidence |
|---|---|---|
| **Devin Boards** (Cloud feature, rendered in the Agent Window). A board has an identifier, title and description ("What this board tracks. Agents read this to place tickets."). Statuses are custom (rename, recolour, drag to reorder, default status). There is a priority scheme, custom ticket fields ("tags": key/value, one-per-ticket, colour, icon, link), hidden columns, private or shared visibility, member subscriptions, and a trash for deleted tickets. Views: Overview / Issues / List / Board. Charts: "Board burn", "Tickets by priority", "Hours saved". | `boards-i18n-block.txt`; `webapp-i18n-all.txt`; `WEB/chunk-_boardId-*`, `chunk-BoardsPageShell-*`, `chunk-BoardSettingsContent-*` | from binary (not in Desktop docs) |
| **Tickets.** Dependencies ("Blocked by {key}", "Blocks"), linked sessions and PR state, "Filed by", occurrences, activity log, and **"Dispatch Devin to {ticket}"** ("Devin gets the board and ticket context automatically. Add instructions, @mention files, sessions or repos, pick a playbook or a mode"). Dropping an inbox item or ticket on the composer messages Devin about it. | `boards-i18n-block.txt` (`dispatch*`, `blockedBy*`, `dependencies`, `composerDropHintTicket`) | from binary |
| **Board Manager Agent.** A "persistent Devin session that everyone on this board sees". Members can also start a personal agent. "Sweep now" asks the manager to reconcile ticket statuses. A board **plan file** has phases, decisions (open/decided), gates, blockers, exit criteria and an approval ("Approved by {name}"). | `boards-i18n-block.txt` (`sweepNow*`, `plan.*`); `webapp-i18n-all.txt` ("Board Manager Agent", "Shared agent: everyone on this board sees this session") | from binary |
| **Linear / Jira / Slack / PagerDuty / GitHub.** Automations can fire on "Linear status changed", "Linear priority changed", "Jira status changed" and "Board: ticket updated". Linear assign, label and mention flows, "Jira knowledge" (deprecated), Slack thread link ("This session is linked to Slack"), and GitHub PR cards with Devin Review. There is **no native Linear/Jira column sync on the session Kanban** that I found. That link happens through Boards and Automations in Cloud. | `webapp-en-strings.txt`; `WEB/chunk-linear*`, `chunk-jira*`, `chunk-slack*`; changelog v3.9.19 (PR cards) | from binary |

### S7. What this means for Warpcore

- The **status-first Kanban plus a "Needs you" inbox** directly targets Sean's "too many open sessions" pain. The board answers "who needs me" before "what is each session called".
- **Spaces became parent sessions.** Cognition folded the grouping concept into the session tree, so a "project" is a long-lived parent session whose children share a context summary. This is the closest match to Sean's "one long-running context per project".
- **Boards add the PM layer.** Tickets, dependencies and a plan with decisions and gates are owned by a persistent manager agent that reconciles status. Sessions hang off tickets.

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Sessions (tabs) | Each agent conversation is a "session" shown as a pill tab with state and PR icons. Command Center tabs (v3.13.4) keep several sessions open, each with its own Back and Forward history. | changelog v3.13.4, v3.6.21; `WEB/chunk-SessionTabContent-*`, `SessionPane`, `SessionPanes` | from docs + binary |
| Side-by-side sessions | Drag a session onto another to see up to 8 at once. Grid state is persisted. | changelog v3.11.212; ID `agentSessions.gridState` in `APP/out/vs/workbench/workbench.desktop.main.js` | from docs + binary |
| Revert / checkpoints | Hover a prompt and revert all code changes to that point. Works mid-turn (it cancels the turn first). Cascade also had *named* checkpoints. Over ACP this is the extension `cognition.ai/revert/{listSteps,preview,execute,forkFromStep}`. | https://docs.devin.ai/desktop/cascade.md (Named Checkpoints and Reverts); changelog v3.7.16; `APP/extensions/windsurf/dist/acp/AGENTS.md` | from docs + binary |
| Edit past message | You can edit a past prompt. The revert keeps the edited prompt visible. | changelog v3.6.21 | from docs |
| Duplicate / fork session | "Duplicate session" in the response footer, or "send as fork", opens a branch of the conversation in a new tab. | https://docs.devin.ai/desktop/agent-command-center.md; changelog v3.7.16 | from docs |
| Queued messages and steering | Enter while the agent works steers the running turn. Cmd/Ctrl+Enter queues a message. Queued messages can be edited (press ⬆). Cloud sessions keep the queue server-side, so it survives reloads. | changelog v3.11.212, v3.7.16; https://docs.devin.ai/desktop/devin.md | from docs |
| Titles and renaming | Titles are auto-generated, with injected context left out (v3.3.18). You can rename from the tab dropdown, by double-click or from the right-click menu. Binary has `agentSession.rename`. | changelog v3.8.20, v3.6.21, v3.3.18; `devin-ids.txt` | from docs + binary |
| Search | The command palette searches the *content* of Local sessions, not only titles. Sidebar filter. Cmd/Ctrl+Shift+F searches session files. | changelog v3.11.212 | from docs |
| Timeline navigator | A small timeline for jumping through long Devin Local sessions. Binary has `SessionTimeline`. | changelog v3.5.17; `WEB/chunk-SessionTimeline-*` | from docs + binary |
| Share conversation | Uploads a cleaned transcript (secrets redacted, system prompt removed) and gives a team link. `/share` does the same in the CLI. The old Cascade share links no longer work. | https://docs.devin.ai/desktop/devin-local/overview.md#conversation-sharing; cascade.md | from docs |
| Session replay | Cloud sessions have a replay route. | `WEB/chunk-ReplaySessionPage-*`, `_replaySessionId` | from binary |
| Mark unread / mark done | Cmd/Ctrl+Shift+E marks a session done. "Mark unread" is in the row menu. Strings "Mark as Done" and "Needs your input" are in the app. | changelog v3.11.212, v3.12.43; `session-mgmt-strings.txt` | from docs + binary |

## 2. Projects / workspaces (rules, project context)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Workspace grouping | The sidebar groups sessions per workspace folder. A "+" per group starts a session in that folder. "Current Workspace" view. | changelog v3.11.212, v3.8.20 | from docs |
| Rules | `AGENTS.md`, `AGENTS.local.md` and `AGENT.md` are always on and read per directory. `.devin/rules/*.md` files take `trigger: always_on / glob / model_decision / manual`. There are global rules in `~/.devin/`. Legacy `.windsurf/rules` and `.windsurfrules` still load. Cursor `.mdc` can be imported. | https://docs.devin.ai/desktop/devin-local/customizations.md#rules; https://docs.devin.ai/desktop/devin-desktop-faq.md | from docs |
| System-level rules and workflows | IT deploys read-only rules or workflows to `/Library/Application Support/Devin/…` or `/etc/devin/…`. | cascade.md (System-Level Workflows) | from docs |
| Context awareness and indexing | Local and remote repo indexing. Fast Context subagent (SWE-grep models: up to 8 parallel tool calls × 4 turns). `.devinignore`. | https://docs.devin.ai/desktop/context-awareness/fast-context.md | from docs |
| Real-time awareness | The agent sees your recent editor actions, open files and terminal. Settings `devin.acp.shareTerminalContext` and `devin.acp.shareUserEdits` control this. | cascade.md; `APP/extensions/windsurf/package.json` | from docs + binary |
| Codemaps and DeepWiki | An agent-built, shareable map of code flow that you can @-mention. DeepWiki explains symbols on hover. | https://docs.devin.ai/desktop/codemaps.md, /deepwiki.md | from docs |
| Repositories and blueprints (Cloud) | Cloud repo setup, snapshot builds and "Repository Blueprint" editor in the embedded web app. | `WEB/chunk-RepositoryBlueprintEditorPage-*`, `snapshot-build-jobs` | from binary |
| Restricted Mode | In an untrusted workspace, agents and hooks are switched off. | devin-local/overview.md#restricted-mode | from docs |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Cascade Memories (legacy) | Cascade auto-generated memories, which you could edit in a Memories tab. They are *not* supported by Devin Local. A Migration Wizard turns memories, workflows and hooks into rules and skills. | https://docs.windsurf.com/windsurf/cascade/memories.md; FAQ ("Devin Local replaces memories and workflows with rules and skills"); changelog v3.6.21/v3.6.22 | from docs |
| Knowledge → Skills (Cloud) | Devin Cloud "Knowledge" notes (pinned to repo or org, auto-generated, `!macro` recall) are being moved into Skills. UI strings: "Knowledge has moved to skills", "Knowledge is being deprecated". | `rea/windsurf/webapp-en-strings.txt`; `WEB/chunk-KnowledgePage-*` | from binary |
| Space shared context | `devin.spaces.shareContext`: the first message sent into a space automatically includes a summary of all other sessions in that space. | setting string in `APP/out/nls.messages.js` / workbench; changelog-next "automatic context sharing across sessions in a space" | from binary + docs |
| Persistent memory for automations | Automations get "Long-term memory shared across all Devin sessions run as part of this automation" and a scratchpad to keep state between runs. | `webapp-en-strings.txt` | from binary |
| Plan files as memory across sessions | Plan mode writes `~/.devin/plans/plan-<session>.md`. You can @-mention it to continue work in a fresh session. | https://docs.devin.ai/desktop/devin-local/modes.md#continuing-from-a-plan | from docs |
| @-mention past conversations | Pulls summaries and checkpoints of an old conversation into a new one. This was a Cascade feature; the "conversation mentions" entry point was removed in v3.10.23. | cascade.md; changelog v3.10.23 | from docs |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker with pricing | Shows per-model pricing context and remembers the variant you last used per model family. | changelog v3.10.67; https://docs.devin.ai/desktop/models.md | from docs |
| In-house SWE models | SWE-2, SWE-2 Flash, SWE-1.7, SWE-1.6, SWE-1-mini (Tab), swe-grep (retrieval), swe-check (review). | models.md | from docs |
| Frontier models | Claude (Fable 5.2, Opus), GPT-5.6, Gemini 4 Argon / 3.x Flash and more, with effort levels and Fast Mode. | models.md | from docs |
| Adaptive | A router picks the model for each prompt. | https://docs.devin.ai/desktop/adaptive.md | from docs |
| Fusion | A frontier "lead" model plans and reviews while a cheap "sidekick" model executes. Desktop 3.10.0+. | https://docs.devin.ai/desktop/fusion.md | from docs |
| Subscriptions | "Sign in with ChatGPT" bills GPT usage to your ChatGPT plan. | changelog v3.10.48 | from docs |
| BYOK / local models | No local-model path in the current docs. An admin model allowlist API exists. Third-party agents over ACP bring their own models. | models.md; accounts API pages | from docs (absence) |

## 5. Tools: MCP, extensions, external agents (ACP), workflows

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| MCP | stdio, Streamable HTTP and SSE, all with OAuth. Config files at project, local-override and user scope. A Customize → MCPs page has registries, install buttons and per-session on/off. MCP servers can be @-mentioned. MCP spec 2026-07-28 is supported. | customizations.md#mcp-servers; changelog v3.12.32, v3.10.67, v3.11.212 | from docs |
| ACP (Agent Client Protocol) | Third-party agents (Codex, Claude Agent, OpenCode, Junie, Gemini CLI, custom) run in the Command Center with the same Kanban, Spaces and shared context. A local registry lives at `~/.windsurf/acp/registry.json` and a team registry also exists. `devin.acp.enabledAgents`, `agentEnv`, `agentPreferences` and `preferredAgent` settings. ACP is always on since v3.10.23. | https://docs.devin.ai/desktop/acp.md, /acp-custom.md; `APP/extensions/windsurf/package.json` | from docs + binary |
| ACP connector design | Each connector is an (agent, location) pair, where location is local, cloud or remote host (SSH/WSL). Devin Cloud is reached over a WebSocket "remote ACP". The app negotiates many `cognition.ai/*` capability extensions, including subagentControl, revert, cloudHandoff, sessionListFolders, browserPreview, mcp, plugins, editorContext and queuedMessagesInfoUpdate. | `APP/extensions/windsurf/dist/acp/AGENTS.md` | from binary |
| Devin Local | A Rust agent harness shared with Devin CLI. Bundled in the app, it runs as `devin acp`. It is token-efficient and has subagents, a sandbox and Quick Review. | https://docs.devin.ai/desktop/devin-local/overview.md; `APP/extensions/windsurf/devin/bin/devin` | from docs + binary |
| Skills | `SKILL.md` folders in `.devin/skills/`, `.agents/skills/` and `~/.config/devin/skills/`. The model loads them on demand, or you run `/skill-name`. | customizations.md#skills | from docs |
| Plugins | Installable bundles of skills, rules, hooks, MCP servers and subagents, from GitHub, git or a local folder. Can be scoped to `platforms: [cloud\|local]`. | customizations.md#plugins; changelog v3.11.212 | from docs |
| Hooks | `.devin/hooks.v1.json` runs shell commands or LLM prompts on lifecycle events such as PreToolUse. `post_setup_worktree` hook. | customizations.md#hooks; cascade.md#setup-hook | from docs |
| Custom subagents | `agents/<name>.md` or `agents/<name>/AGENT.md` profiles, each with an optional pinned model. | devin-local/overview.md; bundled `share/devin/docs/subagents.mdx` | from docs + binary |
| Workflows (legacy) | Markdown step lists run as `/workflow-name`. Cascade only. Being deprecated in favour of skills. | cascade.md#workflows | from docs |
| VS Code extensions | The full extension ecosystem. Admins can set a private marketplace URL. | changelog v3.10.67 | from docs |
| Playbooks, Bots, Automations (Cloud) | The embedded web app has Playbooks, Bots (an agent "owns an outcome" and runs sessions until done, v3.14.30819), and Automations (scheduled or event triggers from Linear, Jira, Slack, PagerDuty and others). | changelog v3.14.30819; `WEB/chunk-bots*`, `AutomationsPage`, `PlaybooksPage`, `ScheduleEditorPage` | from docs + binary |

## 6. Agent sessions (deep section)

### 6a. Inventory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Agent Command Center | The default view for managing every local, cloud and ACP agent. Switch with Agent/Editor mode (Cmd/Ctrl+G). It can be split into its own window (`devin.agentWindow.location`), and any number of agent windows can run. | https://docs.devin.ai/desktop/agent-command-center.md; changelog v3.8.20 | from docs |
| Kanban (board) view | "Kanban-style view showing all local and cloud agent sessions, organized by status" (Windsurf 2.0, v2.0.44). Commands "Open Agent Kanban View" and "Open Agent List View". UI has "Board view" and "List view". The list view supports batch archive. | changelog v2.0.44, v3.9.19, changelog-next; strings in `rea/windsurf/spaces-kanban-strings.txt`; `WEB/chunk-IconKanbanView-*` | from docs + binary |
| Session status model | The states shown in the app are Draft, Working, Idle/Resting, Needs attention ("Needs you"), Stopped and Unread. There are status colours (`windsurf.sessionStatus.{blue,green,orange,purple,red}`) and a status pill with predicted time to finish ("Stats for nerds", a critic model predicts the turn duration). | `WEB/chunk-session-lead-states-*`, `chunk-useSessionStatusPill-*`; `devin-ids.txt` | from binary |
| Highest-priority switching | Commands Switch to Highest Priority / Next / Previous Session jump to the session that most needs you. | `devin.cascade.switchToHighestPrioritySession` in `devin-ids.txt`; string "Switch to Highest Priority Session" | from binary |
| "Needs you" inbox | An inbox of approvals, decisions and PRs waiting on you, with snooze and reply. | `WEB/chunk-needs-you-card-*`, `InboxCard`, `useReviewInbox`; changelog v2.2.17 "agent inbox" | from binary + docs |
| Spaces | Group sessions, PRs, files and context into task-level Spaces, and switch Spaces to switch tasks (v2.0.44). Drag sessions onto Kanban cards to create Spaces. "New session in space". Space @-mentions. The Command Center follows the selected space (v3.8.20). | changelog v2.0.44, v3.4.22, v3.8.20; changelog-next | from docs |
| Spaces → parent sessions | **Changed in v3.11.212:** "Sessions grouped into Spaces now appear under a parent session." A migration prompt says "Your Spaces are becoming parent sessions" ("{done} of {count} Spaces"). So a Space is now a parent session with child sessions, plus a sidebar space header with rename and options ("Sessions and resources appear here."). | changelog v3.11.212; strings in `spaces-kanban-strings.txt`; ID `devin.desktopShell.spacesMigration`; `WEB/chunk-sidebar-space-header-*` | from docs + binary |
| Child sessions | Start a child session from a session's "More" menu. The app has "View parent session" / "View child sessions", a "Created by" link and an org setting "Allow auto-start of child sessions". Child Local sessions in SSH keep the parent summary. | changelog v3.11.212, v3.12.43; `webapp-en-strings.txt` | from docs + binary |
| Sidebar organisation | Filter, sort and group per workspace. Folders via right-click. Pin to sidebar. Sessions from the last 30 days by default. Archive and delete. A per-session cache gives an instant list on startup. | agent-command-center.md; changelog v3.9.19, v3.10.23, v3.7.25 | from docs |
| Session lock | While its agent runs, a session is read-only and greyed out. | agent-command-center.md | from docs |
| Background local sessions | Since v3.13.4, local sessions run in a background daemon. You can close or reopen the app without stopping a session, and open the same session in several clients (Desktop and CLI). The CLI has `devin daemon start/status/stop`. | changelog v3.13.4; `APP/extensions/windsurf/devin/share/man/man1/devin-daemon.1` | from docs + binary |
| Resume | Resume uses the original working directory. A reopened Local session keeps its folders. "Past Conversations". The CLI has `devin --resume` and `devin list` / `devin rm`. | changelog v3.5.17, v3.12.32; man pages `devin-list.1`, `devin-rm.1` | from docs + binary |
| Worktrees | The location picker offers Local, Worktree or Cloud, and remote SSH/WSL hosts. New or existing worktrees live in `~/.windsurf/worktrees/<repo>`. A **Merge** button brings changes back. A `post_setup_worktree` hook runs on create. Auto-cleanup over 19–20 worktrees was dropped in v3.11.212. | https://docs.devin.ai/desktop/devin-local/worktrees.md; cascade.md#worktrees; changelog v3.9.19 | from docs |
| Cloud agents (Devin) | Devin Cloud sessions each get their own VM (desktop, browser, computer use) and keep running with the laptop closed. They sync with app.devin.ai. "Remote ACP is disconnected" banner with reconnect. | https://docs.devin.ai/desktop/devin.md | from docs |
| Handoff local ↔ cloud | One click sends a local plan to Devin Cloud. `/handoff` carries repo, branch, conversation and uncommitted changes to a cloud VM. In reverse, it pulls the cloud PR branch back into a local session. The app renders handoff progress (`cognition.ai/cloudHandoff`, `windsurf.agentWindow.pendingSessionHandoff`). | devin.md; bundled `share/devin/docs/handoff.mdx`; `dist/acp/AGENTS.md` | from docs + binary |
| Remote agent hosts | Run agents on SSH or WSL hosts, with saved hosts and status dots. The transcript recovers after a reconnect. | changelog v3.10.23 | from docs |
| Subagents | Foreground or background subagents (`subagent_explore`, `subagent_general` or custom). Nested output with a running count (v3.13.4). Each can be stopped on its own. A permission grant covers the whole session tree. | bundled `subagents.mdx`; changelog v3.13.4, v3.8.20 | from docs + binary |
| Multi-user sessions | Slack multi-user cloud sessions show participant names. | devin.md | from docs |
| Boards (Cloud) | Shared team **Boards** of tickets with custom statuses, priorities, a plan file and a persistent "Board Manager Agent" session (shared or personal). See section 11. | `webapp-en-strings.txt`; `WEB/chunk-_boardId-*`, `BoardsPageShell`, `BoardNewSessionComposer` | from binary |

### 6b. Session continuity: how it addresses "too many sessions, odd names, where did I leave off"

- **Triage instead of a list.** Kanban by status, a "Needs you" inbox, colour status pills, unread markers and a "Switch to Highest Priority Session" command. Together these answer "what needs me now" without opening each session.
- **Grouping one level up.** Spaces were task-level groups. They are now *parent sessions* with child sessions, and a shared-context option seeds each new session with summaries of its siblings. This is the nearest thing to a "project with one long-running context".
- **Durable state outside the chat.** Plan files (`~/.devin/plans/`) can be @-mentioned into fresh sessions. Server-side send queues and the background daemon mean sessions survive app restarts and are reachable from Desktop, CLI and web.
- **Naming.** Titles are auto-generated, with injected context excluded so titles stay on-topic. Rename is easy. There is no evidence of automatic re-titling as work drifts.
- **Gaps.** I found no "resume where I left off" summary card, no cross-session memory for Devin Local (memories are deprecated), and no project-level dashboard beyond Spaces/parent sessions and Cloud Boards.

## 7. Artifacts / previews / deploys

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Browser previews | The agent proxies your dev server into an in-IDE browser pane or your system browser. You pick elements or console errors and they go into the prompt as @-mentions. Works for Devin Local, remote and ACP agents. | https://docs.devin.ai/desktop/previews.md; changelog v3.6.21 | from docs |
| Cloud app preview tab | URL bar, port switching, device sizes and element picker for cloud sessions. | changelog v3.11.212 | from docs |
| Files / Changes / Terminal tabs | A per-session file tree, a Changes tab with a "Since last seen" scope, and terminals on the session's machine. Previews PDF, CSV/TSV and media. | changelog v3.11.212, v3.13.4 | from docs |
| Session artifacts | The Cloud session has an artifacts section (recordings, attachments). | `WEB/chunk-session-artifacts.sections-*` | from binary |
| App Deploys (legacy) | Cascade could deploy to Netlify with a public URL. The "Deploy" entry point was **removed** in v3.10.23. | https://docs.windsurf.com/windsurf/cascade/app-deploys.md; changelog v3.10.23 | from docs |
| Codemaps sharing | Codemaps shared as browser links. | codemaps.md | from docs |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| @-mentions | Files, directories, terminals, rules, skills, MCP servers, codemaps, spaces, plans, DeepWiki and browser elements. The code-context category was removed in v3.10.67. | changelog v3.6.21, v3.10.67, v3.11.212; terminal.md | from docs |
| Slash commands | `/code /smart /ask /plan /bypass`, `/skill-name`, `/share`, `/handoff`, `/usage`, workflows. The keywords `megaplan`, `ultraplan` and `masterplan` force deep planning. | devin-local/modes.md | from docs |
| Images and files | Paste or drag images and files (also onto the New Session page). Drag Explorer items in as chips. | changelog v3.9.19, v3.12.43 | from docs |
| Add to chat | Select text in a transcript or editor and press Cmd/Ctrl+L. Send terminal selection. Send problems, or "Explain and Fix". | agent-command-center.md; terminal.md; cascade.md | from docs |
| Voice | Cascade voice input (speech to text). The app also has "Push to talk (Space)" / "Hold Space to talk", and Cloud "Voice mode" calls run on a separate model. | cascade.md#voice-input; strings in `spaces-kanban-strings.txt`; models.md (Voice mode call pricing) | from docs + binary |
| Ask-user questions | The agent can ask single- or multi-select questions (restored in v3.11.234). | changelog v3.11.234; `dist/acp/AGENTS.md` (`toolCallQuestions`) | from docs + binary |

## 9. Permissions, tool approvals, auto-run, sandbox

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Modes | **Code** (edits auto-approved), **Smart** (a fast model auto-approves "safe" actions; risky ones always ask), **Ask** (read-only), **Plan** (read-only, then a plan for approval), **Bypass Permissions**. **Autonomous** applies when sandboxed. Cmd/Ctrl+. cycles modes. | https://docs.devin.ai/desktop/devin-local/modes.md | from docs |
| Rule-based permissions | Deny > Ask > Allow rules over Read, Write, Exec, Fetch and MCP. Project, user and org scopes. Admin rules beat Bypass. Denials say which layer denied. | https://docs.devin.ai/desktop/devin-local/permissions.md; changelog v3.7.16 | from docs |
| Approval cards | Run once / allow for session / always. Edit the command before approving, or use the "wand" to have a model rewrite it. Keyboard shortcuts. Session grants cover subagents. | permissions.md; terminal.md | from docs |
| OS sandbox | Filesystem isolation from your permission scopes, plus network allow/deny lists. Admins can enforce it. `sandbox.excluded` lets chosen commands run outside it. | devin-local/overview.md#sandboxing; changelog v3.4.22 | from docs |
| Network access requests | Cloud "Allowlist N domains" cards, with inline grant or deny. | changelog v3.10.23, v3.5.17 | from docs |
| Symlink guard | Edit tools refuse to write through symlinks. | changelog v3.6.27 | from docs |
| Enterprise controls | Toggles for Devin Local, Quick Review, Adaptive, model allowlist, MCP/ACP registries, conversation sharing and more. | https://docs.devin.ai/desktop/controls.md | from docs |

## 10. Git / diff / PR / code review

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Agent diffs | Diff zones are off by default since v3.11.212 (edits apply directly). There is a Changes tab per session and a clickable `+X −Y` summary that opens a multi-diff. | changelog v3.11.212, v3.7.16 | from docs |
| Quick Review | A second agent reviews local changes (SWE-check, GPT-5.5 Review or Opus 4.7 Review). | https://docs.devin.ai/desktop/quick-review.md | from docs |
| Devin Review | Full PR review in Desktop tabs, with CI checks and "Agent Merge" options. | changelog v2.2.17, v3.9.19; nls string "Agent Merge checkbox" | from docs + binary |
| PR cards | Open Devin Review, Close PR, Checkout branch (finds local clones and worktrees). Archiving a cloud session can close its PRs. | changelog v3.9.19, v3.10.23 | from docs |
| AI commit messages | Sparkle button in the Git panel. | https://docs.devin.ai/desktop/ai-commit-message.md | from docs |
| Code scans (Cloud) | Security scans with a Findings view. | changelog v3.11.212; `RepoScanForm` chunk | from docs + binary |

## 11. Project management / task tracking (deep section)

### 11a. Inventory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Todo lists and plans | Cascade keeps a Todo list in the chat. A background planning agent refines a long-term plan, and you edit it by asking. ACP agents can stream `plan` updates. | cascade.md#plans-and-todo-lists; acp-custom.md | from docs |
| Plan mode with plan file | A read-only plan in a separate Markdown file (`~/.devin/plans/`), reviewable in a Plan Editor, with an **Implement** button. Implementing continues in the original session. One-click "send plan to Devin Cloud". | modes.md#plan-mode; changelog v3.8.20, v3.6.22, v3.14.30825; devin.md | from docs |
| Kanban of sessions | Sessions as cards in status columns: Desktop's own task board. | changelog v2.0.44 | from docs |
| Spaces / parent sessions as tasks | One Space = one task, holding sessions, PRs, files and context. Now modelled as a parent session. | changelog v2.0.44, v3.11.212 | from docs + binary |
| Devin Boards (Cloud, shown in the Agent Window) | Team boards of **tickets**: custom statuses (rename, recolour, reorder, default), a priority scheme, custom ticket fields, hidden columns, private or shared visibility, and sidebar subscriptions. A **board plan file**. "Board burn" and "Tickets by priority" charts. A persistent **Board Manager Agent** session (shared, or a personal one per member) that places tickets and can "reconcile ticket statuses now". Tickets can start sessions ("Devin gets the board and ticket context automatically"). Sessions attach to boards. A "Boards" session panel. | `rea/windsurf/webapp-en-strings.txt`; `WEB/chunk-_boardId-*`, `chunk-BoardsPageShell-*`, `chunk-BoardSettingsContent-*`, `chunk-useLeaveBoard-*` | from binary (not in Desktop docs) |
| Bots | Give a Bot an outcome. It plans and runs sessions until the work is done. It has a budget and an inbox preview. | changelog v3.14.30819; `WEB/chunk-bots*`, `BotInboxPreview` | from docs + binary |
| Linear / Jira / Slack / GitHub | Cloud integrations. Automation triggers on "Linear status changed", "Jira status changed" and "Board ticket updated". Linear badge and mention images. | `webapp-en-strings.txt`; `WEB/chunk-linear*`, `jira`, `slack` | from binary |
| Automations and schedules | Scheduled or event-triggered sessions with persistent memory. | `WEB/chunk-AutomationsPage-*`, `ScheduleEditorPage`; changelog v3.7.25 | from binary + docs |

### 11b. Notes for Warpcore

Cognition stacks project management in layers:

1. per-session plan files;
2. Spaces, now parent sessions grouping child sessions;
3. Kanban over session *status*;
4. in the Cloud web app embedded in Desktop, full Boards of *tickets* with a long-running manager agent.

The Board Manager Agent is the clearest example of "one long-running context per project". It is a persistent shared session tied to a board, with a plan file and ticket state that agents read and write.

## 12. Notifications, multi-device, collaboration, sync

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Agent notifications | One native OS notification when any agent finishes or needs input (`devin.agentNotifications`, off by default). | agent-command-center.md#notifications; `package.json` | from docs + binary |
| Inbox / notifications center | Cloud inbox, "Mark all as unread", notification types. | `webapp-en-strings.txt` | from binary |
| Multi-device | Cloud sessions sync with app.devin.ai (web), the server-side queue and the CLI. Local sessions are shared between Desktop and CLI through the daemon. Personal plugins sync to other devices. | devin.md; changelog v3.13.4, v3.7.16 | from docs |
| Collaboration | Multi-user Slack sessions, team-shared transcripts, shared boards, copy session URL, Devin Review. No live co-editing. | devin.md; changelog v3.8.20 | from docs |

## 13. Settings and customization

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Customize page | Tabs for Plugins, Skills, MCPs, Hooks, Rules and Subagents, with search. | customizations.md#customize; changelog v3.7.16 | from docs |
| Devin settings | Agents tab (enable or star agents), Devin Local allow/deny/ask lists, fonts and appearance, subagents toggle, agent environment variables. | devin-local/overview.md; changelog v3.11.212, v3.13.4 | from docs |
| Key settings found in the binary | `devin.agentNotifications`, `devin.spaces.shareContext`, `devin.acp.*` (shareTerminalContext, shareUserEdits, runSaveActions, remoteHosts, enabledAgents, agentEnv, agentPreferences, preferredAgent, diffZonesEnabled), `devin.agentWindow.location`, `git.showDevinWorktrees`. | `rea/windsurf/devin-ids.txt`; `APP/extensions/windsurf/package.json` | from binary |
| Migration | Imports Windsurf, VS Code and Cursor settings. Cascade Migration Wizard. `.windsurf/` → `.devin/` command. | FAQ; `package.json` commands | from docs + binary |

---

### Static-analysis artifacts (`scratchpad/rea/windsurf/`)

- `webapp-chunk-names.txt`: 3,529 route and component chunk names of the embedded Devin web app.
- `webapp-en-strings.txt`: English UI strings for boards, knowledge, inbox and status.
- `spaces-kanban-strings.txt`: Space, Kanban and voice strings.
- `devin-ids.txt`: 348 `devin.*`, `agentSessions.*` and `windsurf.*` IDs.
- `windsurf-ext-contributes.txt`: extension settings and commands.
- `ls-grpc-methods.txt`: language-server gRPC method names (noisy).
- `nls-agent-strings.txt`, `webapp-i18n-all.txt`, `boards-i18n-block.txt`: session, Space, Kanban and Board strings used in the Spotlight section.
- `rea-extension-js.json`: the REA `analyze-javascript-application` run on `extensions/windsurf/dist/extension.js` **failed** with `cleanup_incomplete`. The cause was that the process table could not be inspected (`spawn EPERM`) inside the Bash sandbox. It left a temp resource at `/tmp/claude-501/rea-javascript-analysis-aHQgf9`. All binary evidence above therefore comes from direct static extraction (Python string and i18n parsing, `strings`, `package.json`, man pages), not from REA's graph.
