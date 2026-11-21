# Agent managers in 2026: feature inventory

What this is: a feature-by-feature look at six products whose main view manages many agent sessions. They're compared against Warpcore, which is Sean's chat app coordinated by Synapse (session registry, handoffs, claims).
Research date: 2026-11-21. Sources: official docs, blogs, the archived Copilot Chat repo, and the locally installed Claude Code VS Code extension 2.1.281.

**Confidence key.** **High** means an official doc or the shipped code says it directly. **Med** means an official source implies it, or the source is older or a summary. **Low** means a third-party source, or the feature may since have changed.

**Caveat.** Several products changed shape in 2026:
- Antigravity 2.0 is now an "App"; its docs say the old standalone Agent Manager is leaving the IDE.
- VS Code's "Agent HQ" grew into the "Agents window".
- The Copilot Chat repo was archived on 2026-05-20 and merged into microsoft/vscode.

Rows marked "not documented" mean I found no official page, not that the feature is missing.

---

## 1. Google Antigravity (short; the deep dive is antigravity.md) + Jules + Gemini CLI

Antigravity, kept short:

| Feature | What it does | Evidence | Conf. |
|---|---|---|---|
| Sessions | Conversations sit in the sidebar under each project. Each one can have its own Git worktree. Subagents run in parallel. Remote Agents run on Google's machines. | https://antigravity.google/docs/projects ; https://antigravity.google/docs/features | High |
| "Needs you" | The original Agent Manager **Inbox** flagged a permission ask, a plan ready for review, or finished work. Today, Remote Control sends browser push for "done" and "needs input". | inbox: third-party course; push: features doc | Low / High |
| Overview panel | Lists what a conversation produced: Review +/−, Subagents, Background Tasks, Goals, Artifacts, Links. Running items always show. Each section shows up to 4 items. | https://antigravity.google/docs/side-panel | High |
| Artifacts | Task list, Implementation Plan, Walkthrough (with screenshots and browser recordings). Inline comments. A review policy decides whether plans need approval. | https://antigravity.google/docs/artifacts ; https://antigravity.google/docs/walkthrough | High |
| Knowledge | Agents save context to a knowledge base that later tasks reuse. Rules and skills hold durable instructions. | https://developers.googleblog.com/en/build-with-google-antigravity-our-new-agentic-development-platform/ | Med |

### Jules (async cloud agent)

| # | Feature | What it does | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | Each **task** is its own conversation. You can reopen it to review the plan or send feedback. | https://jules.google/docs/repo/ | High |
| 2 | Projects | Work is grouped by GitHub repo. The **repo view** lists all tasks for that repo. You enroll repos from the sidebar. | https://jules.google/docs/tasks-repos/ | High |
| 3 | Memory | Reads AGENTS.md at the repo root. Setup scripts configure the environment. | https://jules.google/docs ; https://jules.google/docs/environment/ | High |
| 5 | Tools / MCP | A small set of hand-picked MCP servers (Feb 2026). | third-party review | Low |
| 6 | Agent sessions | Many tasks run at once, each in **its own VM** with its own logs, setup and diff. Tasks started while you view another one run in the background. You can pause, resume or delete a task. | tasks-repos doc | High |
| 6a | Status | The repo view puts in-progress tasks on top and completed ones (with logs and diffs) below. **Failed and waiting tasks are flagged**. | repo doc | High |
| 7 | Plans | "Give me a plan", then you review and approve before code changes. A third-party source says plans may auto-approve unless `requirePlanApproval` is set. | https://jules.google/docs/review-plan/ | High / Low |
| 10 | Git / PR | Each task ends in a branch or PR on GitHub. | https://jules.google/docs/code/ | Med |
| 11 | Project management | Scheduled tasks, and suggested tasks that Jules proposes on its own. | https://jules.google/docs/scheduled-tasks/ ; https://jules.google/docs/suggested-tasks/ | High |
| 12 | Notifications | Browser notifications when a task completes or needs input. | https://jules.google/docs | High |
| — | CLI / API | The Jules Tools CLI and a REST API, for CI and Slack. | https://jules.google/docs/cli/reference | High |

### Gemini CLI

| Feature | What it does | Evidence | Conf. |
|---|---|---|---|
| Sessions | Saved automatically and scoped to a project. `gemini --resume` reopens the latest; `/resume` opens a session browser. | https://geminicli.com/docs/cli/session-management/ | High |
| Named checkpoints | `/resume save <tag>`, `list` and `resume <tag>`; `/chat` is an alias. Files are snapshotted before edits, separately from chat. | same; https://geminicli.com/docs/cli/commands | High |
| Memory | Project memory lives in GEMINI.md, managed with `/memory add`, `/memory show` and `/memory refresh`. Resuming reloads the current GEMINI.md, so edits made in between carry over. | same | High |
| Blog | "Pick up exactly where you left off", which is the same pain point Sean has. | https://developers.googleblog.com/en/pick-up-exactly-where-you-left-off-with-session-management-in-gemini-cli/ | High |

---

## 2. Warp (agentic development environment) + Oz cloud agents

| # | Feature | What it does | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | Agent conversations live inside terminal panes, and history is saved. A conversation can be shared as a link. | https://docs.warp.dev/agents/local-agents/interacting-with-agents/ | High |
| 2 | Projects / workspaces | Tabs and panes, each with its own working folder. There's no explicit "project" object; Warp Drive is the team space. | https://docs.warp.dev/terminal/windows/vertical-tabs/ | Med |
| 3 | Memory / knowledge | Rules apply globally or per project, across the app, CLI and cloud. **Warp Drive** stores Workflows (commands with parameters), Notebooks (markdown with runnable command blocks), Prompts and Env vars, and these feed agent context. Codebase context is a semantic index of Git-tracked files. | https://docs.warp.dev/agents/capabilities/rules/ ; https://docs.warp.dev/knowledge-and-collaboration/warp-drive ; https://docs.warp.dev/agents/capabilities/codebase-context/ | High |
| 4 | Models | A model picker, with notes on how long each provider keeps data. | https://docs.warp.dev/agents/inference/model-choice/ | High |
| 5 | Tools / MCP | MCP servers, which need your approval before each call. Computer use (screenshots, clicks). | https://docs.warp.dev/agents/capabilities/mcp/ ; https://docs.warp.dev/agents/capabilities/computer-use/ | High |
| 6 | Agent sessions | The **Agent Management Panel** sits top-right and has one row per local conversation or cloud run. Each row shows its source (Interactive, CLI, API, Slack/Linear, Scheduled) and status. Filters: source, day, creator, status. Personal and All tabs. Child agents show as pills (local) or as their own rows (cloud). | https://docs.warp.dev/platform/managing-cloud-agents/ | High |
| 6a | Status vocabulary | **Working**, **Blocked** (waiting on you), **Canceled**, **Failed**, **Success**. A parent's status reflects only its own work. | same | High |
| 6b | Vertical tabs | Each pane icon carries a badge: in progress (magenta clock), done (green check), error (red triangle), cancelled (gray), blocked (yellow, "waiting for approval"). An accent **unread dot** clears when you focus the pane. Third-party CLI agents (Claude Code, Codex, Gemini) get the same badges. | https://docs.warp.dev/terminal/windows/vertical-tabs/ | High |
| 6c | Naming | Double-click a tab to rename it. You choose what a pane row shows: last command or conversation title, folder, or Git branch. A "Summary" mode condenses a tab to up to 3 lines. Search covers title, folder, branch, PR label and diff stats. | same | High |
| 6d | Handoff | Three directions: local → cloud (forks the conversation and carries tracked and untracked changes), cloud → cloud (a follow-up in the same run; "Continue" for Claude Code and Codex runs), and cloud → local (`/continue-locally`; you review the branch or PR yourself). Best effort: it reports any changes it couldn't apply. Local → cloud works only for the Warp Agent. | https://docs.warp.dev/platform/handoff/ | High |
| 7 | Artifacts / plans | Planning produces an editable plan that runs step by step. A cloud run's shared session holds the prompt, plan, commands, logs and output. | https://docs.warp.dev/agents/capabilities/planning/ | High |
| 8 | Input | Terminal plus natural-language input, and voice. | interacting-with-agents doc | High |
| 9 | Permissions | Agent profiles set how much the agent may do without asking. | https://docs.warp.dev/agents/capabilities/agent-profiles-permissions/ | High |
| 10 | Git / diff / PR | Interactive code review of agent changes. Branch and worktree show per pane. The docs advise putting the session link in the PR. | https://docs.warp.dev/agents/local-agents/interactive-code-review/ | High |
| 11 | Project management | **Task Lists** are created automatically inside a conversation, shown as a chip at the bottom right. Item states: current ●, done ✔, not started ○, cancelled ■. A summary at the end explains skipped items. Slack and Linear can trigger runs. | https://docs.warp.dev/agents/capabilities/task-lists/ | High |
| 12 | Multi-device / notifications | In-app and system notifications for any CLI agent. The Oz web Runs page works on mobile. | https://www.warp.dev/blog/universal-agent-support-level-up-coding-agent-warp ; managing-cloud-agents | High |
| 13 | Settings | Appearance, tabs, profiles. | vertical-tabs doc | High |

---

## 3. GitHub Copilot in VS Code (short; the deep dive is copilot.md)

| Feature | What it does | Evidence | Conf. |
|---|---|---|---|
| Sessions | The **Agents window** (`code --agents`) has one list covering local, background and cloud sessions, grouped by workspace. Rows show name, last active, and a count of **unreviewed file changes**. "Done" or Archive hides finished sessions. | https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions ; https://code.visualstudio.com/docs/agents/run/agents-window | High |
| Status | Per-chat progress and unread flags. App-icon badge (preview). | manage-sessions | High |
| Handoff | "Continue In" moves a session to another target with its context. `/delegate` sends work to the cloud. | https://code.visualstudio.com/learn/foundations/agent-sessions-and-where-agents-run | High |
| Plans / tasks | `/plan` shows a review card with Implement, Approve only, Autopilot or Reject. The todo-list control tracks steps. Custom `.agent.md` agents can chain with handoff buttons. | https://code.visualstudio.com/docs/agents/run/planning ; https://code.visualstudio.com/docs/agent-customization/custom-agents | High |
| Mission control | The repo's **Agents tab** on github.com lists sessions with status and a link to the PR. | https://github.blog/changelog/2026-01-26-introducing-the-agents-tab-in-your-repository | High |
| Source | microsoft/vscode-copilot-chat, MIT, archived 2026-05-20, now in microsoft/vscode. | https://github.com/microsoft/vscode-copilot-chat | High |

---

## 4. Kiro (AWS)

| # | Feature | What it does | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | Chat sessions with checkpoints and rewind, in the IDE, CLI, Web and Mobile. | https://kiro.dev/docs/checkpoints/ | Med |
| 2 | Projects | A workspace is a folder. Specs live inside it. | https://kiro.dev/docs/specs/ | High |
| 3 | Memory / knowledge | **Steering** files in `.kiro/steering/` or `~/.kiro/steering/`, with inclusion modes always / fileMatch / manual (`#name`) / auto (matched by description). Foundation files are product.md, tech.md and structure.md. Reads AGENTS.md. **Memory**: titled entries carried across sessions, viewable and deletable; off by default. | https://kiro.dev/docs/steering/ ; https://kiro.dev/docs/memory/ | High |
| 4 | Models | A model picker. | https://kiro.dev/docs/models/ | High |
| 5 | Tools / MCP | MCP and permissions. | https://kiro.dev/docs/mcp/ | High |
| 6 | Agent sessions | "Run all tasks" builds a dependency graph and runs independent tasks in parallel **waves**. Web has an "autonomous mode". | https://kiro.dev/docs/specs/ ; https://kiro.dev/docs/web/autonomous-mode/ | High |
| 6a | Session rail | The IDE's **Agent Focus** session rail lists local projects and a Cloud Sessions section, ordered by recent activity, with **pin to top**. Cloud and local sessions share status indicators (states not defined in the docs). | https://kiro.dev/docs/cloud-sessions/ | High / Med |
| 6b | Naming | Cloud sessions can't be renamed in the IDE. The CLI's `/sessions rename <name>` (3.5.0+) does it. | same | High |
| 6c | Keeps running, approvals wait | The agent keeps working in the cloud sandbox while you're disconnected. A permission request waits for the next client that connects. | same | High |
| 6d | Handoff across surfaces | IDE → Web ("Open in Kiro Web"), IDE → CLI ("Open with Kiro CLI"), any → CLI (`kiro-cli --resume-id <id>`). Every session also appears in the Mobile list. Results come back as a PR. | same | High |
| 7 | Artifacts / specs | A spec is `.kiro/specs/<feature>/` holding requirements.md (written in EARS notation, a structured format for requirements) or bugfix.md, plus design.md and tasks.md. Flows: Requirements-First, Design-First, or Quick Spec (no approval gates). A **Review** button lets you comment on passages. | https://kiro.dev/docs/specs/ | High |
| 8 | Input | Chat, `#file` mentions, slash commands from manual steering. | steering doc | High |
| 9 | Permissions | Permissions page. Hooks can gate tools with PreToolUse. | https://kiro.dev/docs/permissions/ ; https://kiro.dev/docs/hooks/ | High |
| 10 | Git / diff | Not documented. | — | — |
| 11 | Project management | **Tasks are the unit of work.** tasks.md is a numbered checklist, and each task cites the requirement it serves. The IDE shows in-progress and completed live, and has a per-task "Start" button. Hooks can turn new tasks into tracker issues. | specs doc; requirement links: third-party guides | High / Med |
| 12 | Multi-device | A Mobile app with a spec viewer and sessions. | specs doc | High |
| 13 | Settings | Hooks are JSON in `.kiro/hooks/`. Triggers include PostFileSave, PreToolUse, PostToolUse and Stop. Actions are a shell command or an agent prompt. | https://kiro.dev/docs/hooks/ | High |

---

## 5. Amp (Sourcegraph) + Factory

| # | Feature | What it does | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | **Threads** have stable URLs (`T-…`). The agent writes the title, and you can rename it. The sidebar lists pinned threads first, then groups by project. **Labels**. Reference another thread with `@T-…`. **Handoff** ("Handoff and …") starts a fresh thread with the relevant context carried over. | https://ampcode.com/docs/threads | High |
| 2 | Projects / workspaces | Projects are private or workspace-wide, with setup scripts and secrets. A workspace holds members, threads, projects and billing. Admins set plugins, skills, MCP and keys once for everyone. | https://ampcode.com/docs/collaborate/workspaces | High |
| 3 | Memory / knowledge | AGENTS.md, skills and plugins. The **Read Thread** subagent summarizes past threads, and the agent can search them by keyword, file, author, label or date. | https://ampcode.com/docs/models-and-subagents | High |
| 4 | Models | A "Staff Pick" default and model routing. Plugin agents fix their own model. | same | High |
| 5 | Tools / MCP | MCP, toolboxes and plugins. Oracle (advisor), Librarian (reads outside repos), Finder (search). | same | High |
| 6 | Agent sessions | Task subagents run in parallel with separate contexts and return only a summary. **Agent to Agent**: one agent starts a thread, often in an **orb** (a cloud workspace), and asks it to report back. Child threads hang under the parent. The **Activity feed** filters all visible threads by time, status, author and project. | https://ampcode.com/docs/orbs/agent-to-agent ; threads doc | High |
| 6a | Status | Active, **Snoozed** (hidden and muted), **Archived**. Archiving a parent can also archive its children. | threads doc | High |
| 7 | Artifacts | Agents can edit an artifact from another thread and message that thread about the change. | threads doc | Med |
| 8 | Input | CLI, editor and native apps (iOS, Android, Mac, Windows, Linux). | https://ampcode.com/docs/apps | High |
| 9 | Permissions | Workspace roles, thread visibility controls, enterprise allowlists. | workspaces doc | High |
| 10 | Git | Orbs offer shipping and portals. | https://ampcode.com/docs/orbs/shipping | Med |
| 11 | Project management | Labels plus the Activity feed. No task board found. | — | Med |
| 12 | Multi-device | Native mobile apps, cross-client remote control, multiplayer threads (Viewer or Contributor roles). | https://ampcode.com/docs/cli/remote-control | High |
| 13 | Settings | CLI settings, workspace defaults. | — | High |

**Factory (droids), briefly:**
- **Sessions.** `/sessions` lists and reopens past sessions, which sync to the web app.
- **Specification Mode.** Shift+Tab or `--use-spec`. You approve the plan or keep refining it, and approved specs save to `.factory/docs`.
- **Custom droids.** Subagents defined in `.factory/droids/`.
- **Missions.** `/missions` opens a planning conversation that produces **features grouped into milestones, with success criteria**. Once you approve it, **Mission Control** tracks progress and shows which features are running. Each feature is checked by user-facing QA and retried if it fails, with a retry-limit warning. The orchestrator is an agent you can talk to mid-run to pause it, change direction or recover ("not fire-and-forget"). Source (High): https://docs.factory.com/missions/overview
- **Worktrees.** `--worktree` gives a session its own Git worktree.
- **Sources (High/Med):** https://docs.factory.ai/cli/user-guides/specification-mode ; https://docs.factory.ai/missions/overview

---

## 6. Claude Code for VS Code (extension 2.1.281), session list and tabs only

Evidence comes from `~/.vscode/extensions/anthropic.claude-code-2.1.281-darwin-arm64/`: `package.json` (contributes), `extension.js` and `webview/index.js`. No credential files were read.

| Feature | What it does | Evidence | Conf. |
|---|---|---|---|
| Sessions list view | An activity-bar view (`claudeVSCodeSessionsList`) behind the context key `claude-vscode.sessionsListEnabled`. | package.json `views.claude-sessions-sidebar` | High |
| Session tabs | Each session opens as an editor tab, a sidebar, or a new window. Commands: "Open in New Tab", "Open in Primary Editor", "Open in New Window", "Reopen Closed Session" (Cmd+Shift+T). `lockEditorGroups` keeps files out of Claude's tab group. | package.json commands/settings | High |
| Naming | "Rename Session Tab" command and a pencil "Rename session" button. Session metadata includes `summary`, `customTitle`, `firstPrompt`, `gitBranch`, `cwd`, `tag`. Remote sessions fall back to "Untitled". | package.json; extension.js session loader | High |
| Groups | User-made groups: "New group from N sessions", "Add to group", collapsible, plus `addSessionTabToGroup`. | webview/index.js menu builder | High |
| Status / "needs you" | List filter statuses: `needs_input`, `working`, `completed`, mapped from waiting / requires_action. Tab states: open or closed. Filter: `activeOnly`. | webview/index.js (`z41=["needs_input","working","completed"]`) | High |
| Tab icon state | Three logo variants. **pending** means a permission request is waiting. **done** means an unseen completion and the session isn't running. Otherwise plain. | extension.js `vC$` → `claude-logo-pending.svg` / `claude-logo-done.svg` | High |
| Unread | "Mark Session as Unread" / "Mark as read". Unread is stored per session. | package.json; `set_session_unread` | High |
| Archive | Archive one or N sessions, and unarchive. Auto-archive after 1, 2, 7 or 14 days of no activity (default 14). Open, running, waiting or unread sessions are never auto-archived. | setting `claudeCode.archiveInactiveSessions` | High |
| Search | "Search sessions…" filter box. | webview/index.js | High |
| Resume / switch | Context menu shows "Resume session" or "Switch to session" depending on whether the session is already open. Remote sessions can be **teleported** (pulled into local). | webview/index.js | High |
| Worktree | "Claude Code: Create Worktree" command. | package.json | High |
| Focus view | Hides tool calls and shows only prompts and answers. | setting `claudeCode.focusView` | High |
| Continue after reload | A restored session finishes the step a reload interrupted. | setting `claudeCode.continueAfterReload` | High |

---

## Deeper look: categories 6 and 11 side by side

| Surface | Many-session view | Naming | "Needs you" signal | Tie to tasks or specs |
|---|---|---|---|---|
| Antigravity | Sidebar per project; Overview panel per conversation (subagents, background tasks, goals) | Auto title, rename | Inbox (permission, plan ready, done), now browser push | Task list, plan and walkthrough artifacts per conversation; Goals |
| Jules | Task list per repo, background tasks | Prompt-based | "Awaiting plan approval", browser notification | One task = one VM = one PR |
| Warp | Agent Management Panel + vertical tabs | Rename tab; title / folder / branch display choice; 3-line Summary | **Blocked** (yellow) + unread dot | Per-conversation task list chip; Linear/Slack-triggered runs |
| VS Code Copilot | Agents window grouped by workspace; GitHub Agents tab | Session title plus per-chat titles | Unread dot, unreviewed-change count, app badge | Plan file with Implement buttons; todo control; session → PR link |
| Kiro | Specs pane; task list with live status | Spec = feature name | Task in-progress/completed; Stop-hook confirm | **Spec → tasks → requirements**, parallel waves |
| Amp | Sidebar (pinned → project) + Activity feed | Agent-written title, labels | Snooze mutes, Archive hides | Labels; handoff threads; child threads |
| Claude Code VS Code | Sessions list with groups + tabs | Summary / custom title / branch | needs_input filter + "pending" tab logo | None built in |

---

## Patterns worth stealing for Warpcore

### Session overview
1. **One list, every place agents run.** VS Code and Warp each merge local, background and cloud runs into one list, with filters for source, status and day. Warpcore's registry can do the same across machines and agent kinds.
2. **A per-session "what it made" panel.** Antigravity's Overview panel lists Review +/−, Subagents, Background tasks, Goals, Artifacts and Links. It shows at most four items per section and running items always show. This answers "where did I leave off" without reading the chat.
3. **Hide finished work by default.** VS Code ("Done") and Claude Code (auto-archive after N days) do this. Never auto-archive a session that is open, running, waiting or unread.
4. **Children nest under parents.** Warp shows child pills; Amp has child threads; VS Code has nested sessions. A parent's status reflects only its own work.

### Naming
5. **Auto title first, then the user's name wins.** Every product does this. Store `customTitle` apart from `summary`, as Claude Code does.
6. **Choose the label source.** Warp's "Pane title as" picks between title, folder and branch. A 3-line Summary mode is a good fit for a phone.
7. **Stable short IDs you can mention.** Amp's `@T-…` mentions, plus thread search by file, label and date. Synapse IDs could be typed into a prompt the same way.
8. **Labels or groups that you create.** Amp labels and Claude Code groups.

### Status and "needs you"
9. **A small fixed status set.** Warp uses Working, Blocked, Failed, Canceled, Success. Claude Code uses needs_input, working, completed. Give each one an icon, a color and a shape so it doesn't rely on color alone.
10. **Unread is its own flag, separate from status.** Warp's dot clears on focus; VS Code and Claude Code let you "Mark as unread" by hand.
11. **Count unreviewed changes.** VS Code shows how many changed files you haven't reviewed, and the count clears when you accept or undo them. It's a cheap "you owe a review" badge.
12. **Push only for "done" and "needs you".** Antigravity, Jules and Warp all do this. Add an Inbox view that collects permission asks, plans to review, and finished work (the original Agent Manager model).
13. **Snooze.** Amp's snooze hides a session and mutes it without archiving.

### Task linking
14. **Plan as a file with action buttons.** VS Code's plan card offers Implement, Approve only, Autopilot and Reject, and the plan opens as markdown you can comment on. Antigravity has artifact comments and Factory saves specs to `.factory/docs`.
15. **Spec → tasks → requirement backlinks, with parallel waves.** This is Kiro's model. It fits Synapse claims well: one claim per task, waves from the dependency graph.
16. **A task-list chip with 4 states** (Warp: current ● / done ✔ / not started ○ / cancelled ■), plus a closing summary that explains skipped items.
17. **Session ↔ PR link both ways.** GitHub's Agents tab links a session to its PR; Warp advises putting the session link in the PR.
18. **Handoff as a first-class verb.** Amp's "Handoff and …" starts a fresh thread with the context carried over. VS Code has "Continue In". Warp moves work to the cloud and back. This matches Synapse handoffs and cuts the number of long, stale sessions.
19. **Project-scoped durable context.** Kiro steering (always / fileMatch / manual / auto), Kiro Memory (titled entries, off by default, reviewable), and Antigravity Knowledge items. This is the "one long-running context per project" Sean wants, kept separate from chat history.
20. **Approvals wait for whoever connects next.** In Kiro, a cloud session keeps working while you're away, and a permission request waits for the next client to attach, from any device. This suits Synapse: one session, many viewers.
21. **Pin to top, sort by recent activity.** Kiro's session rail and Amp's sidebar both do this. It's a cheap fix for having too many sessions open.
22. **Milestones above tasks, with an orchestrator you can talk to.** Factory Missions group features into milestones with success criteria and QA each feature. Mission Control shows which features are running. This fits Warpcore's project-management layer.
23. **Every session lists its own failures.** Jules's repo view keeps in-progress work on top and flags failed and waiting tasks. Warp's handoff reports any changes it couldn't apply. Make failures visible in the list, not only inside the chat.
