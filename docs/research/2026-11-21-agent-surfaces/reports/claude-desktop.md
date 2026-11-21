# Claude Desktop: feature inventory (static analysis)

- **App:** /Applications/Claude.app, version **6.28899.6** (`app.asar/package.json`, commit `388130fc36d5`, name `@ant/desktop`). Electron with `main: .vite/build/launcher.js`.
- **Date of analysis:** 2026-11-21. Static only: the app was never launched, and no user data was read.
- **Method:**
  - I unpacked `app.asar` (main process, 155 MB) and `ion-dist.asar` (the renderer UI, 229 MB) with `@electron/asar`.
  - I flattened the UI string table `ion-dist/i18n/en-US.json` (46,448 strings) and grepped it.
  - I mapped each string's i18n key back to the bundle file that uses it.
  - I grepped the bundles for feature-flag names, internal MCP tool names, a built-in changelog and the slash-command table.
- **REA runs:**
  - `inspect-electron-fuses` succeeded. RunAsNode is off, ASAR integrity is enforced, and the app loads only from the ASAR.
  - `analyze-javascript-application --integrity-policy record-and-continue` covered part of the app. It parsed 744 of 1,099 files and found 162 IPC-channel nodes and 26 context-bridge APIs (`cowork`, `claudeDesktopArtifactPane`, `buddy`, …). Then it hit resource limits, failing to fully confirm cleanup (`cleanup_incomplete`), and many large chunks were skipped.
  - REA's first run refused the archive: the signed native binary `claude-native-binding.node` no longer matches the hash the ASAR declares. That is expected for a signed Mac app.
- **Path shorthands:**
  - `ion:` means `ion-dist.asar/assets/v1/`.
  - `app:` means `app.asar/.vite/build/`.
  - `key:` is the i18n message ID.
  - `CL x.y` means an entry in the in-app changelog (`ion:cb63ed069-i0gontNN.js`), with version and date.
- **How flags work:**
  - Renderer flags are GrowthBook gates with readable names, such as `Y("claudeai_completion_status_sidebar")`.
  - Main-process flags are numeric hashes (`isFeatureEnabled("2307090146")`), so they can't be named.
- **Confidence labels:**
  - **seen in code:** string or symbol found and wired into a component.
  - **flag-gated:** a named gate guards it.
  - **inferred:** reasoned from strings only.

The app has three "arms": **Chat** (claude.ai), **Cowork** (agentic tasks on folders, apps and browser), and **Code** (the Claude Code desktop GUI, internally "ccd" / "epitaxy"). Many features exist in all three, and wording differs per arm ("chat", "task", "session").

---

## 1. Conversations

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Edit message, retry, copy as Markdown, copy link | Edit an earlier prompt, retry a reply, or copy a message or a link to it | key `jRANBdPli0` "Edit message" (`ion:shared-107-D8fgcL1q.js`); CL 1.3561 "Right-click any message → Copy as Markdown or Copy link" | seen in code |
| Rewind | Step back to before your last message (Code) | `/rewind` CL 1.2773; "Use Rewind on the message instead" | seen in code |
| Fork session | Copy a session into a new one; "Forked from {title}" shows the link back. It also recovers a session whose deleted folder now lives in a new worktree | key `P9HUGvEpCU` (`ion:shared-1-uKWXuHc9.js`, `ion:c3e34355f-CNOBjUZC.js`); "Send in a forked session"; CL 1.11187 | seen in code |
| Auto titles | Claude names the session. Code asks the CLI for the title (`generateTitleViaCli` / `cliTitleWanted`). Turned off for zero-data-retention orgs (`taint:claude_code_zdr`) | `app:` session-start code `generateTitleViaCli`; `ion:` `claudeai_title_generation` setting | flag-gated (`claudeai_title_generation`) |
| Rename | Rename in place from the right-click menu, `/rename`, or a tool (`set_session_title`) | key `e+Je6V+XiA` "Rename session"; CL 1.9255 `/rename`; CL 1.11187 "Rename … edits the name in place" | seen in code |
| Pin / star | Pin chats or sessions to the sidebar; star sessions and projects. Pins survive sign-out | key `38d35X7TfO` "Pin session"; "Starred", "Unstar project"; CL 1.6259 | seen in code |
| Archive / unarchive / delete, bulk | Archive one or many sessions. Auto-archive skips sessions with uncommitted changes or a pinned nested session | key `WIm4/6845I` (`ion:c96d752d0-Dp6fyNgH.js`); "Archive session with uncommitted changes?"; CL 1.4758 bulk; CL 1.9255 | seen in code |
| Read / unread | Mark a chat, session or task read or unread. Completed but unread runs get a dot | key `9SFgRxgxgm`; "Unread completed run" (`ion:cfc18e0f4-C_Dr7nA2.js`) | seen in code |
| Search | Search chats, sessions and projects (⌘K). Search inside a project's chats | "Search chats and sessions..." key `OwUUsivkPe` (`ion:cbd6c85c8-DhJmjDyn.js`); CL 1.11187 ⌘K | seen in code; project-chat search flag-gated (`claude_ai_project_chat_search_main`) |
| Incognito chat | Chats left out of history and search, and not used for training | key `0Q+C363WP1` "Incognito chat" | seen in code |
| Folders / groups | Custom named session groups and folder grouping (see §6) | "Create and group by folder" key `5WRfMq5XwC` | seen in code |
| Queued follow-ups | Type while Claude works. Queued messages stack and send later | CL 1.5354, CL 1.9255 | seen in code |
| Export / share | Export one or many sessions; share chats within an org | "Export session" key `etQYz8bNj6` (`ion:shared-33-BnmCH4hK.js`); `export_transcript` tool | seen in code |
| Scroll memory | Each session keeps its scroll position | CL 1.8089 | seen in code |

## 2. Projects / workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Chat projects | Instructions plus knowledge files that Claude reads in every chat in the project | "Project instructions", "Claude references the same knowledge every time you talk to it in this project", "Add PDFs, documents, or other text to reference in this project" | seen in code |
| Project knowledge search | Claude searches project files with a tool instead of loading all of them | `ke("project_knowledge_search")` next to the gate `claude_ai_project_bananagrams` | flag-gated |
| Per-project memory | Separate memory per project, rebuilt each evening from that project's chats and private to each user | key `llWscTRrP/` (`ion:c274117ff-EmxIRL-V.js`) "Claude regenerates project memory every evening…" | seen in code |
| **Code projects** (new) | A project page for Code. It has an **overview / coordinator session** (`rail:"overview_session"`) plus **threads** (`code_projects_threads`). Settings tabs: General, Notifications, Resources, Environment, Plugins, Connectors, Usage, **Memory** (files such as `/notes/deploys.md`), **Threads**, **Thread rules**, Advanced. It also has a custom icon and color, project instructions, and a per-thread token and cost breakdown. Projects can be paused, resumed, restarted, archived or deleted | `ion:c57eefbba-D67ZJg13.js`, `ion:c0ee99eec-Bm8tvt-X.js` (`sl(i==="overview_session"?"code_projects_coordinator":"code_projects_threads")`); "Claude can read these in every session in this project" | flag-gated (`code_project_pages`, `code_projects_coordinator`) |
| Projects in the Recents sidebar | Project rows expand inline; "View project" opens the project page | CL 1.11187 | seen in code |
| Local projects | Projects stored only on this computer, for Cowork and Code. You can't add chats to them | "Local projects are only available on this computer", "Chats can’t be added to local projects" | seen in code |
| Bring a Chat project to Cowork | Copy a chat project into Cowork as a one-way copy | "Bring a project you made in Chat over to Cowork. Changes in Cowork won’t affect your project in Chat." | seen in code |
| Sticky project settings | Model and effort choices stick per project | `Zi("claude_ai_sticky_project_settings")` (`ion:shared-1-uKWXuHc9.js`); CL 1.3109 "project's settings.json model is used by default" | flag-gated |
| Space instructions | Cowork "Spaces" with their own instructions; a cleanup policy keeps "Spaces and memory" | key `57s+DEHazx` (`ion:ce28369f9-CE7JFunR.js`) | seen in code (UI surface not fully clear) |
| Recent folders | Every folder you've worked in is listed; press "+" to start a session there | CL 1.3561 | seen in code |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Account memory | Claude learns from your whole chat history. A summary is rebuilt nightly and doesn't include projects | "Here’s what Claude remembers about you! This summary is regenerated each night…"; "Generate memory from chat history" key `Lyw82eUMg3` | seen in code |
| Search past chats | A tool that searches earlier chats when needed ("Searched past chats") | key `kFCjIUtnx0` (`ion:c6499d975-_IB_E6Fi.js`); settings row with `gate:"claudeai_saffron_search_enabled"` | flag-gated |
| Memory edits | "Add to memory" on request. A list of changes you asked for that you can remove. A memory style setting | "Changes you asked Claude to make to memory. You can remove them any time."; "Couldn’t update memory style" | seen in code |
| Memory files (Code / Cowork) | Memory as editable files per session or project; `/memory` | "Edit memory files", "Couldn’t load this session’s memory files… send /memory" | seen in code |
| Cowork memory, team memory | Separate memory for Cowork. Team memory shared by group, with admin controls | "Cowork memory", "Manage which groups can use team memory" | seen in code; memory tool config gate `claudeai_memory_tool_config` |
| Import memory | Import memory from other AI providers. Import Claude.ai chats, projects and earlier sessions into the app | "Import memory from other AI tool providers" key `YA40dw3pEX`; key `fNW6KKXWgq` (`ion:shared-23-C8IBEf2w.js`) | seen in code |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Search models; switch mid-session (`/model`); pick another model when one is overloaded; 1M-context variants. Strings name Opus 4.7, Opus 4.8, Sonnet 4.6, Haiku and Fable 5 | "Choose a model", "Search models…"; CL 1.3561, 1.9659, 1.10628 | seen in code |
| Effort slider | Effort levels low, medium, high, xhigh and max, set per session or as a project default; "ultracode" | CL 1.10628 key `uYLQ5lDLZu`; `set_session_effort` tool; `ultracodeAvailable` in `ion:c57eefbba` | seen in code |
| Fast mode | Faster output at extra cost; toggled in the picker | CL 1.3109; `set_session_fast_mode` | seen in code |
| Auto mode | An automatic permission and approval mode (see §9) | CL 1.8555.1 | seen in code |
| Thinking view | One-line recap of thinking above each tool group; summaries on demand | CL 1.2581; gate `ccd_thinking_summary_on_demand` | flag-gated (on-demand part) |
| Third-party inference | Bedrock, Vertex and gateway setups for enterprise; model list can be filled from a URL | "Amazon Bedrock", "API key for the configured inference gateway", "Auto-populate the model picker from {url}" | seen in code (managed config). No local or Ollama models found |

## 5. Tools: MCP, connectors, extensions, skills, plugins

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Connectors (remote MCP) | Directory, OAuth, per-tool settings, "Always allow" for connector tools | "Settings → Connectors", many connector strings | seen in code |
| Desktop extensions | Local MCP extensions (settings flag `isDesktopExtensionEnabled`); MCP runtime in `app:mcp-runtime`; built-in GitHub and Office 365 MCPs | `app.asar/resources/github-mcp`, `office365-mcp`; `app:` `isDesktopExtensionEnabled` | seen in code |
| Skills | Upload `.skill`, `.zip` or `.md` with `SKILL.md`; personal and org libraries; bundled skills docx, pdf, pptx, xlsx, frontend-design, draft-design-system, pdf-reading | `app.asar/resources/bundled-skills/manifest.json`; "A .zip or .skill file must include a SKILL.md file." | seen in code |
| Plugins and marketplaces | Plugins bundle skills, commands, agents, hooks and MCP servers, served from GitHub marketplaces; org blocklist | "A hosted collection of files, served from a GitHub repository…", `blockedMarketplaces` | seen in code |
| Hooks | UserPromptSubmit, model-switch and WorktreeCreate/Remove hooks | "A UserPromptSubmit hook stopped this prompt…"; CL 1.9659 | seen in code |
| Mods | User mods that change themes and the interface | "A mod set the colors and the code theme…" | seen in code |
| Computer use, built-in browser, Claude in Chrome | Control the screen (`screen_*` tools), a built-in browser pane, the Chrome extension, iOS Simulator tools | `app:index.chunk-CknhaMei.js` `screen_click` …; `ccd_simulator_*` telemetry; "Allow computer use" | seen in code |
| Internal app-control MCP servers | The app exposes itself to Claude through tools: `ccd_session`, `ccd_session_mgmt`, `ccd_sidebar`, `ccd_view`, `ccd_window`, `ccd_pr`, `ccd_host`, `ccd_directory`, `ccd_settings`, `ccd_turn`, `scheduled-tasks` | `app:index.chunk-CknhaMei.js` (list in §6) | seen in code |

## 6. Agent sessions: Code, Cowork, background work (deep dive)

### 6a. Session list (sidebar)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Recents sidebar with "Group and sort" | Group by folder, custom groups, **PR state** or type; sort options; new sessions go to the top | key `wib5ZqAv1q` (`ion:index-BGZ9T-YP.js`); "Group by type"; CL 1.8089 PR-state grouping; CL 1.5354 sort; "New sessions go to the top. To sort it again, open Group and sort" | seen in code |
| Custom groups and sections | Create, rename and delete named groups; drag sessions in; "Move to group". Claude can do this too (`create_group`, `move_sessions`, `create_section`…) | CL 1.6608; "Allow Claude to move {session} to the section {group}?" | seen in code |
| Status per session | States: Working, Waiting, Needs input, Queued, Paused, Idle, Done, Completed, Failed, Stopped. A yellow dot means waiting on you. "Mark as completed" clears it without a reply. A completion-status sidebar | i18n state strings; CL 1.10628 key `QkU0RHQmpU`; gate `claudeai_completion_status_sidebar` | seen in code; completion sidebar flag-gated |
| Unread tracking | Unread dot for finished runs; mark read or unread | §1 | seen in code |
| Hover card / details | Hover card with session details: "Last active {when}", session info, usage | gate `code_session_hover_card_main`; "Last active" key `T9lm+rY8JK`; "Session details" key `v52hoKcuPM` | flag-gated (hover card) |
| Nested sessions | Sessions spun off from a session show nested under it; "Hide nested sessions" | key `ZT1Ad20lEI` (`ion:shared-59`, `ion:shared-1`) | seen in code |
| Projects as rows | Project rows in Recents expand inline | CL 1.11187 | seen in code |

### 6b. Naming, summaries, "where you left off"

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Auto title via CLI | First prompt produces a title (see §1); rename in place or with `/rename` | `generateTitleViaCli` | flag-gated |
| **/recap** | "Generate a one-line session recap". The recap card shows "Recap: {recap}" and can be dismissed | `ion:c1465f733-Bjo-nie-.js` slash table; key `jIrpaMjEu9` and "Dismiss recap" `eySncm5wxH` (`ion:cac57de41-C_2Dz0RV.js`) | seen in code |
| **Session chapters** | Divider "chapters" with titles and a floating table of contents; a message can be pinned as a chapter (the `mark_chapter` tool) | key `vS6GvwFrmg` (`ion:cf74bc599-URt2ijZk.js`); "Pin as chapter" `XbJErwjmO/` | seen in code |
| **Session goal** | A goal attached to the session that you can edit or clear; "Keep iterating until the goal is met" | key `KxIuTUvyOL` "Edit goal" (`ion:cf74bc599`) | seen in code |
| "Pick up where you left off" | Continue an imported or earlier session ("Pick up where you left off in {sourceName}") | key `WqA8mxnrzI` (`ion:c754d5f47-C6n5M7Ks.js`) | seen in code |
| Auto-resume | After sleep or a usage-limit reset, Claude resumes on its own ("My computer went to sleep… Please continue from where you left off") | strings; gate `ccd_auto_resume_rate_limit` | flag-gated |
| Session restore / warm sessions | Recent sessions open fast; a set number of sessions stays "warm" | CL 1.9255; flags `code_session_restore`, `ccd_warm_session_retain_count`, `ccd_keep_active_max_sessions` | flag-gated |
| Compact | `/compact` with a marker in the transcript ("Compacted session · saved {tokens} tokens"); warns when the prompt cache has gone cold | key `JEeNJA/xKM`; CL 1.9255 | seen in code |
| Next-step box | End-of-turn recap plus up to 2 action buttons (`ccd_turn` / `wrap_up`) | `app:` `"ccd_turn"` | seen in code |

### 6c. Tasks, plans, background work

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Todos / tasks panel | Claude's task list shown in a resizable panel ("Updated todos", "Resize tasks panel") | key `rw+BezBPAV` (`ion:c52b02f3f-C96S69cl.js`); `i6Chh6q9w4` | seen in code |
| Plan mode | Plan approval card; "Claude wants to leave plan mode" | key `TezqixWkPa` | seen in code |
| Background tasks pane | Lists background agents and dynamic workflows (many subagents in parallel); expand a row to see what each was asked and returned; stop them | key `PO+0DdDIId` (`ion:c73f45bc3`, `ion:cf74bc599`); CL 1.2773, CL 1.9659 | seen in code |
| Suggested follow-up tasks | Claude suggests follow-ups as a top-right notification; spin one off into a new session or handle it here (`start_session` / `dismiss_task`) | CL 1.2773; "Spin off a new task" | seen in code |
| Hand off to a new session | Move the current task into its own forked session (`hand_off_to_session`) | `app:index.chunk-Bu0FwHUl.js`; "Failed to hand off to a new session" | seen in code |
| Side chat | `/btw` or ⌘; opens a floating side chat without interrupting the main session. It can't edit files when worktrees or loops are active | key `F0d7cYdnAj`; CL 1.5354, CL 1.11187; flag `desktop_app_side_sessions` | seen in code |

### 6d. Parallelism, isolation, handoff

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Split view / own windows | Adaptive grid of sessions side by side; drag a session out or ⌘-click it to open its own window; keyboard focus moves between panes | CL 1.4758, 1.8555.1, 1.9255, 1.7196; `open_session_in`, `close_split` | seen in code |
| Worktrees | Each session can get its own git worktree ("Another session is running in this folder. Worktree gives this session its own copy"); kept worktrees can be cleaned up or discarded | many strings; tools `clean_up_worktrees`, `discard_kept_worktree`; gate `cai_epitaxy_worktree` | seen in code |
| Move to cloud | Pushes the branch, sends a transcript summary, and continues in a cloud session. You can then pick it up from phone or web | "A new cloud session will be created from this one. Your branch is pushed and a transcript summary is sent…"; `move_to_cloud` | seen in code |
| SSH and cloud environments | Run sessions on SSH hosts or on self-hosted runners ("{activeCount} of {maxSessions} sessions") | "Add SSH connection" key `2KV3yZmbGn` | seen in code |
| Dispatch | One continuous background thread you message from anywhere (phone). It shows highlights while a background conversation does the work; push notifications | key `MIchTR1xRO` (`ion:cf8e5c5b5`, `ion:ca25db325`); gate `claude_ai_dispatch_hide_for_new_users` | flag-gated |
| Routines / scheduled tasks | Prompts that run on a schedule or a trigger, listed in the sidebar; notifications on failure; can run in the cloud | CL 1.2581, 1.9255; key `fCiXKq63je`; IPC `_$_runScheduledTask`; gates `claude_code_routines`, `claude_ai_unified_routines` | flag-gated |
| Keep awake | Asks to keep the Mac awake while Claude works (`request_keep_awake`) | "Allow keep awake" | seen in code |

### 6e. Complete internal session-control tool list

All of these appear as quoted names in `app:index.chunk-CknhaMei.js`. They show what the app can do to its own sessions:

`list_sessions`, `get_session`, `set_session_title`, `archive_session`, `unarchive_session`, `delete_session`, `clear_session`, `stop_session`, `detach_session`, `send_message`, `search_session_transcripts`, `export_transcript`, `list_events`, `get_usage`, `set_session_model`, `set_session_effort`, `set_session_fast_mode`, `set_session_permission_mode`, `set_session_output_style`, `set_remote_control`, `create_group`, `rename_group`, `delete_group`, `list_groups`, `create_section`, `rename_section`, `delete_section`, `list_sections`, `move_sessions`, `set_pinned`, `set_unread`, `mark_completed`, `set_view`, `mark_chapter`, `start_session`, `list_start_targets`, `move_to_cloud`, `hand_off_to_session`, `dismiss_task`, `show_pane`, `close_pane`, `get_layout`, `set_transcript_view`, `open_session_in`, `close_split`, `get_window_layout`, `set_sidebar_collapsed`, `bind_pr`, `unbind_pr`, `get_status`, `set_auto_merge`, `set_monitor`, `clean_up_worktrees`, `discard_kept_worktree`, `open_in_editor`, `reveal_path`, `request_keep_awake`, `get_storage_usage`, `request_directory`, `change_directory`, `get_settings`, `set_setting`.

The session-management side has several parts:

- **Sidebar:** groups and sections, with pin, star, unread and completed markers.
- **Titles:** set automatically, then editable.
- **Recap:** `/recap` makes a one-line summary.
- **Chapters:** a table of contents inside each session.
- **Session goal.**
- **Hover and details cards.**
- **Nested sessions.**
- **Background-tasks pane.**
- **Follow-up spin-offs.**

There is no single "dashboard of everything I left open" view. The closest are the Code project overview / coordinator session (flag-gated) and Dispatch.

## 7. Artifacts, canvas, previews, file outputs

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Artifacts | Interactive pages with sharing, comments (Claude reads and answers comment threads), data store, file uploads, version saves, pin; "AI-powered artifacts" that call Claude | many "Allow Claude to … artifact" strings; bridge API `claudeDesktopArtifactPane`; `app:artifactAppWindow.js` | seen in code |
| Live artifacts | Dashboards that refresh from connectors ("Last updated {time}. Refreshes when this turn ends.") | strings | seen in code |
| Design canvas | `/design` drafts a canvas artifact (Claude Design preview); Claude Design projects | slash table; `app:designWindow.js` | seen in code |
| Live preview / browser pane | Starts dev servers, previews them, takes screenshots, inspects the DOM; you can draw on the preview to show Claude | CL 1.4758; "Browser panes" | seen in code |
| Files panel, diff pane, editor | File tree with fuzzy find, in-place edit, Markdown preview, `#L5-L20` links, open in editor | CL 1.3561, 1.4758, 1.6608, 1.8555 | seen in code |
| Office outputs | docx, pptx, xlsx and pdf skills; office add-in bridge | bundled skills; `app:index.chunk-DBRuLKrT.js` `[office-addin-ipc]` | seen in code |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Attachments | Files, images (up to 20 per message in local sessions), videos as chips, ⌘U, attach a message or selection as context | CL 1.6259, 1.8089, 1.8555, 1.3561 | seen in code |
| Voice | Dictation and voice mode; read aloud | key `YABxnXczOX` "Cancel dictation"; `ht("voice_web_read_aloud_opus")` | seen in code / flag-gated (read aloud) |
| Screenshots | Capture a screenshot into the chat | "Capture screenshot" | seen in code |
| Quick entry | Global shortcut window (Option+Space) | key `KqNLdIdRUj` (`ion:cc20c35ef`); `app:quickWindow.js`; `app.asar/resources/quick-actions` (macOS Quick Action) | seen in code |
| Slash commands | Built in: `/init`, `/review`, `/compact`, `/clear`, `/context`, `/recap`, `/design`, `/dataviz`, `/verify`, `/debug`, `/simplify`, `/run`, plus `/rename`, `/rewind`, `/model`, `/usage`, `/btw`, `/feedback`, `/memory`, `/fork`; plugin and skill commands | `ion:c1465f733-Bjo-nie-.js`; changelog | seen in code |
| @-mentions | Files, agents from `.claude/agents`, `#123` issue links | CL 1.9659, 1.3883 | seen in code |
| Number keys | Answer Claude's questions by pressing a number | CL 1.10628 | seen in code |

## 9. Permissions, sandbox, safety

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Permission modes | Default, Accept edits, Auto mode (with block lists), Bypass permissions, Plan | "Accept edits mode (…)", "Actions that Auto mode blocks…"; `name:"auto_mode"`, `"bypass_permissions_mode"` in `app:index.chunk-CknhaMei.js` | seen in code |
| Allow once / always | Saved per device, per site and per artifact tool; kept after you quit the app | CL 1.6259 | seen in code |
| Confirm agent actions on the app | Each self-control tool asks first ("Allow Claude to rename {session}…?") | dozens of "Allow Claude to <b>…</b>" strings | seen in code |
| Sandbox / VM | Local sandbox for file analysis; secure VM features for Cowork | "Allow Claude to run code in a local sandbox…"; `secureVmFeaturesEnabled` in `app:` | seen in code |
| Electron hardening | Fuses: RunAsNode off, NodeOptions off, inspect off, ASAR integrity on, OnlyLoadAppFromAsar on | REA `inspect-electron-fuses` | seen in code |
| Admin and managed policy | Allowed folders, marketplace blocklist, Remote Control admin toggle, network filters | "Folders that Claude can use…", gate `cowork_remote_control_admin_toggle` | seen in code |

## 10. Git, diff, PR, code review

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Diff pane with line comments | Review changes, comment on lines and send the comments to Claude; resolved comments collapse | key `bCILK82Hiw` (`ion:c165e649d`); CL 1.6608 | seen in code |
| Commit, push, create PR | Commit from the app; "Add a GitHub remote to create a pull request" | strings | seen in code |
| PR bar | Shows the session's PR, including related and stacked PRs; bind or unbind a PR | CL 1.5354, 1.9659; `bind_pr` | seen in code |
| Auto-fix CI, auto-merge, auto-archive | Watch a PR, fix failing CI, merge automatically, archive when merged | key `QLxsGciv4c`; `set_auto_merge`, `set_monitor` | seen in code |
| `/review` and Code Review | Reviews diffs; a paid Code Review product | slash table; "enable Fast mode and Code Review" | seen in code |
| Security projects | Claude Code Security scans repos and findings for threat models | gates `claude_code_security_*` | flag-gated |

## 11. Project management and task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Start a session from an issue | "Import Linear issue" and "Import GitHub issue" in the new-session flow | keys `cVNr84aM0u`, `6Su1BR8fC0` (`ion:c73f45bc3`, `ion:cc43287c9`) | seen in code |
| Todos panel and goal | Per-session task list and goal (see §6c) | above | seen in code |
| Code project overview / coordinator | One coordinator session per project over many threads, with thread rules and usage (see §2) | above | flag-gated |
| Connector prompts | Starter prompts for Linear, Asana and Jira (for example "Brief me on my Linear queue") | strings | seen in code (prompt templates only) |
| Real tracker features | No built-in kanban, backlog or milestones; Linear and GitHub reach the app through connectors only | absence of strings | inferred |

## 12. Notifications, multi-device, sync, remote control

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Desktop notifications | Finished while you're in another app; permission requests, questions, task complete; routine failures; sound and attention settings | CL 1.7196, 1.9255; "Changed task complete notifications" | seen in code |
| Remote Control | Control a local session from phone or web; title-bar badge; on by default for new sessions as an option | CL 1.6608, 1.9255; `set_remote_control`; gates `claude_code_remote_control`, `ccd_remote_control_serve_main`, `cowork_remote_control` | flag-gated |
| Cowork remote / device election | Only one Cowork agent device at a time; link, revoke and re-enrol devices | "A Cowork agent is already running on {machineName}…"; gates `cowork_remote_device_*` | flag-gated |
| Mobile handoff | QR codes for iOS and Android; "Pick up this session from your phone, the desktop app, or the web" | strings | seen in code |
| Sync | Global instructions sync to the account; cloud tasks visible on other devices | "Your global instructions are over {max} characters — trim them to sync" | seen in code |
| Hardware Buddy | Pair Bluetooth "Buddy" devices in Cowork | `app:buddy.js`, bridge `buddy`; IPC `_$_pairDevice`, `_$_scanDevices` | seen in code |

## 13. Settings and customization

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Settings sections | General, Appearance, Privacy, Capabilities, Connectors, Extensions, Developer, Claude Code, Cowork, Notifications, Keyboard shortcuts, Account, Billing, Usage | i18n section labels | seen in code |
| Appearance | Code font and theme; mods can override them | CL 1.7196 | seen in code |
| Instructions and styles | Custom/global instructions; output styles per session; personal styles | "Add custom instructions", `set_session_output_style` | seen in code |
| Sidebar customization | "Edit sidebar…", choose which items show | "Choose which items appear in your sidebar." | seen in code |
| Retention | Auto-delete chats and Cowork tasks after N idle days (projects, spaces and memory stay) | strings | seen in code (admin/managed) |
| Usage | `/usage`, `/context`, usage-limit notices with reset times, per-project usage breakdown | CL 1.7196, 1.10628 | seen in code |

---

### Limitations

- I could not read main-process feature flags by name, because they are numeric hashes.
- REA's semantic pass skipped many large chunks and ended without fully confirming cleanup (`cleanup_incomplete`).
- Many strings belong to enterprise or admin surfaces. Their presence does not mean a consumer account can see them.
- The changelog embedded in the app stops at 1.11187.0 (2026-06-04). Newer features are known only from strings and flags.
