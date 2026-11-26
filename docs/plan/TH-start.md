# TH phase start: Home, the project panel and Automations

Item [TH.1](../../IMPLEMENTATION_PLAN.md#th--home-project-panel-and-automations), written 2026-11-25 from Sean's review of the [design canvas](https://claude.ai/code/artifact/baaec897-c220-4d29-b7f5-52fcd4dad79f) ("The canvas looks great. Let's move forward").

**TL;DR:** Warpcore is a chat that coordinates work. Projects hold project work. Automations hold the small jobs that run on a schedule. Home shows one board of everything that needs you. Nothing that arrives while you read moves the page.

## The model

| Thing | What it is | Where it lives |
|---|---|---|
| Chat | The front door: questions, answers, and asking for work | Home and Recents |
| Project | Threads, a board of tasks, docs, and zero or more repos | The sidebar's project list, and its own page with a right panel |
| Task | One piece of work an agent does once. A repo is optional ([#47](https://github.com/snds/warpcore/pull/47)) | The project's board, or Home when it has no project |
| Automation | A saved instruction plus a trigger. Each run makes a task or a notice | Automations, top level |
| Workflow | Several steps with gates, drafted by an agent, run without one | Backlog. Not in this phase |

Chat picks the lightest fit for a request: answer it, act through a connector, make a task, or make an automation. "Remind me to check the chili" is a Reminder, never a coding task ([#48](https://github.com/snds/warpcore/pull/48) stops the coding task; TH.6 adds the Reminder).

## Navigation

- One shared sidebar component on every screen: Search, Home, Chats, Automations, Docs, then Projects. Same items, same order, same project icons everywhere.
- No Projects page. The sidebar's Projects heading has a + button, and the list ends with a "New project" row.
- Each project shows its icon on a tint of its colour, and a dot when something needs you.
- Recents lists chats outside projects only, one line each, with a small icon for what the chat made (design, document, deck). Project threads live under their project.

## Home

- A greeting, then one board across all projects, grouped by state: Needs you, Working, To review, Coming up, and Done (folded).
- Filters: state chips, Project, and Kind (threads, tasks, automations).
- Each row: status mark, title, one grey line of what's next, age, and one action (Reply, Answer, Open, Review, Edit). The action opens the right thread or dialog.

## The header row and the right panel

- One header row across the window, split by the same divider as the content. The panel runs edge to edge, top to bottom.
- The panel is open or hidden. There is no icon rail. Hidden, only the panel toggle stays, with the needs-you dot.
- **Project:** tabs Threads (with a count), Context, and +. Threads is the project's board, grouped by state, with ended work folded. Context holds instructions, memory, repos and files, docs and artifacts.
- **Coding chat:** header toggles open panes: Overview (environment, context use, connectors, changes), Terminal, Changes, Files, Browser. Panes stack and sit side by side, each with expand and close.
- **Plain chat:** the same, without Terminal and Changes. A chat becomes a coding chat once it used the coding alias, has a repo, or made code changes, and stays one.

## The project header and menus

- The project's icon tile opens a picker: search, Unicron's icon set, ten colours including none, and "Reset icon and color". Projects only.
- Click the name to rename it in place. Enter saves, Esc cancels.
- One menu, three variants, with the same shortcut letters:

| Item | Chat row | Coding chat row | Project row | Project header |
|---|---|---|---|---|
| Open PR (G), Open in › | | Yes | | |
| Open in new window (O) | Yes | | Yes | Yes |
| Pin (P), Rename (R) | Yes | Yes | Yes | Yes |
| Mark as unread (U) | | Yes | Yes | Yes |
| Fork (F) | | Yes | | |
| Move to section ›, Move under › | Section only | Both | | |
| Duplicate, Copy link (C) | Yes | | | |
| Notifications › | | | Yes | Yes |
| Settings (S) | | | Yes | |
| Send feedback | | | | Yes |
| Archive (A), Delete (D) | Yes | Yes | Yes | Yes |

- Inactive and Delete (Sean, 2026-11-26):
  - **Make inactive** is the safe choice. Its chats are archived but stay tagged to the project, its artifacts stay in the artifact library, and the project leaves the sidebar. It can be made active again.
  - Its automations wait while it is inactive, and run once when it is made active again (a guess, told to Sean).
  - **Delete** is for good. A dialog asks for the project's exact name before Delete turns on. It removes everything specific to the project: chats, tasks, docs and artifacts, and automations. Nothing can be restored.
- Artifact library: every artifact goes there when it's made, tagged with its chat and its project, and stays visible when its project is inactive.
- Project Settings: name, icon and colour, instructions, repos and folders (a default for new tasks), work or personal, notifications default, allowed connectors (and Linear's team), its automations, Archive and Delete.

## Automations

- The list: type chips (Reminders, Check-ins, Scheduled tasks, Watches, Paused), then rows on a fixed grid: icon, description, next run, one icon button (edit, play for Run now, arrow for Open), and the on/off switch at the far right.
- New automation: pick a type, and the dialog shows only that type's fields, a plain-English summary, then Cancel and Create.

| Type | Fields | Runs as |
|---|---|---|
| Reminder | What, when, repeat | A notification on Home and the phone. No agent |
| Check-in | A question, how often, answer in (new chat, same chat, a project's chat) | A chat message |
| Scheduled task | What to do, how often, project, repo and spend cap (folded) | A task, shown on the board |
| Watch | What to check, how often, "tell me only if" | Quiet unless the condition is met |
| When… | A connector event and what to run | Later, after connectors |

- Anything that spends money or changes a repo asks for approval on its first run, with "always allow" per automation.

## Messages and the coordinator chat

- Hover a message for React, Reply and Copy. Right-click adds quick reactions and "Copy as Markdown". Selecting text offers Reply (quoting just the selection) and voice.
- Reply puts a one-line quote in the composer, with × to cancel.
- Reactions are display only: an emoji never approves anything.
- An artifact chip opens the artifact dialog: the artifact large, its thread beside it, paging between artifacts.
- A "New" divider marks where unread starts. While an agent works, one line shows what it's doing ("Thinking", "Running a command", "Asking Linear") and a timer per step. A finished step folds to a quiet line.
- Coordinator chat only: a link above a message names the thread it came from; a link below names the thread it started, with dots while it works; "N threads" opens a menu of threads with their states.

## Rows and notices

- One row component for every list: status mark, one-line title, age; one grey line under it; unread as a small dot or badge. Ended work folds under Ended. Rows grow when text wraps; nothing has a fixed height.
- Notices never move the page:

| Level | Example | Shown as |
|---|---|---|
| Tag | One fallback answer | A label on the message |
| Needs you | Repeated fallbacks, a question, a review | A Home row and the dot |
| Toast | Something you must see now | A corner toast that moves nothing |
| Blocking | Work content to a provider not allowed for work | Stopped, with a dialog |

- A review card is compact: title, one line of outcome, Review changes and Discard. The agent's summary sits behind "Show details". Review opens the change directly.

## Connectors

- MCP connectors give chat and tasks tools (Linear, Calendar, GitHub), through Synapse, so tokens stay in sy-access and writes can wait for an OK.
- The Linear mirror stays, as the automatic status feed (T3).
- Each connector needs its own icon asset, and there's one fallback connector icon. The canvas uses placeholders.

## Rules for the build

- Unicron components and tokens only. Icons are Unicron's set, drawn from Material Symbols Rounded (the canvas marks each with its name in `data-icon`). Unicron still lacks mic, add_reaction, markdown and keyboard_return: add them there first.
- New Unicron parts this needs: an emoji picker, a header-only context panel, and the menu variants.
- No hard-coded colours, spacing or radii in app code.

## Assumptions

| # | Assumption | Undo cost |
|---|---|---|
| A1 | Projects have one owner, so pin and unread are stored on the project | Low |
| A2 | A chat that has ever acted as a coding chat stays one | Low |
| A3 | Reminders need a scheduler in the API and a push (T6.3) to reach the phone | Medium |
| A4 | Reactions carry no meaning to agents | None |
