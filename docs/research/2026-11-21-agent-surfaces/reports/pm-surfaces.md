# Project-management surfaces for agent work

Research date: 2026-11-21. Question: should Warpcore integrate Linear for agent work, or build its own issues, tasks and projects?

Confidence key: **High** = read in official docs, an API reference or the shipped app binary. **Medium** = official blog or changelog, or a secondhand summary of an official page. **Low** = inferred or third-party coverage.

REA note: `rea analyze-javascript-application` stopped at the end with `cleanup_incomplete` (the sandbox blocked its process-table check, `spawn EPERM`). It first needed `--integrity-policy record-and-continue`, because the unpacked native `.node` files don't match their declared hashes. Its partial output is in `rea/linear/analyze.md`. The REA strings below come from a direct static grep of `app.asar`. The full table of 198 desktop feature flags is in `rea/linear/desktop-flags.txt`. The app was never launched. Linear's desktop shell loads most of its UI from the web, so the binary mainly shows menu items and the feature-flag catalog.

---

## 1. Linear

### 1a. Agent platform (third-party and self-built agents)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Agent as app user | An agent installs as its own workspace "user" (OAuth `actor=app`). It can be @mentioned, delegated issues, comment, and work in documents. It can't lead or join a project. It isn't a paid seat. | https://linear.app/developers/agents (scopes `app:assignable`, `app:mentionable`) | High |
| Delegate (not assignee) | Assigning an issue to an agent fills the `delegate` field. The human stays the `assignee` and owner. The issue shows up in "My Issues" and in Agent-filtered views. | https://linear.app/docs/assigning-issues ; GraphQL `Issue.delegate` | High |
| AgentSession | One session per mention or delegation. Linear sets its state from the agent's last activity: `pending`, `active`, `awaitingInput`, `error`, `complete`, `stale`. Agents can also start one themselves (`agentSessionCreateOnIssue`, `agentSessionCreateOnComment`). | https://linear.app/developers/agent-interaction | High |
| AgentActivity | A typed timeline the agent posts into the issue: `thought`, `action` (tool + parameter + result), `elicitation` (a question for the human), `response` (final answer), `error`. A human reply is a `prompt`. `thought` and `action` can be `ephemeral`, so the next activity replaces them. | same page; mutation `agentActivityCreate` | High |
| Signals | `stop`: the human asks the agent to halt. `auth`: the agent asks the user to link an account (url, userId, providerName). `select`: the agent offers a list of choices, and the human can still answer in free text. | https://linear.app/developers/agent-signals | High |
| Agent plan | A checklist on the session (`plan[] {content, status: pending/inProgress/completed/canceled}`). Each update replaces the whole list. It is a technology preview. | agent-interaction page; `agentSessionUpdate` | High |
| External URLs | Links on the session ("Open in Warpcore", the PR URL). Setting one also keeps the session from being marked unresponsive. | `externalUrls`, `addedExternalUrls`; `externalLink` is deprecated | High |
| Webhooks | `AgentSessionEvent` with `created` and `prompted` actions. The agent must answer the webhook in 5 s and post an activity in 10 s. `promptContext` carries the issue, comments and guidance as ready-made text. Optional `PermissionChange` webhook. | agent-interaction and agents pages | High |
| Agent guidance | Markdown rules at workspace and team level (for example which repo, commit style, review process). Linear passes them to the agent in every session. Team rules win over workspace rules. | https://linear.app/docs/agents-in-linear | High |
| Repo suggestions | `issueRepositorySuggestions` ranks candidate repos for an issue, with a confidence score. | agent-interaction page | High |
| Delegation suggestions | The desktop app suggests delegating to the last agent you used on this device. | REA flag `issue-agent-delegation-suggestions` | High (flag exists; rollout unknown) |
| Agent self-orchestration | Agents coordinate their own work across tasks and sessions. | REA flag `agent-self-orchestration` ("Let agents coordinate their own work across tasks and sessions.") | Medium (flag only) |
| Agent context project | Coding agents read and update shared "field notes" in an Agent Context project through MCP. | REA flag `agent-context` | Medium (flag only) |
| Dynamic app users | Trusted issuers can create read-only app users. | REA flag `dynamic-app-users` | Medium (flag only) |

### 1b. Linear's own AI (Linear Agent and related)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Linear Agent chat | A built-in assistant (⌘J). Chats can be attached to issues, projects and documents. Desktop has "Agent chat…" in its File > New menu. | Changelog 2026-03-24 "Introducing Linear Agent"; REA menu id `desktop-create-agent-chat`, label `Agent chat…` | High |
| Agent kinds | The app has 3 agent kinds: `linearAgent` ("Linear Agent"), `codingAgent` ("coding sessions") and `agentAutomation` ("Loops"). | REA enum in `app.asar`: `names={codingAgent:'coding sessions',linearAgent:'Linear Agent',agentAutomation:'Loops'}` | High |
| Cloud coding sessions | Delegate an issue to Linear, and it writes and tests the change in a cloud sandbox with Claude Code or Codex, then opens a draft PR. It uses AI credits. BYOK (bring your own key) arrived 2026-11-12. It supports Claude Opus 5.5 / Fable 5 / Sonnet 5 and GPT-6. | https://linear.app/docs/linear-cloud-coding-agent ; changelog 2026-06-11, 2026-09-24 | High |
| Local coding sessions | Run coding sessions on your own computer through a standalone local worker. | REA flag `local-coding-sessions` ("Run coding sessions on your own computer through a standalone local worker.") | Medium (flag; not in public docs) |
| Code workspace | A dedicated workspace with a session sidebar for coding sessions. | REA flag `code-workspace` | Medium (flag) |
| Live diff | Shows a coding session's working-tree changes live. | REA flag `agent-session-live-diff` | Medium (flag) |
| Coding sessions in triage | Activity badges for sessions in the triage list. | REA flag `coding-sessions-visible-in-triage` | Medium (flag) |
| Loops | Scheduled or event-triggered Linear Agent automations (issue, project, PR, Slack and webhook triggers). Example: "when a bug hits Triage, find the cause and delegate a fix". | https://linear.app/docs/loops ; REA flags `loops-webhook-triggers`, `loops-pull-request-triggers`, `loop-subscriptions` | High |
| Triage Intelligence | Suggests the team, labels, assignee and duplicates for incoming issues, and can start agent work once an issue is triaged. | changelog; REA flag `triage-intelligence-flex` | High |
| Product Intelligence | Research and suggestions over the backlog. It has memory and asks clarifying questions. | changelog (Aug 2025 tech preview); REA flags `product-intelligence-memory`, `product-intelligence-clarification-requests` | Medium |
| Pulse | A feed that summarises updates, led by a one-sentence takeaway. | changelog 2026-04-16; REA flag `hide-feed-welcome-banner` ("Pulse") | High |
| Project updates / AI reports | Status updates on projects; AI-written reports for views. | MCP tool `save_status_update`; REA flag `ai-reports` | Medium |
| Diffs and reviews | PR review inside Linear: diffs, Guides that explain the code, "Linear Review" product review, evidence reports from agents, a picker for which agent fixes checks or comments, and PR reverts. | changelog 2026-10-08; REA flags `diff-review-agent`, `diffs-evidence`, `pull-request-agent-selector`, `diffs-guide-v2`, `review-previews` (Electron `persist:linear-review-previews`, limit of 8 previews); MCP tools `get_diff`, `submit_diff_review`, `merge_diff` | High |
| Agent memory | Linear Agent remembers personal facts and per-project memory. | REA flags `agent-personal-memory`, `ai-project-memory` | Medium (flags) |
| Agent messaging | Agents can open persistent private chats with a first message. | REA flag `agent-messaging` | Medium (flag) |
| Project agent | A background agent per project. | REA flag `project-agent` ("Enable the background project agent from the project developer command.") | Low-Medium (flag) |

### 1c. MCP and coding-agent integrations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Linear MCP server | A hosted server at `https://mcp.linear.app/mcp`, with a read-only endpoint at `/mcp/readonly`. It uses OAuth 2.1 or an API key. Tools cover issues, projects, comments, documents, diffs, releases and agent skills. | https://linear.app/docs/mcp ; connected `linear-personal` tool list | High |
| MCP v2 / shared connectors | An API-backed MCP v2, plus shared MCP connections for Linear Agent. | REA flags `mcp-v2`, `shared-mcp-connections`, `claude-mcp-ema` | Medium (flags) |
| Agent integrations | Integrations directory lists agents including Cursor, GitHub Copilot, Codex, Devin, Warp, Factory, Sentry, Tembo, Merlin (runs on a teammate's Claude Code/Codex). Claude reaches Linear via MCP / Claude connector and via Linear's own coding sessions. | https://linear.app/integrations/agents ; https://linear.app/enablement/guide/ai-agents ; https://cursor.com/docs/integrations/linear | Medium-High |

### 1d. Sean's workspace (read-only check)

| Item | Finding | Evidence |
|---|---|---|
| Project | "Warpcore" (P-SEA-2), Backlog, no milestones, 1 resource. Milestones W0–W7 are parked as issues in "Some Day". | `get_project` |
| Team key | **`SEA`** (team "Sean Sands"). `snds` is the workspace URL slug, not the team key. | `get_project` → `leadTeam.key` |
| Members | Sean, plus the built-in "Linear" user. **No third-party agent apps are installed.** | `list_users` |
| Agent skills | None. | `list_agent_skills` → `[]` |
| `linear-sy` gateway | Not reachable this session (sy-access refused: helper not registered). Not tested. | MCP connect error |

---

## 2. GitHub

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Copilot cloud (coding) agent | Assign an issue to Copilot, or start it from the Agents tab, chat, CLI, API or MCP. It works in an Actions sandbox and opens a PR. You can steer it with PR comments. | https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent | High |
| Agent HQ / mission control | One place to assign, steer and track several agents (Copilot, Claude, Codex) on github.com, VS Code, mobile and CLI. Third-party agents need Copilot Pro+ or Enterprise. | https://github.blog/news-insights/company-news/welcome-home-agents/ ; https://github.blog/2026-02-04-pick-your-agent-use-claude-and-codex-on-agent-hq/ | High |
| Agents tab per repo | Lists agent sessions next to Code, Issues and PRs. Public preview. | https://github.blog/changelog/2026-01-26-introducing-the-agents-tab-in-your-repository | High |
| Sessions on issues and boards | A session pill on an issue. Board option "Show agent sessions" (now on by default). A side panel shows progress and logs, and lets you steer. | https://github.blog/changelog/2026-03-26-agent-activity-in-github-issues-and-projects/ ; https://github.blog/changelog/2026-04-23-view-and-manage-agent-sessions-from-issues-and-projects/ | High |
| Projects boards | Table, board and roadmap views, custom fields, and a hierarchy view (GA March 2026). | https://github.blog/changelog/2026-03-19-hierarchy-view-in-github-projects-is-now-generally-available/ | High |
| Sub-issues, issue types, dependencies | Up to 100 sub-issues per parent. Up to 25 org-level issue types. Blocked-by links. All available from the `gh` CLI since June 2026. | https://github.blog/changelog/2026-06-10-manage-sub-issues-types-and-dependencies-from-github-cli/ | High |
| Integrations | Copilot sessions can start from Jira, Slack, Teams, Azure Boards, Linear and Raycast. Automations can run on a schedule or on events. | Copilot "start a session" docs page | High |
| No elicitation primitive | No typed "agent asks a question" object like Linear's. Questions show up as PR or issue comments. | Absent from the docs reviewed | Medium |

## 3. Jira / Atlassian

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Agents in Jira | Put an agent in the Assignee field of a work item, @mention it, or attach it to a workflow transition or a board column. Dragging a card into that column starts the agent. | https://support.atlassian.com/jira-software-cloud/docs/collaborate-on-work-items-with-ai-agents/ | High |
| Agent sessions panel | The agent's activity appears in the work item's "Agents" section and in Rovo chat history. Only the person who started it sees it until they "Publish" or "Draft comment". | same | High |
| Coding agents | Agents include the native Jira Coding Agent, Rovo Dev, and partners: GitHub Copilot coding agent, Claude, Cursor and Codex. | https://www.atlassian.com/software/jira/dev ; https://www.atlassian.com/blog/announcements/ai-agents-in-jira | Medium |
| Rovo Studio | Build custom agents and turn on the "Work item" surface for them. | support page above | High |
| Cost | Uses Rovo credits, with allowances from 2026-12-03 and pay-as-you-go above them. | support page above | High |
| Permissions caveat | Only the person who triggered an agent can talk to it, so sessions are personal rather than shared. | support page above | High |

## 4. Devin (Cognition)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Sessions | Each task is a session with a `title`, `tags`, an origin and a status. The SDK statuses are `working`, `blocked`, `paused`, `finished`, `queued`, `stopped`. v3 also has `waiting_for_user`. You can search and filter sessions by tag, playbook, origin, user and time, and you can message, archive (sleep) or terminate them. | https://docs.devin.ai/sdk/reference/variables/SessionStatus.md ; https://docs.devin.ai/api-reference/v3/sessions/get-organizations-session | High |
| Playbooks / Skills | Reusable task recipes, which can be made from a successful session. They are now also called "Skills". | https://docs.devin.ai/integrations/linear ; https://docs.devin.ai/release-notes/overview.md | High |
| Knowledge | Durable facts Devin applies across sessions. Devin suggests new knowledge items, and humans review them. | Devin docs (knowledge suggestions) | Medium-High |
| Linear integration | Assigning or @mentioning Devin starts a session. `@skills:` labels pick a playbook. Triggers can filter by team, label or status. Devin posts to Linear's agent session (activity feed, todo list as Linear's **plan**, the stop signal puts it to sleep) and adds the PR and Devin session links as external URLs. | https://docs.devin.ai/integrations/linear | High |
| Jira integration | Assign tickets to the Devin service account, or use playbook labels. Enterprise setups map Jira projects to Devin orgs. | https://docs.devin.ai/integrations/jira.md | High |
| Slack | Start and steer sessions from Slack threads. | https://docs.devin.ai/integrations/overview | Medium |

---

## 5. Cross-surface pattern

Every surface has converged on the same shape:

1. **Work item.** Issue, work item or ticket.
2. **Human owner plus agent doer.** Linear's `assignee` + `delegate`; GitHub and Jira's assignee.
3. **Session per run.** It has a status, a live activity log, an "agent needs you" state, a stop control, and links out to the PR and the agent's own UI.
4. **Steering by reply.** You comment or prompt into the session.
5. **Standing guidance.** Linear guidance, Devin knowledge and playbooks, Jira Studio.

Linear has the richest **typed** protocol of the four: `elicitation`, `select`, `auth`, `plan` and `awaitingInput`. GitHub and Jira mostly show logs and comments. Devin is an agent with its own session UI, and it uses Linear as one of several front doors.

---

## 6. Linear vs built-in for Warpcore

### What Linear's agent API gives Warpcore for free

- **One issue, many sessions, each with status.** Linear computes `pending → active → awaitingInput → complete/error/stale` from the activities Warpcore posts. "Which session has what" becomes the issue list filtered by Agent = Warpcore.
- **"Needs you" inbox.** An `elicitation` sets `awaitingInput`, and Sean gets a Linear notification on Mac, Windows, iPhone and iPad. `select` gives ready-made choice buttons. This maps directly to Warpcore's approvals.
- **"Where I left off".** The activity log, plus `response` and `plan`, keeps the last state on the issue, outside any one chat.
- **Mature PM features at no cost.** Boards, cycles, projects, sub-issues, relations, triage, mobile apps, search, and Pulse/project updates. Agents aren't billed as seats.
- **Agent guidance** per workspace or team, passed in `promptContext`.
- **Stop signal** and **external URLs.** "Open in Warpcore" links back from every session.
- **Interop.** The same issue can also be delegated to Linear's coding agent, Devin, Cursor or Copilot. Warpcore becomes one of several agents rather than the only one.
- **Monitor drafts already exist.** Filing them is a small step.

### What it can't do

- **Offline or local-only.** Linear is cloud SaaS. With no internet there is no board. Webhooks need a public HTTPS endpoint, so a self-hosted Warpcore needs a tunnel or a relay.
- **Fast feedback tied to Linear's clock.** The webhook must be answered in 5 s and an activity posted in 10 s, or the session is marked unresponsive. A local engine that is asleep or busy will look "stale".
- **Sessions that aren't issues.** Linear sessions hang off an issue or a comment. Exploratory chats, cross-project sessions and "one session touching three projects" don't fit. Most of Sean's sessions start as chats, not issues.
- **Synapse concepts.** Claims (locks on files or tasks), handoffs between sessions, the session registry, device and identity routing, and sy-access tool rules have no field in Linear. At best they become labels or comments, and Linear won't enforce them.
- **Privacy.** Every thought and action posted becomes Linear data. Local file paths, employer-adjacent context and anything sensitive would leave the machine. Warpcore would need a redaction layer.
- **Agent limits.** An agent can't be a project lead or member. Plan updates replace the whole list. The plan is still a technology preview.
- **Rate and API limits**, and rework if Linear changes the API (`externalLink` was already deprecated once).

### Cost and lock-in

- **Money.** Building an agent is free, and agents aren't seats. Linear Agent, coding sessions and Loops use AI credits. Warpcore posting its own activities does not. Sean's plan tier and any issue-count limit on the free plan need checking (not verified here).
- **Lock-in.** Moderate. Issues export, but the session and activity history is in Linear's format. Lock-in stays low if Warpcore keeps its own copy and treats Linear as a view.
- **Build cost.** The Linear agent is a small integration: OAuth app, webhook receiver, activity poster. Most of it can run through the existing `linear-sy` gateway. A full built-in issue tracker is a large, ongoing product: boards, mobile, notifications, search.

### Recommendation: hybrid, local first

**Build a thin task model inside Warpcore and Synapse, and mirror it to Linear as an agent. Don't build a Linear clone.**

1. **Built-in (the source of truth, works offline).** A small `Task` record kept in Synapse next to its sessions and claims. Fields: `id, title, project, status (working / needs-you / blocked / done / parked), sessions[], claim, last-step summary, next-step, linearIssueId?`. Every Warpcore session belongs to a task. A session without one becomes an "Inbox" task. This solves "which session has what / where did I leave off" even with no internet. Show it as a Warpcore list grouped by status, with "needs you" at the top. Use Unicron components.
2. **Linear sync (optional, per project).** Register Warpcore as a Linear agent app (`actor=app`, `app:assignable`, `app:mentionable`, AgentSessionEvent webhooks) through `linear-sy`.
   - **Out:** session start → `agentSessionCreateOnIssue`; progress → `thought` / `action` (ephemeral); approvals → `elicitation` + `select`; finish → `response`; plan → `plan`; links → `externalUrls` ("Open in Warpcore", PR).
   - **In:** delegate or @mention in Linear → `created` webhook → a new Warpcore task and session; a reply → `prompted` → a message into that session; `stop` → interrupt.
   - Keep the monitor's drafted issues as drafts until Sean approves them, then file them in team `SEA`, project Warpcore.
3. **Keep Synapse-only data local.** Claims, handoffs and device routing stay in Synapse. Linear gets only a redacted summary line ("claimed by session X on Mac").
4. **Webhook path.** Linear webhooks need a public HTTPS endpoint, so they go through the existing gateway or a relay. When Warpcore is offline, the relay queues events and posts a `thought` ("queued; Warpcore offline") before the 10 s limit.

This gives Sean Linear's notifications, mobile apps and boards for work that is issue-shaped. Synapse keeps local, cross-project and offline sessions plus claims. Warpcore owns one small model that can drop or swap the Linear mirror (GitHub sessions, Jira) later without a rewrite.

**Not recommended:**
- **Linear-only.** It breaks offline use and chat-first sessions, and it can't hold Synapse claims.
- **A full built-in tracker.** It is months of work to rebuild what Linear already gives free, for one user.

### Open checks before building

- Sean's Linear plan and its limits (issue cap, API rate limits).
- Whether `linear-sy` can hold an `actor=app` OAuth token next to the personal one, and how it can receive webhooks.
- Whether the `local-coding-sessions` flag (a local worker) ships publicly. It could overlap with Warpcore's runner.
