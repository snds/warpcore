# Open WebUI: feature inventory for Warpcore

- **Version checked:** 0.13.4 (released 2026-11-17). I read the source at `main` commit `0666e59d26a4` (2026-11-17), cloned from github.com/open-webui/open-webui.
- **Licence:** "Open WebUI License". It is BSD-3-Clause plus a branding clause (clause 4): you may not remove or change the "Open WebUI" branding if more than 50 end users have access in any rolling 30 days, unless you have written permission or an enterprise licence. Contributors sign a CLA. Older code keeps its earlier licences (`LICENSE_HISTORY`). This is not an OSI-approved licence. Copying code into Warpcore needs care. Copying ideas and data shapes is fine.
- **Stack:** Python FastAPI backend with SQLAlchemy and Alembic (`backend/open_webui`), SvelteKit frontend (`src/`), Socket.IO events, and optional Redis.
- **Paths:** paths are relative to the repo root. `B/` = `backend/open_webui/`, `F/` = `src/lib/`. Docs live at docs.openwebui.com.
- **Confidence labels:** *from source* = I read the code. *from docs* = documentation or changelog only. *announced only* = a claim I did not see in code.

Corrections to the earlier survey:
- "~13 coding agents": the code lists exactly 13 provider ids, plus any ACP agent.
- "Folders as projects": true, but there is **no per-folder memory**. Memory belongs to the user.
- "Issue-to-agent": this is a GitHub-only button in the Git panel. It needs the `gh` CLI signed in on the terminal. It is not a built-in tracker.
- "Plain-language approval policy": this is one admin-wide prompt. It is not set per folder or per user.

---

## 1 Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Branching message tree | Each message stores `parent_id`, so edits and regenerations make branches. `current_message_id` marks the branch you are on. | `B/models/chat_messages.py` (`ChatMessage.parent_id`), `B/models/chats.py` (`Chat.current_message_id`) | from source |
| Messages in their own table | Messages live in the `chat_message` table, with usage, sources, files, status history and errors. They are no longer only a JSON blob. | `B/models/chat_messages.py` | from source |
| Context compaction | Older turns are summarised into `chat.summary` and `chat_message.context_summary` when the context fills, and on demand. | `B/utils/context_compaction.py`, `POST /chats/{id}/compact` in `B/routers/chats.py` | from source |
| Auto title, tags, follow-ups, emoji | Background "task" model calls write the chat title, tags and follow-up suggestions. There is also a sparkle button to regenerate the title. | `B/routers/tasks.py` (`/title/completions`, `/tags/completions`, `/follow_up/completions`) | from source |
| Queued messages steer replies | A message you send while a reply runs waits on the server. The running reply wraps up at its next step and then answers it. The queue survives leaving the page. | CHANGELOG 0.13.4 "Queued messages steer replies" | from docs |
| Side chats and tabs | Side chats are full chats in a tab beside the main one. Notes, channels, automations and other pages also open as tabs. Splits are resizable. The tab layout is saved per user per chat on the server. | `B/models/chat_views.py` (`chat_view_state`), CHANGELOG 0.13.1 "Tabs remembered per chat", 0.13.4 "Pages open as tabs" | from source (table) / from docs (UI) |
| Fork and clone | `POST /chats/{id}/fork` and `/clone` copy a chat. Agent chats resume from the fork point (see 6). | `B/routers/chats.py`, `B/utils/chat_fork.py` | from source |
| Pin, archive, share, temporary | Pinned and archived flags on `chat`. Public share links (`share_id`), optionally with replies allowed. Temporary chats leave no memories. | `B/models/chats.py`, `B/models/shared_chats.py`, CHANGELOG 0.13.4 | from source |
| Search | Searches chat titles and message text with snippets (`/chats/search`, `/{id}/search/snippet`). Models can search too, with the built-in `search_chats` and `view_chat` tools. | `B/routers/chats.py`, `B/tools/builtin.py` | from source |
| Read and unread | `chat.last_read_at` drives unread dots and the folder unread counts. | `B/models/chats.py`, `B/routers/folders.py` (`/{id}/read`) | from source |
| Multi-model answers | Several models answer one prompt side by side. "MoA" merges their answers. | `B/routers/tasks.py` (`/moa/completions`), docs `/features/chat-conversations/chat-features/multi-model-chats` | from source |
| Comments | Threaded comments with reactions and mentions on chats, notes and models. Turned on by the admin with `ENABLE_COMMENTS`. | `B/models/comments.py` (`comment`, `comment_reaction`) | from source |
| Mentions of people | A model can look up users and @mention them. The mentioned person gets an inbox notification. | CHANGELOG 0.13.4 "Models can mention people", `B/tools/builtin.py` (`search_users`) | from source |

## 2 Projects / workspaces / folders (deep)

**What a "project" is.** A project is a nested **Folder**. A folder holds chats and project settings: default models, including coding-agent models, a system prompt, attached knowledge, a default terminal and working folder, and a description. It also holds an optional status workflow, automations and sharing. There is no separate "project" entity.

**Data model** (`B/models/folders.py`, `B/models/chats.py`, `F/utils/folders.ts`):

| Entity / field | Shape | Notes |
|---|---|---|
| `folder` | `id, parent_id, user_id, name, items JSON, meta JSON, data JSON, is_expanded, created_at, updated_at` | Nested through `parent_id`. |
| `folder.data` | `{description, model_ids[], terminal_id, working_directory, system_prompt, files[]}` | Saved from `F/components/layout/Sidebar/Folders/FolderModal.svelte` (lines ~130-140). `model_ids` can hold `agent:` models, which are cleared when the terminal changes. `files` = knowledge bases, notes, chats or files that new chats in the folder can use. |
| `folder.meta` | `{icon, background_image_url, statuses[]}` | `statuses[]` items are `{id, name, glyph(backlog/todo/in_progress/waiting/done), color, icon}`. A folder starts with no statuses. Backlog, To do, In progress, Waiting and Done are offered as suggestions (`suggestedStatuses`). |
| `chat.folder_id` | text | A chat belongs to at most one folder. |
| `chat.meta.folder_status`, `folder_status_at`, `folder_status_durations{}` | JSON keys | Per-chat status inside its folder, plus time spent in each status. A status that is unknown or deleted reads as "No status". |
| `access_grants` | separate table | Folder sharing with users and groups at read or write level (`B/models/access_grants.py`, `/folders/{id}/access/update`). |
| `automation.folder_id` | text | Automations post their new chats into a folder. |

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Folder project settings | Sets the default model or agent, system prompt, knowledge, terminal and working folder for new chats in the folder. | `FolderModal.svelte`, CHANGELOG 0.13.1 "Folder default terminal" | from source |
| Folder page with list and board | Lists the folder's chats with search through titles and messages. Filters by status, tag, person, activity and update time. A board view groups columns and rows by status, tag or activity (unread, generating, waiting for approval, idle). | `src/routes/(app)/folders/[folderId]/+page.svelte`, `F/utils/folders.ts` (`FolderActivity`, `WorkspaceChat`), `GET /chats/folder/{folder_id}/list` | from source |
| Chat statuses | Each folder defines its own statuses. You set a chat's status by dragging it between columns or from its menu, and the chat shows time in status. Editors of a shared folder can set the status of any chat in it. | `PATCH /folders/{id}/chats/{chat_id}/status` (`B/routers/folders.py` ~l.798), `folder_status_since()` in `B/models/chats.py` | from source |
| Approval badge | The sidebar badge counts unread chats and chats waiting for tool approval. | CHANGELOG 0.13.4 "Folder chat board", `pending_approval` in `WorkspaceChat` | from source |
| Folder knowledge section | Add, upload, drop or remove the knowledge, notes, chats and files that the folder's new chats can use. | CHANGELOG 0.13.4 "Knowledge on folder pages" | from docs |
| Folder automations section | Lists the folder's automations with state and last run. Chats made by an automation show a clock. | `GET /folders/{id}/automations`, CHANGELOG 0.13.4 | from source |
| Shared folders | Share a folder with users or groups. Editors can see and act on everyone's chats in it. | `GET /folders/shared`, `/{id}/shared/chats`, `/{id}/users` | from source |
| Drafts per folder | Unsent text is kept per folder. | CHANGELOG 0.13.4 "Drafts kept per folder" | from docs |
| No single long-running context | Each chat in a folder is still its own conversation. Context is shared only through the folder system prompt, folder files, user memory and the chat-history tools. Nothing carries one summary across the whole folder. | No folder-level summary or memory field exists in `folder` | from source |

## 3 Memory

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| User memory store | Free-text memories for each user. `type` is `user` (facts and preferences) or `context` (other lasting context). `path` is an optional address such as `projects/warpcore` that groups memories. Memories are stored with embeddings for recall. | `B/models/memories.py`, `B/utils/memory.py` (`clean_memory_path`, `memory_vector_text`) | from source |
| Model-managed memory tools | `add_memory`, `update_memory`, `replace_memory_content`, `delete_memory`, `list_memories`, `search_memories`, `list_memory_paths`, `read_memory_path`. The prompt tells the model to save lasting preferences and projects, not one-off details. | `B/tools/builtin.py` (`add_memory` ~l.1051) | from source |
| Memory API | Endpoints for list, add, update, query, search, paths, path, reindex and reset. | `B/routers/memories.py` | from source |
| Recall as hidden tool result | Recalled memories arrive as a hidden tool result after your message, not in the system prompt. This makes caching cheaper. | CHANGELOG 0.13.1 "Context as hidden tool results" | from docs |
| Temporary chats leave none | Temporary chats do not create memories. | CHANGELOG 0.13.4 | from docs |
| Sub-agents cannot change memory | Sub-agents are blocked from memory-changing tools. | `MUTATING_MEMORY_TOOLS` in `B/utils/subagents.py` | from source |
| No per-folder memory | Memory has no folder or project key. The `path` field is the only way to scope it. | `B/models/memories.py` | from source |

## 4 Models (including local)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Ollama and OpenAI-compatible | Proxies Ollama and any OpenAI-compatible API. | `B/routers/ollama.py`, `B/routers/openai.py` | from source |
| Anthropic adapter | Native Anthropic message conversion. | `B/utils/anthropic.py` | from source |
| Workspace models | Custom "models" that wrap a base model with a system prompt, tools, skills, filters, knowledge, sub-agents and a default terminal. Each has edit history. | `B/models/models.py`, `B/models/model_history.py` | from source |
| Coding agents as models | 13 agent providers run on an Open Terminal machine: codex, claude-code, cursor, grok, opencode, cline, gemini, pi, hermes, antigravity, copilot, goose and qwen. Any `acp-<id>` agent also works. | `PROVIDERS` in `B/utils/agents/runner.py`, `B/utils/agents/discovery.py` | from source |
| Tether (your own computer) | A desktop companion app. It exposes local Ollama or LM Studio models, MCP and OpenAPI servers, and terminals to your Open WebUI account from any device. Addresses and keys stay on your computer. | `B/utils/tether.py`, `B/routers/tether.py`, CHANGELOG 0.13.4 | from source (transport) / from docs (app) |
| Pipelines and functions | Python "pipe" functions can act as models. | `B/routers/pipelines.py`, `B/functions.py` | from source |
| Arena and evaluations | Blind A/B arena with feedback and leaderboards. | `B/routers/evaluations.py`, `B/models/feedbacks.py` | from source |
| Image, video and voice | Image and video generation, speech-to-text and text-to-speech, realtime voice calls. | `B/routers/images.py`, `B/routers/videos.py`, `B/routers/audio/` | from source |

## 5 Tools / MCP / plugins / functions

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Built-in tools | About 60 native tools: web search and fetch, code execution, memory, notes, chats, channels, knowledge, skills, `delegate_task`, `timer`, `create_tasks`/`update_task`, automations, calendar, `ask_user` and `notify`. | `B/tools/builtin.py` (function list) | from source |
| Python tools with valves | User-written Python tools with admin and per-user settings ("valves"), plus version history and diffs. | `B/routers/tools.py`, `B/models/tool_history.py`, `B/utils/valves.py` | from source |
| Functions (filters, actions, pipes) | Plugins that change requests and replies (filters), add message buttons (actions), or act as models (pipes). | `B/routers/functions.py` | from source |
| MCP client | Remote MCP over HTTP with OAuth. Local stdio MCP servers run through Tether. "MCP Apps" render the server's interactive UI in a sandboxed frame. | `B/utils/mcp/`, `POST /tools/id/{id}/mcp/app/rpc`, CHANGELOG 0.13.0 and 0.13.4 | from source |
| Skills | Versioned skill bundles with files. Import from a URL or a file. | `B/routers/skills.py`, `B/utils/skill_files.py` | from source |
| Tool Search | Defers big tool lists. The model searches for a tool by keywords or embeddings. | `B/utils/tool_search.py`, `search_tools` in builtin | from source |
| Terminal `AGENTS.md` | Loads the terminal user's `~/AGENTS.md` (32 KB maximum) into each turn. | `B/utils/terminals.py` (`MAX_AGENTS_MD_BYTES`) | from source |

## 6 Agent sessions (deep)

**Model:** a session is a chat. An agent session is a chat whose model is a terminal agent. The terminal and working folder are stored per chat. Native agent state (the provider's own session id) is kept in signed, server-stored message records. Sub-agents and timers are *internal child chats*.

| Entity / field | Shape | Notes |
|---|---|---|
| `chat` | `id, user_id, title, chat JSON, meta JSON, variables, folder_id, tasks JSON, summary, current_message_id, last_read_at, timer_at, archived, pinned, share_id` | `tasks` = the visible checklist from `create_tasks`. `timer_at` is set while a timer child chat waits to fire. |
| `chat_message` | `id, chat_id, role, parent_id, content, output, model_id, files, sources, embeds, meta, done, status_history, error, usage, context_summary` | `meta` carries the agent resume state, which `B/utils/agents/session.py` reads ("signed, server-persisted"). |
| `chat_view_state` | `(user_id, chat_id) PK, state JSON` | Open tabs, split layout and selected terminal for each chat. |
| `automation` / `automation_run` | `name, data{prompt, model_id, rrule, terminal...}, folder_id, is_active, last_run_at, next_run_at` / `automation_id, chat_id, status, error` | Each run creates a chat. |

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Parallel sessions | Many chats can generate at once. The folder board shows "generating" and "waiting for approval" per chat. | `has_active_tasks` in `B/tasks.py`, `F/utils/folders.ts` | from source |
| Native resume | Codex and Claude Code continue their *own* conversation from the right point, including after a fork or an edit. Other agents replay the chat so far. Files the agent already changed stay changed. | `RESUMABLE_AT = {'codex','claude-code'}`, `get_resume_point` in `B/utils/agents/runner.py` | from source |
| Terminal follows the chat | Reopening a chat switches back to its terminal and working folder. | CHANGELOG 0.13.4 "Terminals follow your chats" | from docs |
| Per-chat sandboxed computers | Terminals 0.4 or later hands out a machine per user, chat or model, with an image, CPU and memory limits, network profile, setup script and start folder. You can start, stop and restart it. | CHANGELOG 0.13.4 "A computer for every user", `B/routers/terminals.py` | from docs |
| Worktrees | Through the Git panel only (manage branches and worktrees). Worktrees are **not** created automatically per session. | `F/apis/terminal/git.ts` (`worktree` action), CHANGELOG 0.13.0 "Git in the side panel" | from source |
| Naming | An LLM writes the title. You rename from the sidebar or tab, or press the sparkle to regenerate. Agent chats get titles too. | `B/routers/tasks.py`, CHANGELOG 0.13.4 "Coding agent chat titles" | from source |
| Sub-agents (multi-agent) | `delegate_task(task, context, file_ids, background, model_id)` runs a parallel sub-agent. It can use another chosen model (research, coding, review). With `background=true` the parent continues when the sub-agent finishes. An admin can limit who may use sub-agents. | `B/tools/builtin.py` ~l.1940, `B/utils/subagents.py` | from source |
| Timers | `timer(prompt, at, cancel_on)` sends a prompt back into the chat later. Timers survive restarts. | `B/utils/timers.py`, builtin `timer` | from source |
| Scheduled agent runs | Automations run a prompt on an iCalendar RRULE (repeat rule) with a model and terminal, and post into a folder. Models can create and edit automations themselves. | `B/models/automations.py`, `B/utils/automations.py` (scheduler loop), `B/routers/automations.py` | from source |
| Handoff and "where I left off" | Only indirectly: the chat summary, the folder board and the "time in status" display. There is no handoff note entity. | — | from source (absence) |
| Ask the user | `ask_user` shows 1 to 3 multiple-choice questions and the first option is labelled Recommended. Questions survive a reload. | builtin `ask_user` ~l.648 | from source |

## 7 Artifacts / previews / notes

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| HTML and SVG artifacts | Previews a reply's HTML or SVG in a side tab. | `F/components/chat/Artifacts.svelte` | from source |
| Interactive visualizations | Charts, diagrams and calculators inside the chat. | `B/tools/visualizations.py`, CHANGELOG 0.13.4 | from source |
| Notes | Rich-text notes with pages, pinning, a chat attached to each note, recordings and access control. | `B/models/notes.py`, `B/routers/notes.py` | from source |
| Terminal file tabs | Files, editable spreadsheets, a Markdown editor, a code editor with git gutter marks, PDF, Office and 3D previews, Cmd+P quick open, a browser tab and a desktop tab (computer use). | CHANGELOG 0.13.0 and 0.13.1 | from docs |
| Calendar | Calendars and events, with tools for models to use them. | `B/models/calendar.py`, builtin `*_calendar_event` | from source |

## 8 Input

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Rich input | Slash commands, prompt templates with variables, @ models, # knowledge, file and image attach, drag files from the terminal, and a working-folder picker. | `F/components/chat/MessageInput/`, CHANGELOG 0.13.1 | from source |
| Voice | Speech-to-text, voice calls and voice notes (Cmd+Alt+M). | `B/routers/audio/`, CHANGELOG 0.13.1 | from source |
| Queued messages | See 1. | — | from docs |
| URL parameters | Start a chat preset by URL. | docs `/features/chat-conversations/chat-features/url-params` | from docs |

## 9 Permissions / sandbox / approvals

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Three tool modes | Full access, Ask for approval, and Auto. Auto is off by default and admin-enabled. | `ENABLE_TOOL_PERMISSIONS`, `ENABLE_TOOL_PERMISSIONS_AUTO` in `B/config.py` ~l.2269 | from source |
| Plain-language policy | One admin-set policy prompt (`TOOL_PERMISSIONS_AUTO_PROMPT`). A review model scores each tool call against it, with a 0.5 threshold. The default policy asks for approval for destructive, external, financial, security and unclear actions. Tool output can never authorise itself. | `DEFAULT_TOOL_PERMISSIONS_AUTO_PROMPT` in `B/utils/tool_permissions.py` | from source |
| Agent self-approval | In Auto mode, Codex, Claude Code and Grok approve routine actions themselves and pass on only what they escalate. | CHANGELOG 0.13.4 "Coding agents as chat models" | from docs |
| Approve from any device | Approvals are part of the chat, so the responsive web app works from a phone. The folder badge counts waiting approvals. | `pending_approval` in `F/utils/folders.ts` | from source |
| RBAC and groups | Feature permissions per group (for example Sub-agents), SCIM provisioning, MFA and SSO. | `B/models/groups.py`, `B/routers/scim.py`, `B/routers/mfa.py` | from source |
| Sandboxed terminals | Tether sandboxes the terminal to one folder, offline by default, on macOS and Windows. Terminals 0.4 network profiles. | CHANGELOG 0.13.4 "Sandboxed agents on your own computer" | from docs |

## 10 Git / diff / PR

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Git panel | Diffs, stage, discard, commit, branches, worktrees, push and fetch for the terminal's repo. | `F/components/chat/Tabs/GitBar.svelte`, `GitDiff.svelte`, `F/apis/terminal/git.ts` | from source |
| GitHub workbench | Browse, search, create, edit, comment on, close and reopen issues. PR checks, review state and conflicts, and merge with a choice of method. Needs `gh` on the terminal. | `F/components/chat/Tabs/GitIssues.svelte`, `GitPullRequests.svelte` | from source |
| Issue-to-agent buttons | Work on this, Fix, Address feedback and Resolve conflicts put a ready-made request into the message input. | `GitIssues.svelte` ("Work on this") | from source |
| Clone repo | Clones a repo from the file browser. | CHANGELOG 0.13.1 | from docs |

## 11 Project management / task tracking (deep)

There is **no issue or task tracker entity.** Project management is built from four pieces:
1. **Chat statuses in folders.** Each folder defines its statuses, and chats are the cards on a board (see the section 2 data model).
2. **The per-chat `tasks` checklist.** The model calls `create_tasks` / `update_task`, and items have statuses pending, in_progress, completed and cancelled. This is a progress checklist for the turn, not a backlog.
3. **GitHub issues** through the Git panel, read and changed live over the `gh` CLI. Nothing is stored in Open WebUI.
4. **Automations and the calendar** for recurring work.

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Chat-as-card kanban | The board groups chats by folder status, tag or activity. Status time is tracked. | See section 2 | from source |
| Visible task checklist | The model shows a step list in the chat and updates it as it works. | `B/tools/builtin.py` `create_tasks` ~l.4286, `Chats.update_chat_tasks_by_id` | from source |
| Colored tags | Tags with colors, filterable on the folder page. | `B/models/tags.py`, CHANGELOG 0.13.4 "Colored chat tags" | from source |
| GitHub issues and PRs | Live through `gh`, with buttons that hand work to an agent. | See section 10 | from source |
| Linear / Jira | **None built in.** Only through an MCP tool server. The `search_tools` docstring uses "jira create issue" as its example query. | `grep linear\|jira B/` finds only that docstring | from source (absence) |

## 12 Multi-device / mobile / sync / notifications

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Responsive web app | Phone and tablet layouts, a PWA manifest and an iOS touch icon. There is no native mobile app. | `B/static/site.webmanifest`, `static/manifest.json` | from source |
| No web push | The app *unregisters* service workers, so there are no background push notifications to a phone. | `unregisterServiceWorkers` in `src/routes/+layout.svelte` | from source |
| Browser notifications | Desktop notifications while the tab is open, with sounds. Clicking one opens the chat. | CHANGELOG 0.13.1 | from docs |
| Webhook notifications | Chat finished or failed, channel message and calendar alert events go to a webhook target. Delivery is "away" or "always". The `notify` tool lets a model send one. | `B/utils/notifications.py` (`VALID_EVENTS`, `DEFAULT_TARGET_ID='webhook'`) | from source |
| Inbox | A sidebar inbox for comments, mentions, replies, failed automations and calendar events. | `B/models/notifications.py`, `B/utils/inbox.py` | from source |
| Live sync across tabs and devices | Socket.IO events. Tab layout is stored on the server per chat. | `B/socket/`, `B/models/chat_views.py` | from source |
| Channels | Slack-like rooms with threads, reactions, pins, webhooks and channel "apps". Models can read them through tools. | `B/routers/channels.py` | from source |

## 13 Settings

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Admin config in the database | Most settings live in a database config store, with env-var defaults. Admins get "review before saving". | `B/models/config.py`, `B/config.py`, CHANGELOG 0.13.4 | from source |
| User settings | Interface, keyboard shortcuts (rebindable), notifications, personalization and memory. | `F/components/chat/Settings/` | from source |
| Model defaults | Default terminal and model defaults for every chat. | CHANGELOG 0.13.4 "Terminals follow your chats" | from docs |
| Analytics | Usage by model and user. | `B/routers/analytics.py` | from source |

---

### What Warpcore could borrow
- **Folder = project bag.** `data{system_prompt, model_ids, terminal_id, working_directory, files}` and `meta{statuses[]}`.
- **Chat statuses with time-in-status.** A per-folder status list, plus `folder_status_at` and `folder_status_durations` on the chat. This gives cheap "where did I leave off" signals.
- **Activity facet** (unread, generating, waiting for approval, idle) as a board grouping.
- **Automations** that post chats into a folder, using an RRULE.
- **One-shot timers** stored as child chats.
- **`delegate_task`** with background completion.
- **Plain-language auto-approval prompt** with a threshold.

Missing pieces Warpcore would still need: a folder-level running summary or memory, a real issue entity, Linear sync, and phone push.
