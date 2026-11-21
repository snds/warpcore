# Linear desktop app: feature inventory as an agent and work surface

## Version and date checked

- **Checked on:** 2026-11-21.
- **App:** `/Applications/Linear.app`, version **1.32.8** (`Info.plist`, `package.json` name `@linear/desktop`). Electron. Never launched.
- **Extraction:** I unpacked `app.asar` with a small Python reader into `scratchpad/rea/linear/asar/`. The bundle holds only 9 files: `out/main/index.js` (852 KB), `out/main/server.js`, `out/preload/index.js`, `out/preload/review-preview.js`, a crash page, and native add-ons for Force Touch, haptics and swipe navigation.
- **What is local vs. remote:** `out/renderer/index.html` is **0 bytes**. The window loads `https://linear.app/auth/desktop` (`Constants-*.js`: `entryUrl`). So **every screen — issues, projects, Agent chat, Loops, Reviews, Pulse, settings — is the web app, served at run time.** The local shell adds only: menus, tabs and windows, the global command menu, OS notifications and dock badge, deep links, a localhost "open in desktop" bridge, local terminal launch for coding tools, a sandboxed PR-preview browser, a diagnostic recorder ("Flare"), auto-update, and trackpad gestures. The 198 feature flags (`linear/desktop-flags.txt`) are a catalog compiled into the shell, not proof of rollout.
- **Earlier work reused, not redone:** `rea/pm-surfaces.md` covers Linear's agent platform (app users, delegate field, AgentSession states, AgentActivity types, signals, plan, webhooks, guidance, MCP). This file references it as "PM §1a".
- **Sean's workspace (read-only MCP check):** workspace "Sean Sands" (`linear.app/snds`), one team **`SEA`**, two projects (Warpcore P-SEA-2, Personal Agent Engine P-SEA-1), both Backlog, no milestones, no initiatives, **no cycles**, no custom views. Team statuses are already agent-shaped: `Agent Todo` (unstarted), `Agent Working`, `Agent Needs Input`, `Agent Review` (started), `Agent Done` (completed), `Some Day`, `Standing` (backlog), `Duplicate`, `Canceled`.
- **Confidence:** **High** = shipped binary or official docs page. **Medium** = changelog, or a flag description only. **Low** = inferred.

Evidence shorthand: `main:` = `out/main/index.js`; `preload:` = `out/preload/index.js`; `flag:` = `desktop-flags.txt`; `docs/x` = `https://linear.app/docs/x`; `CL date` = `https://linear.app/changelog` entry.

---

## 1. Conversations (Linear Agent chat)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Linear Agent chat | Built-in assistant. Open with ⌘/Ctrl J. Answers questions about the workspace and code, and creates or updates issues, projects, milestones, initiatives. Works within your own permissions. | docs/linear-agent; CL 2026-03-24 | High |
| New agent chat from the menu | File > New > "Agent chat…" opens a chat from anywhere in the desktop app. | main: menu item `agentChat`, label `Agent chat…` | High |
| Multiple chats as tabs | Several open chats sit as tabs in the agent toolbar. Each tab shows unread and "working" state. | docs/linear-agent ("each open chat appears as a tab") | High |
| Chat history | Past chats grouped by recency; related chats surface on the page you are viewing. | docs/linear-agent; flag `agent-home-recent-chats` | High |
| Agent home and nav tab | Agent gets its own tab and chat-history sidebar in the new navigation; full-page "Agent home". | flags `agent-new-nav-entrypoint`, `agent-home-recent-chats`; preload route `agent` | Medium |
| Chat beside the thing it links to | Chat opens next to the linked issue or project; open chats listed in the sidebar. | flag `agent-split-view` | Medium |
| Several chats per entity | An issue or project can switch between more than one attached chat. | flag `entity-multiple-agent-chat` | Medium |
| @Linear in comments | Mention @Linear in issue, document or update comments, or inline in project descriptions, to get in-place help. | docs/linear-agent | High |
| Suggested agent actions in composers | Comment composers on issues and PRs suggest specific agent actions. | flag `agent-comment-thread-suggested-response` | Medium |
| Streaming and tidy history | Answers stream; tool calls and thinking show while working and hide afterwards. | flags `ai-conversation-turn-streaming`, `hide-tool-calls` | Medium |
| Unread chats across devices | Unread private chats from other devices appear in the toolbar on reconnect. | flag `show-unread-agent-chats-from-other-devices` | Medium |
| Agent in Slack and Teams | Mention @Linear in Slack or Microsoft Teams to create issues or ask questions from the thread. | docs/slack; docs/microsoft-teams | High |
| Agentic search | Opt-in agent mode for workspace search. | flag `sid-search-agent` | Medium |

## 2. Projects and workspaces (the PM model)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Workspace | Top container (one URL slug, one data region US/EU). Desktop keeps several workspaces loaded per window for instant switching. | docs/security (regions); preload `switchWorkspace`; flag `desktop-workspace-views` | High |
| Teams and sub-teams | Teams own issues, statuses, labels, cycles, triage. Sub-teams inherit settings. Team key prefixes issue IDs (`SEA-12`). | docs/teams; flag `team-settings-improvements` | High |
| Issues | The unit of work: title, description, status, priority, estimate, labels, assignee, **delegate (agent)**, due date, project, milestone, cycle. | docs/assigning-issues; MCP `save_issue` | High |
| Workflow statuses | Per-team named statuses grouped into fixed types: triage, backlog, unstarted, started, completed, canceled, duplicate. | MCP `list_issue_statuses` (Sean's SEA); flag `status-type-grouping` | High |
| Sub-issues and relations | Parent/child issues; blocks / blocked-by / related / duplicate. | docs/linear-to-linear ("sub-issues and issue relationships"); flag `simplify-mark-as-relation-direction` | High |
| Projects | Time-bound bodies of work with lead, members, status, start/target date, documents, resources, updates. Projects can span teams. | MCP `save_project`; CL 2026-09-24 (project lead teams, team project statuses) | High |
| Project milestones | Stages inside a project. | MCP `save_milestone`, `list_milestones` | High |
| Initiatives | Groups of projects (with sub-initiatives) for company goals; teams can lead initiatives. | CL 2026-08-13 "Team initiatives"; flag `insights-initiative` | High |
| Cycles | Fixed-length team sprints that issues roll through; auto-rollover. | MCP `list_cycles`; docs/linear-agent ("cycle at risk of rolling over") | High |
| Views and favorites | Saved filtered views (issues, projects, initiatives), list/board/split layouts, pinned views, favorite folders. | MCP `list_custom_views`; flags `split-layout`, `board-split-panel`, `pin-views`, `live-favorite-folders` | High |
| My Issues | Personal view of assigned and delegated issues. | docs/assigning-issues; preload route `my-issues` | High |
| Documents | Rich docs attached to projects, initiatives, teams or the workspace; sub-documents; folders; math, tables, diagrams. | MCP `save_document`; flags `sub-documents`, `workspace-documents`, `project-initiative-resource-folders`, `math-block`, `agent-diagrams` | High (docs exist) / Medium (newer flags) |
| Meeting notes | Meetings with transcripts and derived metadata. | flag `meeting-notes` | Medium |
| Templates | Issue, project and document templates; project templates can carry dependencies. | MCP `list_templates`; flag `project-template-dependencies` | High |
| Triage | Inbox-like queue per team for incoming issues; triage responsibility schedules; triage rules (Business+). | docs/assigning-issues; MCP `get_triage_responsibility`; CL (shift coverage) | High |
| Customer requests | Link customer feedback (from Intercom, Zendesk, Slack, Salesforce…) to issues and projects; customer records with tier, revenue, owner. | File > New > "Customer request…" (main); flags `customer-request-sidepanel`, `customer-signals`, `insights-customers-slice` | High |
| Asks | Intake from Slack (emoji 🎫, `/asks`, @Linear Asks) or web forms into a team's Triage, with a synced thread. | docs/linear-asks-slack | High |
| Releases | CI/CD pipelines (continuous or scheduled) group shipped issues into releases; release notes and changelog generated by the agent. | docs/releases; MCP `list_release_pipelines`, `save_release_note` | High |
| Dashboards and Insights | Charts over issues, projects, initiatives, reviews; widgets (text, progress). | preload route `dashboards`; flags `dashboard-*`, `insights-*`, `progress-chart` | High |
| SLAs and automations | Priority SLAs; workflow automations (e.g. on release or merge); "basic automations" at workspace/team level. | flags `priority-sla-quick-filters`, `lin-73921-deterministic-automations`; docs/releases | High / Medium |
| Desktop "New" menu | File > New: Issue…, Project…, Initiative…, Agent chat…, Document…, Customer request…; ⌘N is contextual. | main: menu ids `issue`, `project`, `initiative`, `agentChat`, `document`, `customerRequest`, `contextual` | High |

## 3. Memory

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Skills | Save a good chat workflow as a reusable skill; also via MCP. | docs/linear-agent ("Skills"); MCP `list_agent_skills` (Sean: none) | High |
| Agent guidance | Workspace and team rules passed to every agent session. | PM §1a; docs/agents-in-linear | High |
| Personal memory | Linear Agent saves personal memories, shown in personalization settings. | flag `agent-personal-memory` | Medium |
| Project memory | AI memory per project. | flag `ai-project-memory` | Medium |
| Product Intelligence memory | Memory and clarifying questions for the backlog research feature. | flags `product-intelligence-memory`, `product-intelligence-clarification-requests` | Medium |
| Agent Context project | Coding agents read and write shared "field notes" in a dedicated project through MCP. | flag `agent-context` | Medium |
| Repo `skills.md` | Coding agent reads a repo's `skills.md` and tool-version config. | docs/linear-cloud-coding-agent | High |

## 4. Models

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Coding-session model choice | Admin picks the model: default "Auto" = GPT-6 Sol; also Claude Opus 5.5, Fable 5, Opus 5, Opus 4.8, Sonnet 5; GPT-6 Luna, GPT-5.x. Adaptive routing; open-weight support. | docs/linear-cloud-coding-agent; CL 2026-09-24 | High |
| Reasoning effort | Workspace effort selector for coding sessions; per-loop reasoning level. | flag `coding-session-effort-workspace-setting`; CL 2026-10-22 | High |
| BYOK | Bill model usage to your own Anthropic org, Bedrock, OpenAI or a custom Messages/Responses endpoint. Sandbox time still uses Linear credits. | docs/linear-cloud-coding-agent; CL 2026-11-12 | High |
| Loop model picker | Choose a model per loop. | flag `loops-model-picker` | Medium |
| AI credits and usage explorer | Prepaid workspace balance; spend by team, feature, source, session; spend limits. Loop runs typically $0.07–$0.20. | docs/ai-credits; docs/usage-and-limits | High |

## 5. Tools: MCP, integrations, extensions

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| MCP connectors for Linear Agent | Add MCP servers (Granola, Notion, Figma…) to the agent; shared workspace connections; directory dialog. | docs/linear-agent; flags `shared-mcp-connections`, `mcp-connectors-dialog`; CL 2026-10-22 (Figma MCP) | High |
| Linear's own MCP server | Hosted at `mcp.linear.app/mcp` (+ `/readonly`). | docs/mcp; PM §1c | High |
| Open issue in a coding tool | "Work on issue" (W then O, or ⌘⌥.) opens the issue in Claude Code, Codex, Cursor, Amp, OpenCode or a custom tool, with the issue data and a custom prompt. "Copy as prompt" also. | docs/assigning-issues; docs/code-and-reviews | High |
| **Local terminal launch (desktop-only)** | The desktop app runs an allow-listed CLI (`amp`, `claude`, `codex`, `opencode`, `custom`) in a local terminal (Ghostty, Warp, iTerm, Terminal; PowerShell on Windows). A custom script is set in `~/.linear/coding-tools.json` and receives `{{prompt}}`, `{{workDir}}`, `{{issue.identifier}}`, `{{issue.branchName}}`, `{{project.name}}`, `{{pullRequestComment.id}}`, also as `LINEAR_*` env vars. | main: `gV=["amp","claude","codex","custom","opencode"]`, `mV="~/.linear/coding-tools.json"`, `KNOWN_TERMINAL_APPS`, IPC `runTerminalCommand`, `getInstalledTerminalApps`, `ensureCustomTerminalConfig`; preload route `open-in-terminal` | High |
| Choose folder or file | Desktop file/folder picker (used for the working directory). | preload `selectFolderOrFile` | High |
| Built-in integrations | GitHub, GitLab, Slack, Microsoft Teams, Figma, Intercom, Zendesk, Salesforce, Jira sync, Sentry, Trunk, Graphite, Origin, Cursor and Copilot. | flags `gitlab-*`, `jira-sync-*`, `intercom-*`, `salesforce-chatter-comment-sync`, `trunk-merge-queue-status`, `origin-integration`; docs/code-and-reviews (Graphite) | High |

## 6. Agent sessions (deep section)

### 6a. Inventory

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Three agent kinds | Linear Agent (chat), coding sessions, Loops. | REA enum `linearAgent / codingAgent / agentAutomation` (PM §1b) | High |
| Delegate an issue | Assign an issue to an agent (Linear or a third-party app) as **delegate**; the human stays assignee. Suggestion uses the last agent picked on this device. | docs/assigning-issues; flag `issue-agent-delegation-suggestions` | High |
| Agent session on the issue | Each delegation or @mention opens a session shown on the issue: live activity (thoughts, actions, questions, final answer), plan checklist, external links, a stop control. States: pending, active, awaitingInput, error, complete, stale. | PM §1a (developers/agent-interaction) | High |
| "Needs you" | When an agent posts an elicitation the session goes `awaitingInput` and you get an Inbox and push notification; "you'll be notified when your input is needed". "Agent finished" notifications too. | docs/linear-cloud-coding-agent; changelog (Inbox "Agent finished") | High |
| Cloud coding sessions | Linear writes and tests code in a cloud sandbox with Claude Code or Codex, can run browser tests and screenshots, and opens a draft PR. Steer by chatting in the session. | docs/linear-cloud-coding-agent; CL 2026-08-20 | High |
| Coding environments | Per-repo setup: runtimes, env vars, secrets, prepare script, files, custom guidance, agent+model, sandbox size (S–XL). One repo per environment. | docs/linear-cloud-coding-agent; flags `code-environment-secrets`, `lin-85518` (snapshots) | High |
| Dev server preview, SSH | Preview dev servers inside the sandbox; SSH into the sandbox. | flags `coding-session-dev-server`, `lin-84604` | Medium |
| Live diff | Session's working-tree changes shown live. | flag `agent-session-live-diff`; CL 2026-10-08 ("real-time code changes") | High |
| Code workspace | Coding sessions open in a dedicated workspace with a session sidebar. | flag `code-workspace` | Medium |
| Local coding sessions | Run coding sessions on your own computer through a standalone local worker. | flag `local-coding-sessions` | Medium (flag only) |
| Agent-started sessions | Linear Agent can start and prompt coding sessions itself; trusted external sources can start them. | flags `linear-agent-direct-coding`, `coding-session-trusted-external-source` | Medium |
| Sessions in triage | Coding-session activity badges in the triage list. | flag `coding-sessions-visible-in-triage` | Medium |
| Mobile steering | Review diffs, comment, and steer coding sessions from iOS/Android. | CL 2026-07-30, 2026-11-05 | High |
| Loops | Agent automations on a schedule or on events (issues, projects, initiatives, cycles, releases, PRs, Slack messages, per-loop webhook). Built by prompt, template or form; run history; can be continued as a chat; can start coding sessions. | docs/loops; flags `loops-webhook-triggers`, `loops-pull-request-triggers`, `loop-run-history-graph`, `workspace-loop-templates`; preload route `agent-loops` | High |
| Agent self-orchestration | Agents coordinate their own work across tasks and sessions. | flag `agent-self-orchestration` | Medium (flag only) |
| Project agent | Background agent per project. | flag `project-agent` | Low-Medium |
| Agent messaging | Agents open persistent private chats with a first message. | flag `agent-messaging` | Medium |
| Team can turn off sessions | Team settings can disable coding sessions and loops for members. | flag `workspace-managed-settings-v1` | Medium |

### 6b. Fit to Warpcore's "which session has what / where did I leave off"

- Linear ties a session to an **issue** (or a comment). Status, last answer and plan live on that issue, so "where did I leave off" is the issue page. Chats not tied to an issue live in Agent chat history.
- "Needs you" is a real, typed state (`awaitingInput`) feeding Inbox and push on every device. Sean's SEA statuses (`Agent Needs Input`, `Agent Working`, `Agent Review`) already mirror it at the issue level.
- No concept of claims, handoff between sessions, or device routing. Those stay in Synapse (PM §6).

## 7. Artifacts, previews

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Review previews (desktop) | A sandboxed browser view loads a PR's preview deployment inside Linear; reviewers pick page elements and attach them as context to an agent chat. Separate cookie jar, downloads blocked, permissions denied. | main: `persist:linear-review-previews`, IPC `reviewPreviewRequest/Event/SignIn`; preload `review-preview.js`; flag `review-previews` | High |
| Verification artifacts | Coding sessions attach screenshots and recordings to the review. | docs/linear-cloud-coding-agent | High |
| Agent evidence reports | Agents submit evidence reports on PRs. | flag `diffs-evidence` | Medium |
| Guide widgets | Generated widgets above each Guide section. | flags `diffs-guide-widgets(-ui)` | Medium |
| Agent diagrams | Agent generates and updates diagrams in documents. | flag `agent-diagrams` | Medium |

## 8. Input

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Command menu | ⌘K for every action. | docs/assigning-issues | High |
| **Global command menu (quick capture)** | Floating Linear command window from any app. Default shortcut **⌘⌥K** (Ctrl+Alt+K), re-bindable, can be turned off. Can grab a screenshot (macOS) while it hides itself. This is Linear's quick-capture path; there is **no menubar/tray icon**. | main: `XV.defaultAccelerator="CommandOrControl+Alt+K"`, config `globalCommandMenuEnabled`, `globalShortcut.register`, IPC `captureScreenshot`; flag `desktop-global-command-menu`; no `Tray` in bundle | High |
| Keyboard-first | Sequences like G then I (Inbox), G then R (Reviews), O then I, W then O; custom shortcuts in work. | docs/inbox; docs/diffs; flag `custom-keyboard-shortcuts-axel-wt` | High |
| Trackpad gestures (macOS) | Two-finger swipe back/forward; Force Touch press runs a shortcut (e.g. assign yourself); haptic feedback. | native modules `desktop-swipe-navigation`, `desktop-force-press`, `desktop-haptics`; flags of same names | High |
| Global paste and upload | Paste or upload files anywhere. | flag `hackweek-global-paste-and-upload` | Low |
| Slack and email intake | Asks, Slack @Linear, Teams @Linear. | docs/linear-asks-slack | High |

## 9. Permissions, approvals, sandbox

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Agent acts as you | Linear Agent only sees and changes what you can. | docs/linear-agent | High |
| Loop capabilities and access | Each loop shows its scope, reasoning level and permissions before creation. | docs/loops | High |
| Cloud sandbox | Coding runs in Linear's cloud sandbox; secrets only during preparation. | docs/linear-cloud-coding-agent | High |
| Signed commits | Workspace can require signed commits for coding sessions. | docs/code-and-reviews | High |
| Third-party app approvals; DPoP tokens | Admins approve apps; DPoP-bound OAuth tokens. | CL 2026-09-03; flag `oauth-dpop-bindings` | High / Medium |
| Desktop terminal allow-list | Only the listed CLI names run; custom script path must be absolute and executable. | main: `GV(n)` check, "Command not allowed" | High |

## 10. Git, diff, PR, code review (Linear Reviews / Diffs)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Reviews tab | PRs needing you, authored, participated; read diffs, CI, comment, approve, merge; synced with GitHub (and GitLab). | docs/diffs; flags `gitlab-review-actions`, `all-reviews-page`, `reviews-board-layout` | High |
| Guided reviews / Guide v2 | Story-format walkthrough of a big PR, block by block. | docs/diffs; flags `diffs-guide-v2(-ui)` | High |
| Linear Review | Linear's product-level review findings on PRs, with reply threads. | flags `diff-review-agent` ("Linear Review"), `diffs-review-agent-ui` | Medium-High |
| Agent picker for PR fixes | Choose which agent resolves checks, conflicts, review comments. | flag `pull-request-agent-selector` | Medium |
| Stacked PRs, revert, edit, check summaries | Stacks with review/CI/merge status; revert via draft PR; edit files in a diff; AI summaries of check logs. | CL 2026-10-08; flags `pull-request-revert`, `diffs-edit`, `pull-request-check-summaries` | High / Medium |
| Open PR in coding tool | Open a PR in a local coding tool. | flag `pull-request-open-in-external-app` | Medium |
| Branch → status | Copying the branch name or opening in a coding tool moves the issue to started and assigns you. | docs/code-and-reviews | High |

## 11. Project management / task tracking (deep section)

### 11a. Inventory

Core model is in §2. Agent and AI PM features:

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Triage Intelligence | Suggests team, project, assignee, labels and duplicates for triage issues (1–4 min), with reasons; can auto-apply; "Find suggestions" on any issue. Business+. | docs/triage-intelligence; flag `triage-intelligence-flex` | High |
| Triage rules delegating to agents | A rule can assign and delegate to an agent in one step. | docs/assigning-issues | High |
| Product Intelligence | Backlog research and suggestions, with memory and clarifying questions. | flags `product-intelligence-*`; CL Aug 2025 (preview) | Medium |
| Code Intelligence | Agent answers questions about connected repos, permission-aware; usable by non-engineers. Business+. | docs/code-intelligence | High |
| Pulse | Feed of project and initiative updates (For me / Popular / Recent), daily or weekly Inbox summaries, custom feeds, audio read-out. | docs/pulse; preload route `pulse` | High |
| Project and initiative updates | Status posts with health; agent can draft them. | MCP `save_status_update`; docs/linear-agent | High |
| AI reports / summaries | AI reports for views; comment-thread summaries. | flags `ai-reports`, `sparkles-comment-summaries` | Medium |
| Project drafting with agent | Linear Agent drafts a project. | CL 2026-09-03 | High |
| Agent-driven onboarding | Agent sets up a new workspace. | flag `agent-workspace-onboarding` | Medium |
| Method | Linear's published practice: build in cycles, write issues not user stories, scope small projects. | https://linear.app/method | Medium (not re-read this run) |

### 11b. Notes for Warpcore

- Linear's agent-facing objects are **Issue + AgentSession + AgentActivity + delegate**. Everything else (projects, cycles, milestones, initiatives) is grouping.
- Sean already models agent state as **team statuses**. Warpcore's status enum can map straight onto those five `Agent *` statuses.
- Cycles are unused in Sean's workspace. Warpcore does not need a cycle concept now.

## 12. Notifications, multi-device, sync, desktop-only

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Inbox | All notifications; Priority tab; snooze; reminders; J/K; 2,000 open max. | docs/inbox; CL 2026-09-03 | High |
| OS notifications with actions | Native notifications with action buttons; click opens the link. | main: `new _.Notification({…actions…})`, IPC `clientPushMessage`, `openNotificationSettings` | High |
| Dock badge / Windows overlay | Unread count on the macOS dock; overlay icon on Windows taskbar. | main: `app.dock.setBadge`, `windows-unread-overlay.ico`, IPC `setDockBadge` | High |
| Deep links | `linear://linear.app/issue/ENG-123` opens in the desktop app; tab reuse for the same page. | main: `setAsDefaultProtocolClient`, `resolveDeeplink`; docs/get-the-app; flag `desktop-deep-link-tab-reuse` | High |
| Web → desktop handoff | linear.app probes `127.0.0.1` ports 44450 / 18450 / 33234 (`/linear/check-url`, `/linear/open-url`) to open links in the app. CORS limited to linear.app. | `out/main/server.js`; docs/get-the-app | High |
| Tabs and windows | Tabs, New Window (⇧⌘N), reopen closed tab (⇧⌘T), always-show tab bar, window restore. | main: File menu; IPC `newTab`, `reopenClosedTabRequested`, `setAlwaysShowTabBar` | High |
| Offline | Local sync database (IndexedDB) queues changes and retries after reconnect, even across restarts. Docs call it a **failsafe, not a feature**; last write wins. Same on web. | docs/get-the-app; flags `postindex-store`, `sync-*` | High |
| Background suspend | Hidden workspace tabs suspend after 5 min; resume on show; system sleep/resume events. | main: `sH=3e5`, IPC `systemSuspend` (`workspaceHidden`), `systemResume`, `powerMonitor` | High |
| Linear Flare | Help > "Record or Stop Linear Flare": records a diagnostic trace and uploads it (gzip) to support. | main: `flareStart`…`flareUpload` | High |
| Auto-update | Background updates from `releases.linear.app`; can be disabled with `defaults write com.linear AutoUpdateDisabled`. | main `autoUpdater`; docs/get-the-app | High |
| Clear application data | App menu item; logs out all sessions and clears preview cookies. | main: `Clear application data…` | High |
| Mobile | iOS/Android: Inbox, issues, docs, Diffs, coding-session steering, review push. | docs/get-the-app; CL 2026-11-05; flag `ios-reviews` | High |
| Presence | Avatars of people viewing triage issues. | flag `lin-80123` | Medium |
| No menubar, no Linux | No tray/menubar item in the bundle; no Linux app. | bundle grep (no `Tray`); docs/get-the-app | High |

## 13. Settings and customization

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| AI & Agents settings | Enable/disable Linear Agent, cloud coding agent (per team on Enterprise), Code Intelligence, Triage Intelligence. | docs/linear-agent; docs/linear-cloud-coding-agent | High |
| Linear Code settings | Environments, inference (BYOK), agent configuration. | docs/linear-cloud-coding-agent | High |
| Code & reviews (personal) | Coding tools list, custom prompt template, terminal app (macOS), merge strategy, code theme, review notifications, signing key. | docs/code-and-reviews | High |
| Desktop prefs | Global command menu shortcut, hardware acceleration toggle, zoom. | preload `get/setCommandMenuSettings`, `setHardwareAccelerationDisabled` | High |
| Themes | Multiple named custom themes; high contrast and "differentiate without color" honored. | flag `multiple-custom-themes`; preload `shouldUseHighContrast`, `shouldDifferentiateWithoutColor` | High / Medium |
| Split settings | Personal settings in a modal, workspace settings full screen. | flag `split-settings` | Medium |

---

## Extensibility (for the cross-tool comparison)

| Surface | What it is | Evidence | Confidence |
|---|---|---|---|
| GraphQL API | The same API Linear's apps use; full read and write; real-time to all clients. Personal API keys with scoped permissions (read, write, admin, create issues/comments) and team limits. | docs/api-and-webhooks | High |
| TypeScript SDK | `@linear/sdk` wraps the GraphQL API. | linear.app/developers | High |
| Webhooks | Push on create/update for issues, comments, attachments, documents, reactions, projects, project updates, cycles, labels, users, SLAs; plus `AgentSessionEvent`. Admin-only to create. | docs/api-and-webhooks; PM §1a | High |
| OAuth apps | Build an integration with OAuth; can list in the Integrations Directory (250+ third-party; curated, "no hobby apps"). | docs/integration-directory | High |
| Agent apps | OAuth `actor=app` users that can be delegated, mentioned, and post typed activity. | PM §1a | High |
| MCP | Linear as an MCP server for outside agents; MCP connectors into Linear Agent and Loops. | docs/mcp; docs/linear-agent | High |
| Loops webhook trigger | A per-loop secret URL lets any system start a Linear Agent run. | flag `loops-webhook-triggers`; docs/loops | High |
| Coding-tool scripts | Local custom script via `~/.linear/coding-tools.json` with issue variables; custom URL links. | main bundle; docs/assigning-issues | High |
| Release CLI / GitHub Action | `linear-release` binary and `linear/linear-release-action`. | docs/releases | High |
| Attachments / unfurls | Integrations attach links to issues; Slack thread sync via `attachmentLinkSlack`. | docs/linear-asks-slack | High |
| **Plugins?** | **No in-app plugin system.** You cannot add UI panels, custom fields renderers, or code that runs inside the Linear client. Extension is all out-of-process: API, webhooks, OAuth/agent apps, MCP, Loops. (Linear does ship plugins *for other tools*, e.g. the Figma plugin.) | absence in bundle and docs; docs/figma | High (absence) |

---

## Linear concepts ↔ Warpcore task model

Proposed Warpcore `Task` (from PM §6): `id, title, project, status, sessions[], claim, lastStep, nextStep, linearIssueId?`.

| Warpcore concept | Linear concept | Map | Notes |
|---|---|---|---|
| Task | **Issue** | **1:1** | `linearIssueId` = issue UUID; show identifier (`SEA-12`). |
| Task title / description | Issue title / description | 1:1 | Put agent detail in a collapsible "Agent notes" block. |
| Task status `working` | Status `Agent Working` (type started) + session `active` | 1:1 | Sean's SEA team already has these. |
| Task status `needs-you` | Status `Agent Needs Input` + session `awaitingInput` (from an `elicitation`) | 1:1 | Drives Linear Inbox + push. |
| Task status `review` | Status `Agent Review` | 1:1 | Add to Warpcore's enum. |
| Task status `done` | Status `Agent Done` (completed) / session `complete` | 1:1 | |
| Task status `parked` | `Some Day` / `Standing` (backlog) | 1:1 (pick one) | `Standing` fits recurring work. |
| Task status `blocked` | Relation **blocked-by**, not a status | 1:many | Linear has no blocked status type; use a relation plus keep status. |
| Task status `queued` / not started | `Agent Todo` (unstarted) | 1:1 | |
| Cancelled | `Canceled` / `Duplicate` | 1:1 | |
| Session (one run) | **AgentSession** | **1:1** | Many sessions per issue, same as Warpcore. |
| Session steps / log | **AgentActivity** (`thought`, `action`, `response`, `error`; human `prompt`) | 1:1 | Mark progress `ephemeral`. |
| Approval / question | `elicitation` + `select` signal | 1:1 | |
| Stop | `stop` signal | 1:1 | |
| Next step / plan | Session **plan** (checklist) | 1:1 | Whole-list replace; tech preview. |
| Last step summary | Last `response` activity | 1:1 | |
| "Open in Warpcore" | Session `externalUrls` | 1:1 | Also PR URL. |
| Agent doing the work | Issue **delegate** (Warpcore as app user) | 1:1 | Human stays assignee. |
| Owner | Issue **assignee** | 1:1 | Sean. |
| Project | **Project** | 1:1 | Warpcore = P-SEA-2. |
| Workspace / repo scope | **Team** (key `SEA`) | many:1 | One team for now; Linear team ≠ repo. Repo goes on the session or `issueRepositorySuggestions`. |
| Sub-task | **Sub-issue** | 1:1 | |
| Milestone / phase | **Project milestone** | 1:1 | Sean's W0–W7 could become milestones. |
| Standing rules | Agent **guidance** (workspace/team) | 1:1 | Workspace rules stay source of truth; mirror a summary. |
| Recurring / triggered agent job | **Loop** | near 1:1 | Only if Warpcore wants Linear to run it; Loops run Linear's agent, not Warpcore. |
| Inbox task (no issue yet) | Linear Agent chat, or **Triage** issue | partial | Chat-first sessions don't need a Linear issue until promoted. |
| Claim / lock | — | none | Keep in Synapse; at most a comment or label. |
| Handoff between sessions | — | none | Keep in Synapse. |
| Device routing | — | none | Keep in Synapse. |
| Cycle / initiative | Cycle / Initiative | not needed | Unused by Sean today. |

**Bottom line for the model:** make Warpcore's `Task` = Issue, `Session` = AgentSession, step = AgentActivity, `status` = one of Sean's existing SEA team statuses, `owner` = assignee, `agent` = delegate, `project` = Project, `subtasks` = sub-issues, `milestone` = project milestone. Keep claims, handoffs and routing local.

---

### Evidence artifacts

- Extracted bundle: `scratchpad/rea/linear/asar/out/` (main, preload, review-preview, server).
- Flags catalog: `scratchpad/rea/linear/desktop-flags.txt`.
- Reader and grep scripts: `scratchpad/tools/unasar.py`, `scratchpad/tools/ctx.py`.

### Caveats

- The shell can't show what the web UI renders; most rows come from docs, changelog and flags. Flags say a feature exists in code, not that Sean has it.
- Product Intelligence has no current docs page that I found; it may be folded into Linear Agent and Code Intelligence.
- I did not re-fetch linear.app/method or the developers pages this run; those rows lean on PM §1a and the docs.
