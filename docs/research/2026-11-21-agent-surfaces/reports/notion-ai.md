# Notion AI — feature inventory (for the Warpcore comparison)

**Checked:** 2026-11-21.
**Desktop build inspected:** Notion 7.44.1 for Apple Silicon. Released 2026-11-19, build commit `4558664` (`config.json`).
**Latest product release read:** "Agents, rebuilt to do more for less" (2026-10-19). Notion 3.8 came out 2026-10-13. The releases index showed nothing newer than 2026-10-19.

**Confidence labels**
- **from docs**: an official help, developer or release page says it.
- **from binary**: found in the downloaded app's files.
- **announced only**: a release note says "coming soon", or the feature is in alpha or on a waitlist.

## What the desktop app holds locally

The desktop app is an Electron shell, a desktop wrapper around web pages. Almost all of the user interface loads from `app.notion.com`. A second web app, code-named "applecart", loads from `next.notion.com` through the `notion-agents://` protocol; it looks like the new agent-first interface. Most AI features therefore run on the server and appear in the binary only as names and route lists.

Features that really do live in the desktop app:
- Global shortcuts for Quick Search and Notion AI.
- Meeting call detection, plus the floating "transcribing" pill.
- Speaker and microphone status.
- A local SQLite cache for offline use.
- **ClientMcpHostWorker**, which lets cloud agents use your Mac's folders and iMessage.

Static analysis:
- REA `analyze-javascript-application` on `app.asar` succeeded with `--integrity-policy record-and-continue` (91 files; output in `analyze-js.md`, truncated).
- `inspect-artifact` stopped with an ASAR integrity mismatch on an unpacked native `.node` file. This is common with Electron packaging; see `inspect-artifact.md`.
- The ASAR, Electron's archive file, was also extracted with a small script and searched as plain text.

## 1 Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Notion Agent chat | Chat opened from the face icon at the bottom right. Sidebar or floating mode. Chats can be pinned and searched. | https://www.notion.com/help/notion-agent | from docs |
| Chat routes | Chat list, a single chat, a chat "dashboard", and separate **code** threads. | `config.json` applecart routes: `/chat`, `/chat/:spaceShortId-:threadId`, `/chat/dashboard`, `/code/:spaceShortId-:threadId` | from binary |
| Context scoping | The default context is the current page or selected blocks. `@` adds pages or people. "All sources" adds connectors and MCP. | help/notion-agent | from docs |
| Research mode | A multi-step search over the workspace, connected apps and web that produces a report with citations and can run in the background for minutes. The old guide now points to the Notion Agent page, so Research mode seems folded into the agent. | https://www.notion.com/help/guides/power-your-deep-work-using-research-mode-in-notion (Notion's own search summary; the fetched page now shows Notion Agent content) | from docs (older); current status unclear |
| Enterprise Search | Answers questions from the workspace, connected apps and the web, always with citations. Scope can be narrowed to web, apps, workspace, page or teamspace. | https://www.notion.com/help/enterprise-search | from docs |
| Plan Mode | For large changes such as bulk edits, the agent asks clarifying questions and drafts a plan before acting. | https://www.notion.com/releases/2026-05-07 | from docs |
| Suggest edits | The agent proposes changes that you approve one by one. | https://www.notion.com/releases/2026-08-28 | from docs |
| Long tasks | The rebuilt agent harness has "smarter context management" and runs tasks for up to 24 hours. | https://www.notion.com/releases/2026-10-19 | from docs |

## 2 Projects, workspaces, teamspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Workspace and teamspaces as scope | Search and chat can be narrowed to a teamspace or page. There is no chat "project" object; the workspace itself is the context. | help/enterprise-search | from docs |
| Projects, Tasks and Sprints template | Ready-made databases: Projects, Tasks (with sub-tasks and dependencies) and Sprints. Each task links to one project. | https://www.notion.com/help/guides/sprints-simplified-notions-sprint-tracking-system ; https://www.notion.com/help/guides/getting-started-with-projects-and-tasks | from docs |
| Library, Agents, Skills pages | Library tabs for browsing and pinning agents, plus a skills page. | Routes `/library/:tab`, `/browse/agents`, `/skills` ; https://www.notion.com/releases/2026-05-06 | from docs + binary |

## 3 Memory and instructions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Personal instructions | Instructions saved on a private "My Notion AI" page or a page you choose. You can also name the agent and give it "accessories". | help/notion-agent | from docs |
| Notion Agent Memories | Context the agent learns over time, such as your role and priorities. Kept separate from the instructions you write. | help/notion-agent | from docs |
| Custom Agent memory | Off by default; turned on per agent under Advanced settings. Holds a short summary plus searchable notes, and is updated when you correct the agent. Instructions take precedence. Never shared between agents. | https://www.notion.com/help/custom-agents | from docs |
| MCP memory sync | External assistants such as Claude and ChatGPT save preferences, corrections and decisions into a personal **Memories database** plus an **About page** in Notion. Other connected clients can recall them. Private to you; needs a user-backed (not workspace) connection. Tool: `notion-memory-search`. | https://developers.notion.com/guides/mcp/tools-skills-agents ; https://developers.notion.com/docs/mcp ; releases/2026-10-19 ("Memory sync is live today") | from docs |
| Skills | Reusable instruction pages. Run them with `/` in chat or automatically. Stored in a shared library or database. Downloadable as `SKILL.md` for Claude Code, Codex, Cursor and others, with a flag when a newer version exists. A Skills API syncs them to ChatGPT, Claude and GitHub. | https://www.notion.com/releases/2026-09-15 ; https://www.notion.com/releases/2026-10-13 ; https://notion.com/help/skills-for-notion-agent | from docs |
| Skills over MCP | Tools `notion-get-enabled-skills`, `notion-upload-skill`, `notion-download-skill`, `notion-convert-page-to-skill`. "Skills via MCP" was listed as coming soon on 10-19. | dev guide tools-skills-agents | from docs (rollout partly announced) |

## 4 Models (including local and BYOK)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Auto router | Picks a model per task by quality, speed and cost, and changes course if it gets stuck. Notion claims about 90% lower cost than flagship models. | releases/2026-10-19 | from docs (vendor figures) |
| Model picker | Shortlist with speed, intelligence and cost scorecards, plus adjustable effort. Models include GPT 6.1-Sol, GPT-6 Luna, Opus 5.5, Sonnet 5.5, Gemini and Grok, and the open-weight GLM 5.2. | https://www.notion.com/releases/2026-08-14 ; releases/2026-10-13 ; releases/2026-07-01 | from docs |
| Admin model controls | Separate allowed-model lists for Notion Agent and for Custom Agents, plus a default model for Custom Agents. | https://www.notion.com/releases/2026-09-09 | from docs |
| BYOK | Bring your own key. Private alpha for Enterprise only. | releases/2026-10-19 | announced only |
| ChatGPT plan | Connect a ChatGPT Plus, Pro or Go plan to pay for your Notion Agent usage. | releases/2026-10-13 ; releases/2026-10-19 | from docs |
| Local models | None. There is no Ollama or on-device model. | none in docs or binary | from docs (absence) |
| Credits | One credit system covers the agent, Custom Agents and Workers. An "AI Command Center" (usage, limits, which models and agents are allowed) is coming soon. | releases/2026-10-19 ; route `/admin/ai-usage-dashboard`; id `ai_command_center` | from docs + binary; Command Center announced only |

## 5 Tools, connectors, MCP

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| AI connectors | Built-in connectors: Asana, Box, Confluence, Discord, GitHub, Gmail, Google Calendar, Google Drive, Jira, Linear, Microsoft Teams, Notion Mail, Outlook, Salesforce, SharePoint, Slack, plus custom MCP. | Binary ids `aiconnectors_*` in `.webpack/main/index.js` | from binary |
| MCP inside Notion's agents | Notion Agent and Custom Agents can reach 150+ tools over MCP, including HubSpot, Stripe, Cloudflare, Mercury, Mixpanel, Miro and ClickHouse. Custom MCP is in beta for Business and Enterprise, and changes in the connected tool need your approval. | releases/2026-10-13 ; releases/2026-09-15 ; releases/2026-07-01 | from docs |
| Notion MCP server (hosted) | `https://mcp.notion.com/mcp`, over Streamable HTTP with OAuth. MCP tokens are an option on Business and Enterprise. The SSE endpoint retires 2027-02-23. Clients: Claude Code, Codex, Cursor, VS Code and others. | https://developers.notion.com/guides/mcp/get-started-with-mcp | from docs |
| MCP tool names | `notion-search`, `notion-connector-search`, `notion-query-data-sources`, `notion-create-pages`, `notion-update-page`, `notion-create-comment`, `notion-create-file-upload`, calendar tools `notion-calendar-*`, session tools, skills and memory. | dev guides above | from docs |
| Local machine as an agent tool (client MCP) | The desktop app runs a worker that links to `client-mcp-relay.prod.notion.com` so a cloud agent can use **folders you share** on your Mac: `fs.list_roots`, `fs.list_directory`, `fs.get_file`, `fs.put_file` (never overwrites), `fs.create_directory`. It can also use **iMessage/SMS**: `imessage.list_chats`, `get_messages`, `search_messages`, `get_attachment`, `send_message`, `send_attachment`. Access is granted per share with "capabilities" and needs macOS permission. | `.webpack/main/ClientMcpHostWorker.js`; `@photon-ai/imessage-kit` dependency; ids `enable_imessage`, `imessage_permission_required` | from binary (not found in docs) |
| Agent computer and browser | Agents get "their own computer and browser". | releases/2026-10-19 | from docs (few details) |
| Workers | Hosted sandbox for your own code: agent tools, database sync, webhooks. Deployed with a CLI from ntn.dev. Runs on credits since 2026-08-11. | https://www.notion.com/releases/2026-05-13 ; route `/admin/workers` | from docs + binary |
| Files | Reads and creates PPTX, XLSX, DOCX, PDF, CSV and ZIP files. | releases/2026-07-01 ; help/notion-agent | from docs |
| HTML blocks | The agent builds interactive HTML blocks inside a page, such as calculators or org charts. | releases/2026-07-01 | from docs |

## 6 Agent sessions: custom, background, scheduled, triggered, multi-agent

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Custom Agents | Shared agents that run in the background from triggers or schedules. Each has instructions, tools and access, a model, and optional memory. Business and Enterprise only. | help/custom-agents | from docs |
| Schedule triggers | Daily, weekly, monthly, yearly or custom, with a set time and timezone. | help/custom-agents | from docs |
| Notion triggers | Comment added; page added to, updated in, or removed from a database (property filters or a view filter allowed); AI Meeting Note finished. | help/custom-agents ; releases/2026-07-31 | from docs |
| Slack triggers | A message in a channel, an emoji reaction, or an @-mention. Keyword filters allowed. | help/custom-agents | from docs |
| Webhook triggers | A Worker receives an outside webhook and then updates Notion, for example closing a task when a pull request merges. Beta. | releases/2026-05-13 | from docs |
| Sub-agents | An agent hands work to other Custom Agents, each with its own instructions, access and model, then combines the results. | releases/2026-09-15 ; help/custom-agents | from docs |
| Embedded agents | An agent placed inside a doc for anyone on the page to use. | releases/2026-09-15 | from docs |
| External Agents (Claude, Cursor; Codex and Decagon via API) | Assign cards on a task board to outside agents. The agent posts progress comments, shows a live transcript, splits work into new cards, and opens pull requests. Runs on Notion credits; you cannot use your own Anthropic account. | https://www.notion.com/releases/2026-07-01 ; https://www.notion.com/help/guides/how-to-set-up-claude-agents-on-your-teams-notion-task-board | from docs (External Agents API is alpha/waitlist) |
| Session control over MCP | `notion-search-agents`, `notion-spawn-session`, `notion-send-message-to-session`, `notion-query-sessions`, `notion-search-sessions`, `notion-get-session-status`, `notion-wait-session`, `notion-stop-session`, `notion-list-session-events`, `notion-read-session-event`. | dev guide tools-skills-agents | from docs |
| Agent SDK | Continue Custom Agent chats from anywhere, trigger agents from your own app, and stream results. Public beta, Business and Enterprise. | releases/2026-09-15 | from docs |
| Activity and audit | Per-agent Activity tab showing the trigger, steps and errors; version history of the configuration; Enterprise audit log; Insights API for runs and credits. | help/custom-agents ; releases/2026-07-01 ; releases/2026-09-15 | from docs |
| Agent settings routes | Agent page, new chat, settings, advanced, per-connection settings, history, and a **per-trigger** page. | routes `/agent/:id/settings/history`, `/agent/:id/trigger/:triggerId` | from binary |

## 7 Artifacts, pages, notes

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Pages and databases as output | The agent creates and edits pages, databases, views (including map and form), and properties such as relations. It **cannot** create automations, templates, layouts, formulas, rollups or buttons. | help/notion-agent | from docs |
| Version history | Highlighted edits and attribution, including edits by agents. Restore is available. | releases/2026-10-13 | from docs |
| Knowledge Board | Public model rankings on knowledge-work tasks. | releases/2026-10-13 | from docs |

## 8 Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Global Notion AI shortcut | A system-wide hotkey. When Notion is not in front, it opens the Quick Search window with the assistant. A second hotkey opens Quick Search alone. Both are set in desktop preferences. | `handleGlobalNotionAiShortcutPress` → `toggleVisibilityStateIfReady({source:"shortcut",openAssistant:…})`; strings "Set the Notion AI shortcut." | from binary |
| AI Meeting Notes | Start from `/meet`, Calendar, or desktop call detection (uses microphone activity, not listening). Captures mic plus system audio on desktop. Summaries cite the transcript; action items; speaker labels; uploaded audio; custom summary instructions; 10 hours a day. | https://www.notion.com/help/ai-meeting-notes ; binary `meeting_notification_pill`, `ai_meeting_notes_call_detection_config` | from docs + binary |
| Notion Agents iOS app | Voice notes, photos, meeting prep, and giving agents tasks while away from the desk. | releases/2026-07-08 ; releases/2026-09-15 | from docs |
| Files and photos | Attach with 📎 in chat. | help/notion-agent | from docs |

## 9 Permissions and approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| The agent acts as you | Notion Agent has your permissions. It cannot share pages, change permissions, or change workspace settings. | help/notion-agent | from docs |
| Grant-only access for Custom Agents | Custom Agents see only what you grant under "Tools and access". Linking a page in the instructions does **not** grant access. Web access is a toggle. | help/custom-agents | from docs |
| Confirm before writing | Gmail sends ask you to confirm. Custom MCP writes need approval. Suggest-edits mode and "Review for me" with safety checks. | help/notion-agent ; releases/2026-09-15 ; releases/2026-08-28 ; releases/2026-10-19 | from docs |
| Column permissions | Database owners set which properties each person **or agent** can view or edit. | releases/2026-10-13 | from docs |
| Admin controls | Who may create agents; per-agent credit limits; automatic pause on unusual spend; MCP connection audit and revoke; verified-tools-only option. | https://www.notion.com/releases/2026-05-05 ; releases/2026-10-13 ; route `/admin/integrations-mcp` | from docs + binary |

## 10 Code features

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Coding task board | Claude as an External Agent works on a GitHub repository from task cards and opens linked pull requests. | Claude task-board guide | from docs |
| Code threads | A separate `/code/` thread route in the agent app. | applecart routes | from binary |
| Developer CLI and Workers | `ntn` CLI for coding agents to read and act on Notion and to deploy Workers. | releases/2026-05-13 | from docs |

## 11 Project management and task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Status column as agent queue | Dragging a card to "Ready for Agent" starts a run; several cards run in parallel. "Any database with a status or stage property" works the same way. | Claude task-board guide | from docs |
| @-mention in a task comment | Starts or redirects an agent run, mid-run as well. | same | from docs |
| Database-change triggers for Custom Agents | Page added, property updated, or page removed, filtered by property or view. Agents then update records. | help/custom-agents | from docs |
| AI Autofill | Basic: fills a property from the page content (summary, translation, key info, tags) manually, on create or on edit, at no credit cost. Custom Agent Autofill: freeform rules across several properties, with workspace and web search, also on a schedule. | https://www.notion.com/help/autofill | from docs |
| Meeting → tasks | A Custom Agent runs when a meeting summary is ready and files action items into databases. | releases/2026-07-31 ; releases/2026-09-15 | from docs |
| Synced databases | GitHub, Jira and Salesforce mirrored into Notion databases, with a health status; automations allowed. | releases/2026-10-13 | from docs |
| Agent-assignable people column | Not documented. Assignment is by status column or @-mention, not by an Assignee property. | guide says it "doesn't describe … how assignees work" | from docs (gap) |

## 12 Multi-device, sync, notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Web, desktop, iOS, Android | All one cloud workspace, so chats follow you. Mobile home puts chats one swipe away. | https://www.notion.com/releases/2026-05-04 | from docs |
| Offline | Desktop cache and offline settings page. | `config.offline: true`; route `/account/offline`; `SqliteServer.js` | from binary |
| Notifications | Inbox, plus Slack and Microsoft Teams notifications. Agent runs show in Activity and on the task. | releases/2026-10-13 ; route `/inbox` | from docs |

## 13 Settings

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Account and admin pages | `/account/ai`, `/account/mail-and-calendar`, `/admin/ai-usage-dashboard`, `/admin/audit-log`, `/admin/integrations-mcp`, `/admin/workers`. | applecart routes | from binary |
| Notion Mail AI | Auto-labels from plain-language rules; an email assistant drafts replies. Agents need Draft or Modify-inbox permission (Gmail, Notion Mail, Outlook). | https://www.notion.com/help/guides/getting-started-with-notion-mail ; https://www.notion.com/help/connect-mail-to-custom-agents | from docs |

## Deeper section: how Notion agents work over project and task databases

1. **Reading.** A Custom Agent reads only the pages and databases granted in "Tools and access", or "Pages shared with everyone". It queries databases (MCP equivalent: `notion-query-data-sources`) and can use workspace search and web search when enabled.
2. **Writing.** It updates records and properties, creates pages and splits tasks into new cards. Column permissions can limit which properties an agent may edit. Notion Agent cannot create formulas, rollups, automations or buttons.
3. **Triggers.** Any of these starts an agent: a schedule; a database event (page added, property changed, page removed, with filters); a comment; a finished meeting note; Slack; a webhook through a Worker; a status change to "Ready for Agent" for External Agents; an @-mention in a comment; Autofill on create, edit or schedule.
4. **Memory.** Per-agent memory is opt-in (a summary plus searchable notes). Personal memory for MCP clients lives in a visible, editable **Memories database plus an About page**. Skills are versioned pages in a database. Instructions sit on a page.
5. **Visibility.** Each run has an Activity log (trigger, steps, errors), a live transcript on the task, progress comments, configuration history, an audit log and the Insights API.

## Relevance to Sean's pains (short)

- **"Where did I leave off":** Notion ties every agent run to a **task card plus a live transcript plus progress comments**. The work item, not the chat, is the anchor. Memory is a **database you can read and edit**, not a hidden summary.
- **Too many sessions:** Sessions are found through the task they belong to, and also through MCP `notion-query-sessions` and `notion-search-sessions`.
- **Names:** Run names come from the task title, so they stay stable.

## Downloads

- `Notion-7.44.1-arm64.dmg`, 121,500,157 bytes, from `https://desktop-release.notion-static.com/` (redirected from `notion.so/desktop/mac-apple-silicon/download`).
- SHA-512 matches the published `arm64-mac.yml` (`ltG1wF+d…aLjBg==`). SHA-256 is `fe9d2db6…2f43`.
- Unpacked with `7zz` to `scratchpad/x/notion/` and `scratchpad/x/notion-asar/`. Not installed and not launched.
- Note: `config.json` contains public client keys for Statsig, Splunk and Google geolocation. They are not repeated here.
