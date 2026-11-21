# Claude Code Projects: teardown (2026-11-21)

**What it is, in one paragraph.** A Claude Code Project is one long-running "coordinator" conversation. You drop work into it. The coordinator decides whether to answer in place, start a new **thread**, or pass the work to an existing thread. Each thread is a full Claude Code session, usually in the cloud, sometimes on your own computer through Remote Control. Threads report back with a short status card. An **Overview** pane groups threads by what they need from you. Project memory, project instructions, repositories, a file **Library** and **scheduled tasks** give every thread the same starting context. It is a public beta on Pro, Max and Ultra (launch post dated 2026-09-17), and it rolls out gradually.

**How it is built, under the hood.** A project is a **"channel"** (a chat-room-like timeline, internally "hearth"). Threads are **thread roots** in that channel, and one or more cloud or device **sessions** are bound to each root. The coordinator is the channel's **"overview session"** (`overview_session_id`, `coordinator_session_id`). It talks to the channel through a server-side MCP server called **`hearthbot`**. The same backend also powers Claude Tag (Claude in Slack): the tool set includes `search_channels`, and the prompts talk about "Slack, Teams, or a shared project". In the web client the feature's internal name is `epitaxy.grouping`.

## Method and evidence

- **Docs**:
  - `code.claude.com/docs/en/claude-projects` (main page, read in full)
  - `/en/routines`, `/en/remote-control`
  - The launch post `claude.com/blog/projects-redesigned` (2026-09-17)
  - Support article 9517075 (chat Projects)
- **App bundle**: the Claude desktop app's web client, `ion-dist`, extracted earlier to `scratchpad/rea/claude/ion/` and reused here. Projects UI code lives in these chunks of `ion/assets/v1/`:
  - `cb35699d0` (thread state table)
  - `c7b94ea65` (thread cards)
  - `cca4865c3` (Overview sections)
  - `c57eefbba` (settings)
  - `c4fe8412a` (thread wire format)
  - `shared-25` (project wire format)
  - `c6a3e211d` (thread rule defaults)
  - `c2be7acad`, `ce7ba0094`, `c13d58fb0` (error codes)
- **Binary**: Claude Code 2.1.311 strings, `scratchpad/rea/claude-code/strings.txt`. The useful parts:
  - The `hearthbot` tool map (around line 353493)
  - The project recap prompt (`PROJECTS_RECAP_SYSTEM_PROMPT`, line 392549)
  - The thread-trust rules for auto mode (around lines 359921 and 246480)
  - The Remote Control bridge requeue code (around line 42066108 of the raw bytes)
- **New evidence files** in `scratchpad/rea/claude-projects/`:
  - `grouping-events.txt`: 374 Projects telemetry events. They read as a feature map.
  - `events-all.txt`
  - `dm-all.txt`: UI copy from the project chunks
  - `i18n-targeted.txt`, `i18n-thread.txt`
- **Copy in the app comes from the server.** Most labels in the app (for example "Ready for review") are short hashed IDs. The server sends their text at run time, so the bundle holds the logic, not the wording. Wording below comes from the docs.
- **Static only.** Nothing was launched, and no session or credential was touched.

**Confidence key:**
- **Docs**: stated in public docs.
- **App**: seen in the desktop/web bundle code.
- **Binary**: seen in the CLI binary.
- **Flag-gated**: the code exists, but it sits behind a gate, a killswitch or a server flag, or the docs don't mention it. It may be off for most people.

---

## 1. Architecture at a glance

```mermaid
flowchart LR
  U[You: browser, desktop app, phone] -->|messages| TL[Project timeline = channel]
  TL --> CO[Coordinator = overview session<br/>low effort, Opus by default]
  CO -->|hearthbot MCP tools| TL
  CO -->|start_thread_session| T1[Cloud thread<br/>own branch, own sandbox]
  CO -->|start_folder_thread| T2[Local thread<br/>Remote Control on your Mac]
  CO -->|relay: message_thread| T1
  T1 -->|reply / update_status / recap card| TL
  T2 -->|reply / update_status / recap card| TL
  T1 --> PR[GitHub PR + auto-fix watch]
  OV[Overview pane] -. reads thread status .- TL
  MEM[(Project memory<br/>MEMORY.md index)] --- T1
  INS[[Instructions, up to 16k chars]] --- CO & T1 & T2
  LIB[(Library: uploads + thread outputs)] --- T1
  ST[Scheduled tasks] -->|run as threads| TL
```

---

## 2. Surfaces, plans, rollout

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Where it runs | claude.ai/code, the desktop app's Code tab, and the iOS/Android apps. Not in the CLI, VS Code or JetBrains. Not on Bedrock, Vertex or Foundry | docs "Limitations"; route `claude.ai/code/projects/browse` in `ion` chunks | Docs + App |
| Plans | Pro, Max and Ultra. Not Team or Enterprise yet. Rollout started with people who used cloud sessions and had no chat or Cowork projects | docs note; blog | Docs |
| Finding it | **Projects** in the sidebar, or under **More**. A waitlist exists | docs | Docs |
| Owner | One user. You can't share a project or a thread, and there are no org controls during the beta | docs "Limitations" | Docs |
| Sharing (hidden) | The code has members, roles, invites, "Join project", "Leave project", per-member `notify_level`, and "shared project" rules in the auto-mode prompt | `gC=["account_id","role","notify_level","joined_at"]` (`shared-25`); events `member_added`, `joined`, `invite_link_copied`; binary `NVs()` "a project member's own session in a shared Claude Code Project" | App + Binary, flag-gated |
| Early-access cutoff | Old early-access threads went read-only | "Projects early access has ended. This session is read-only." (`cc43287c9`) | App |

## 3. Creating a project

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| New project dialog | Only **Name** is required. The optional goal ("What do you want to work on?") is one line. **Context** takes GitHub repos, files, folders and Google Drive folders, each added with **+** | docs; events `create_dialog_cx_goal_typed`, `create_dialog_cx_drive_picker`, `create_dialog_repo_selected`, `create_dialog_repo_suggestions_shown` | Docs + App |
| GitHub checks | The dialog checks for the Claude GitHub App, push access and SSO, then shows "Check again". A `/web-setup` token is not enough; threads need the App | docs; events `repo_github_app_check_*`, `github_setup_steps` | Docs + App |
| "Get started" gate | If you have old claude.ai projects, you must upgrade or archive them first | docs | Docs |
| First turn on its own | On your first project, Claude acts before you send anything. It may start one read-only exploring thread, or post **Setup recommendations** (repos, scheduled tasks, threads to start, all switched on) with an **Update setup** button | docs; events `setup_proposal_rendered/_rejected`, `setup_routine_applied`, `onboarding_suggestions_*` | Docs + App |
| From an existing session | A cloud session's menu has **Continue in project**, with **Continue as new project** or a pick of an existing project. A **Set up project** banner does the same but stops the running turn | docs; event `session_moved_in`, `session_imported` | Docs + App |
| From a local session | Works only after you connect the session with Remote Control, and not while **Require trusted devices** is on | docs | Docs |
| Icon and color | Each project has a custom icon and color | "Customize project icon and color" (`c57eefbba`); fields `icon`, `color` | App |

## 4. The coordinator conversation

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Role | It takes what you send and decides: answer here, start a thread, or route to an existing thread. It sees what threads report, not every step they take | docs "How a project is organized" | Docs |
| Routing | Quick questions get an answer in place. New work gets a new thread, or goes to the thread already in that area. Several unrelated tasks become several threads. Claude tells you which | docs; client tracks `threadRoute: "started" \| "routed"` (`c776108c1`); event `thread_routed` | Docs + App |
| Context | It never runs out of context. It works from recent messages, recent threads and project memory, not its whole history | docs "Choose models and let Claude manage context" | Docs |
| Model | Coordinator model and effort can be set apart from the threads. Default is Opus at low effort | docs; `overviewDefaultModelId`, `threadDefaultModelId`, `gbHearthDefaultEffort` in settings code; events `coordinator_model_changed`, `coordinator_effort_changed` | Docs + App |
| No connectors | The coordinator has no MCP connectors. Work that needs one goes to a thread | docs | Docs |
| Suggested threads | Claude can propose threads instead of starting them. Each has a start arrow, and **Start all** starts every one | docs; copy "Start all"; `pending_thread_card` | Docs + App |
| Steering by talking | "Propose before starting", "at most two at a time", "shorter updates", "don't open a PR until I see the plan". Claude saves these to memory as preferences, **not** enforced caps | docs "Tune how Claude runs a project" | Docs |
| Decision cards | The coordinator can post a question with options as a card, and close it later | tools `ask_decision` (alias `request_decision`), `close_decision`; `openDecision` on thread rows | Binary + App |
| Progress checklist | The coordinator (or a thread) can post a live checklist: a header plus up to 32 items, each ✅ done, ✱ in progress or ○ pending, up to 512 chars each | tool `update_status` (alias `update_progress_checklist`); parser `Nl()` with `Rm=32`, `Em=512` | Binary |
| Widgets | The coordinator posts structured cards, such as setup proposals and suggestions | tool `post_widget`; events `widget_row_*` | Binary + App |
| Restart | A "Claude hasn't responded" banner offers **Restart Claude**. Threads are not affected | docs; events `worker_degraded_banner_*`, `worker_restarted` | Docs + App |

### Coordinator tool set (`hearthbot` MCP, server at `/v2/ccr-sessions/{id}/hearthbot/mcp`)

The binary lists the tool names plus newer aliases (old → new).

| Group | Tools (alias in brackets) | What they do |
|---|---|---|
| Talk | `reply` (`post_message`), `no_reply_needed`, `update_message` (`edit_message`), `react`, `unreact` | Post or edit in the timeline or a thread. Tell the server "nothing to say" |
| Threads | `start_thread_session` (`start_thread`), `start_folder_thread`, `list_thread_sessions` (`list_threads`), `set_thread_label` (`rename_thread`), `set_thread_resolved`, `list_thread_connectors` | Start cloud or local threads, list them, rename them, mark them done |
| Read | `fetch_thread` (`read_thread`), `fetch_project_timeline` (`read_project_chat`), `fetch_messages` (`read_messages_by_id`), `search_channels` | Read a thread's results, the whole timeline, or messages by ID |
| Project | `list_project_prs` (`list_prs`), `list_project_files`, `read_project_file`, `list_project_artifacts`, `pin_artifact`, `unpin_artifact`, `list_project_members`, `get_project_session_id`, `get_channel_session_id` | See PRs, the Library, artifacts and members |
| Memory | `read_memory`, `update_memory` | Read and write project memory |
| Decisions and status | `ask_decision` (`request_decision`), `close_decision`, `update_status` (`update_progress_checklist`) | Option cards and progress checklists |
| Other | `switch_model`, `set_time_zone`, `suggest_connectors`, `post_widget`, `report_issue`, `cookie_sign_in_request` | Model change, time zone for schedules, connector nudges |
| Write-gated subset | `update_memory`, `update_message`, `set_thread_resolved`, `switch_model`, `pin/unpin_artifact`, `report_issue`, `set_time_zone`, `cookie_sign_in_request`, `post_widget`, `suggest_connectors` | Listed in a separate set (`wgi`). Most likely these need the write or permission path |
| Second server: "Claude Code Remote" (`/v2/ccr-sessions/-/meta/mcp`) | `list_triggers`, `create_trigger`, `update_trigger`, `delete_trigger`, `fire_trigger`, `send_later`; `add_repo`, `check_repo_access`, `list_repos`, `register_repo_root` | Scheduled tasks (triggers), "send me this later", and adding repos to the project or to a thread |
| Messaging in the transcript | `__message_coordinator`, `__message_thread` | How a thread and the coordinator message each other (relays) |

Evidence: binary line 353493 (`cu="hearthbot"`, alias map `d`, `KXr`, `l`; sets `bgi`/`wgi`) and line 369527 (`__message_coordinator`, `__message_thread`). Confidence: Binary. The tool descriptions are on the server and are not in the binary.

## 5. Threads: lifecycle and states

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| What a thread is | A separate session with its own context window. It does one piece of work and reports back. A cloud thread works on its own branch, cut from the default branch | docs; blog | Docs |
| What it starts with | Project instructions and memory, repos and files, each repo's `CLAUDE.md`, `.claude/CLAUDE.md` and root `.claude/rules/`, plus repo skills, agents and commands. It also gets your claude.ai connectors and the project's cloud environment. It does **not** get `.mcp.json`, settings hooks, permission rules, `env`, or plugins from settings | docs table "What threads pick up" | Docs |
| PR behavior | It opens a PR when asked, or on its own for a concrete fix. It then watches the PR with auto-fix on: it pushes fixes when CI fails, answers review comments, and says when the PR is ready | docs "Review a thread's pull request" | Docs |
| Wakes on PR events | An idle thread that watches a PR wakes up, and uses your plan, when CI fails or a review comment arrives | docs; wake origins `github_webhook`, `trigger_fire` (`Dm` set in binary) | Docs + Binary |
| Several sessions per thread | A thread row can hold several bound sessions over its life, such as a review session or a requeued device run | `bound_sessions`, `boundSessionIds`, `reviewSessionId`, `workingSessionId` (`c4fe8412a`, `c7b94ea65`) | App |
| Sandbox pause | A cloud sandbox pauses between turns. If it can't resume, the thread starts from a fresh clone and **uncommitted work is lost** | docs "Limitations" | Docs |
| Out of context | "Claude ran out of context on this turn" appears. Sometimes the thread goes on in a fresh session; otherwise you ask for a new thread | docs | Docs |
| Turn cap | "Reached the turn limit" comes from `CLAUDE_CODE_MAX_TURNS` | docs | Docs |
| Threads don't move | A thread belongs to the one project that started it. You can't move, copy or detach it, and you can't merge projects | docs | Docs |

### The state model (three layers)

**Layer 1: server thread status.** The wire enum is `THREAD_STATUS_*`: `resolved`, `failed`, `working`, `needs_input`, `archived`, `idle`. It comes from `GE` in `shared-6-Bi6NjF-Q.js`.

**Layer 2: client "board" state.** The client works this out from the server status, the session status, PR signals, the task board, reminders and who is waited on. Source: `cb35699d0-BKnItC1O.js`, the table `c` and the function `l()`. The order of checks:

1. Resolved by a person or Claude → `resolved`.
2. Board task is blocked → `needs_input`.
3. Session failed → `failed`.
4. Start failed → `needs_input`.
5. Working → `running`.
6. Archived → `archived`.
7. Server says it needs input, or the PR is failing → `needs_input`.
8. Board task done or cancelled → `done`; in progress → `in_progress`; open → `todo`.
9. Otherwise: a session has an open review PR → `review`.
10. A session has a landing PR (approved or queued) → `landing`.
11. Session paused → `paused`.
12. Else → `idle`.

After that, two overrides apply:

- A future `remind_at` (a reminder) → `remind_later`.
- `needs_*` while waiting on other people → `waiting_others`.

**Layer 3: Overview group ("files").** Each board state maps to a group. The mapping comes from the bundle; the labels come from the docs.

| Board state | Overview bucket | Docs label | Meaning |
|---|---|---|---|
| `needs_input`, `failed` | `needs` | **Waiting on you** | Needs your reply or approval, or it failed |
| `waiting_others` | `others` | (hidden, shared projects) | Waiting on another member |
| `running`, `in_progress` | `running` | **Working** | Still running (a spinner) |
| `review` | `review` | **Ready for review** | PR open, awaiting review |
| `landing` | `landing` | **Landing** | PR approved or in the merge queue |
| `idle`, `paused`, `todo`, `done` | `active` | **Idle** | Finished, waiting on nothing |
| `remind_later` | `later` | (hidden: reminders) | Snoozed until `remind_at` |
| `resolved`, `archived` | `resolved` | **Resolved** | Marked done; archived threads also land here |

**Resolve rules.** You can resolve a thread from its menu. Claude resolves it once you take the last step, such as merging its PR. It also resolves on its own after a week with no activity. You can reopen it from the same menu.

The bundle shows two **Thread rules** settings with defaults: `quietAfterDays: 3` and `autoResolveDays: 7`. The validator requires the auto-resolve days to be more than the quiet days. The resolver is recorded as `resolved_by_account_id` (a person), `resolved_by_session_id` (Claude), or neither (the timer).

Evidence: docs table, plus `c6a3e211d` (defaults), `c57eefbba` (`us`/`ds`/`fs`), and `c4fe8412a`. Confidence: Docs + App. The "quiet" meaning (a thread fades in the list after 3 days?) is inferred.

### Thread state diagram

```mermaid
stateDiagram-v2
  [*] --> Starting: coordinator start_thread_session / start_folder_thread
  Starting --> WaitingOnYou: start_failed (no GitHub access, setup script failed, device off)
  Starting --> Working: sandbox or device ready
  Working --> WaitingOnYou: needs_reply / needs_approval (permission prompt, question)
  Working --> WaitingOnYou: failed (API, auth, infra) or failing PR
  WaitingOnYou --> Working: you answer inside the thread
  Working --> ReadyForReview: done + PR open
  Working --> Idle: done, no PR (answer, file, finding)
  ReadyForReview --> Working: CI fails / review comment (auto-fix wakes it)
  ReadyForReview --> Landing: PR approved or queued to merge
  Landing --> Resolved: PR merged (Claude resolves after your last step)
  Idle --> Working: follow-up routed here, or a scheduled run continues it
  Idle --> Later: remind later (flag-gated)
  Later --> Idle: remind_at passes
  Idle --> Resolved: you mark done, or 7 days quiet (autoResolveDays)
  ReadyForReview --> Resolved: you mark done
  Resolved --> Idle: Reopen from menu
  Working --> Paused: project paused
  Paused --> Working: resume, then next message
  Resolved --> [*]
  note right of WaitingOnYou
    Overview group "Waiting on you"
    the Threads button shows a dot
  end note
```

## 6. Thread naming and the recap card

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Thread title | It comes from the thread's label (`display_name`), set by the coordinator with `set_thread_label` / `rename_thread`, or from the session title. You can rename it from the thread menu | `vg()` in `c0ee99eec` (`title`, `named`); event `thread_title_action`, `thread_title_suggest` | App + Binary |
| Recap card | After each thread turn, a side model writes a **status card** for the owner, so the owner doesn't have to open the thread | `PROJECTS_RECAP_SYSTEM_PROMPT` (binary); gate `tengu_projects_thread_recap`; entrypoint `remote_projects` | Binary, flag-gated |
| Card fields | `state` (needs_reply / needs_approval / done / failed / working); `headline` (≤60 chars, used for the row and the phone push); `needs` (the exact ask); `happened` (≤100 chars, what it did); `needs_you` (≤100 chars, one verb and one object); `reply` (≤8 words, a one-tap answer) | recap prompt "OUTPUT" schema | Binary |
| Writing rules | Plain "Standard Technical English": one idea per sentence, at most 15 words, active voice, digits, no parentheses, always the concrete noun. An open PR counts as "done" with needs_you "Review PR #N". A network block counts as needs_approval, naming the domain to allow. An API or auth error counts as failed. A closing question means needs_reply | recap prompt rules | Binary |
| Reply button safety | The suggested reply is never offered when it would act on the world (push, merge, deploy, post, pay), or for approvals; the owner types those | recap prompt "THE REPLY BUTTON" | Binary |
| Mapping to session status | The card is stored as `post_turn_summary`: `status_category` (blocked / completed / review_ready / failed), `status_detail` = headline, `needs_action`, `recent_action`, `description`, `reply` | `L0i()` in binary | Binary |
| Permission waits | Without an LLM call, a pending tool permission becomes "Waiting on permission: X / Approve or deny X" | `N0i()` | Binary |
| Coordinator view | The Overview row shows the recap. "Recap: {recap}" and "Dismiss recap" appear in the thread UI | `dm-all.txt` (`cac57de41`); event `thread_recap_link_clicked` | App |
| Outputs on the row | A row lists what the thread produced: links, artifacts (frames) and files, plus a count | `outputCount`, `outputLinkHrefs`, `outputFrameUuids`, `outputFilePaths` (`c4fe8412a`); events `thread_outputs_shown`, `thread_output_clicked` | App |

## 7. The Overview pane

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Where it is | A pane beside the conversation. It opens by default on a new project. The **Threads** button in the header reopens it and shows a dot when something waits on you | docs; killswitch `amber_tributary_pipit_thread_needs_you_dot_killswitch` | Docs + App |
| Threads view | Rows grouped by the six docs groups. The client holds sections `needs_you`, `others`, `running`, `active`, `later`, `done`, with "show more" caps: 6 per group, 21 for done | `wG` in `cca4865c3` | Docs + App |
| Sorting | "Needs you" first, then running, then the rest by last activity. Name and created-date sorts exist | `S()`, `y()`, `O={name,created}` in `cb35699d0` | App |
| Sections are configurable | Sections can be shown, hidden, moved and filtered, and there is a threads view switch | events `floofy_ocean_section_moved/_filtered/_shown_changed`, `floofy_ocean_threads_view_changed`, `sections_menu_opened` | App, partly flag-gated |
| Library | **Library** button beside Threads. It holds uploads and thread outputs, with grid or list, search, sort, pin, quick look, download, copy link, a storage meter, and a **PRs tab** | docs; events `lantern_pane_*`, `lantern_library_tab_viewed`, `lantern_prs_tab_viewed`, `lantern_pane_storage_meter_viewed` | Docs + App |
| Scheduled tasks view | In the header **⋯** menu | docs | Docs |
| Open a thread | Click a row or the card in the conversation. The thread opens in the pane. You can read it, write in its own box (which goes straight to that thread), answer its permission prompt, and **Stop** it | docs "Open a thread when you need control"; events `thread_opened`, `thread_window_opened` (pop out), `overview_full_screen_toggled` | Docs + App |
| Search | Overview search across threads and messages | events `lantern_overview_search_used`, `lantern_message_search_results` | App |
| Thread diff | A thread's diff opens from its row | event `thread_diff_opened` | App |
| Usage popover | Per-thread token use, with a link to Project settings > Usage | events `usage_popover_*`, `cost_viewed` | Docs + App |

## 8. Project memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| What it is | Notes Claude keeps about the project (requirements, decisions, pitfalls, preferences), stored as files with a **`MEMORY.md` index** | docs "Give a project standing context" | Docs |
| How it gets written | You ask the coordinator or any cloud thread to remember or forget something. Claude also saves your coordination preferences on its own | docs; tool `update_memory` | Docs + Binary |
| How it is read | Every **cloud** thread reads `MEMORY.md` at start and opens the other files when it needs them. **Local (Remote Control) threads do not load memory files** | docs | Docs |
| Snapshot, not live | In a session, memory is read at start or at the last context rebuild (after /clear or compaction) | binary: "Memory as read at this session's start or its last context refresh; not live." | Binary |
| Editing | **Project settings > Memory** lists the files under "Auto memory". You can read, edit and delete them there | docs; event `memory_file_action`; copy "Edit memory files" | Docs + App |
| Scope | Per project. It is separate from local Claude Code auto memory (both use `MEMORY.md`) and from repo `CLAUDE.md` | docs | Docs |
| Storage backend | Memory **stores** synced by a watcher, with a `CLAUDE_MEMORY_STORES` multistore config, list and read tools taking a `store` ID, and a credential screen on writes | binary strings `memory-watcher`, `tengu_team_mem_multistore_config_invalid`, "The project memory store is still connecting" | Binary |
| Private memory (shared projects) | Settings has a `private_memory` section for member-private memory | `Ip()` in `c57eefbba` | App, flag-gated |

## 9. Project instructions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| What they are | Text sent to each new thread and to the coordinator | docs | Docs |
| Size | **16,000 characters**. A second text field in the same settings panel is capped at **8,000**; it may be the goal | docs; `_m()` `t.length>16e3`, `vm()` `>8e3` (`c57eefbba`); event `instructions_over_limit` with `cap:cr(channel_backed)` | Docs + App (the 8k field is inferred) |
| Where | Project settings > Memory > Project instructions, or ask Claude to change them | docs | Docs |
| Changes reach new threads only | Edits to instructions, repos, plugins or environment don't reach running threads | docs | Docs |
| Suggested contents | What the project is for, repos and branches and PR naming, how a thread checks its work, what to do when something is missing, what needs your go-ahead | docs | Docs |

## 10. Repos, files, Library, environment

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Project repos | Every cloud thread clones them and loads their `CLAUDE.md`. GitHub.com only, with the Claude GitHub App and push access | docs | Docs |
| Per-thread repos | A thread can add a repo to itself mid-task. That repo's `CLAUDE.md` was not loaded at start, and the next thread won't have it | docs; tool `add_repo`, event `thread_spawn_repo_skipped` | Docs + Binary |
| Same-owner rule | Claude can only add repos from a GitHub owner the project already uses. You add other owners yourself | docs | Docs |
| No repo at all | Fine: threads research, write and run code in their sandbox, and deliver files to the Library | docs | Docs |
| Files | Mounted read-only at `/mnt/project-files` (and `/mnt/attach/project-files`). Uploads are copies; re-upload and choose **Replace** to update | docs; binary paths | Docs + Binary |
| Upload limits | 1,000 files and 2 GB per upload; 480 MB per file; at most 10 folders plus Drive folders per project; hidden files and `node_modules` are skipped | docs | Docs |
| Cloud environment | Network allowlist, env vars, network secrets, setup script. The default environment reaches the package registries | docs | Docs |
| Plugins | Project settings > Plugins loads them into each new cloud thread | docs | Docs |
| Skills | Account-enabled skills, plus repo skills. Threads from before Oct 1 2026, repos named `.something`, and self-hosted environments skip repo skills | docs | Docs |

## 11. Scheduled tasks

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Created from the project | Ask the coordinator and it creates a cloud scheduled task (formerly a "routine") that **runs as threads in the project** | docs; tools `create_trigger`, etc.; event `setup_routine_applied`, `routine_toggled` | Docs + Binary |
| Continue a thread | A run can continue an existing thread instead of starting a new one. It keeps that thread's permission mode | routines docs | Docs |
| Triggers | Schedule (presets or cron, UTC unless `CRON_TZ=`), API POST, GitHub events | routines docs | Docs |
| Limits | 100 scheduled runs per hour per account. "Run now" and API fires: 30 per hour per task, 100 per hour per account. GitHub webhook caps apply. With GitHub disconnected, runs are skipped for up to 72 h, then the task turns off | routines docs | Docs |
| Pause and archive | Pausing or archiving the project stops its scheduled tasks. Deleting the project turns them off | docs | Docs |
| "Send later" | The coordinator can schedule a message to itself or to you | tool `send_later` | Binary |

## 12. Notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Desktop defaults | A notification arrives when Claude posts in the conversation, when a thread errors, or when a thread needs input. None while you are looking at the project. You can opt in to every finished turn, or turn them off, per project | docs | Docs |
| Levels | Per-member `notify_level`: `all`, `coordinator`, `mentions`, `none` | `O=["all","coordinator","mentions","none"]` (`c0c543e99`); event `notify_level_changed` | App |
| Browser | The dot on the **Threads** button | docs | Docs |
| Phone | The recap `headline` is written for the phone notification. Steering from the phone is supported | recap prompt; docs; blog | Docs + Binary |
| Reminders | "A reminder from Claude won't arrive" copy; `remind_at`; `remind_later_offered` | `c4fe8412a`; dm copy | App, flag-gated |

## 13. Local threads (Remote Control)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| When to use | A task that needs your local database, an emulator, a VPN API, or local tools | docs | Docs |
| Connect a folder | Desktop app: Settings > Code > "Use this computer from your phone and claude.ai", plus a folder list. Or `claude remote-control` in the folder, optionally `--spawn worktree`. Needs v2.1.280 or later | docs | Docs |
| Ask for it | **+** > **Work locally** (in the desktop app, **Work in a local folder**), or just say so | docs; event `remote_control_work_locally_picked` | Docs + App |
| Allow card | "Allow Claude to work in a folder on your computer": pick the folder, an optional **Worktree** switch, **Allow once**. An "always allow" offer exists | docs; event `device_folder_always_allow_offer`; tool `start_folder_thread` | Docs + App + Binary |
| What it uses | Local files, tools, MCP, settings, hooks and permission rules. It gets the project instructions but **not memory files**. It runs in auto mode if available | docs | Docs |
| Header icon | A laptop icon shows whether the computer is connected (`connected` / `connecting` / `disconnected`). Click it to see the folder or disconnect | docs; `deviceRuns` from `device_route:"remote_control"` (`c4fe8412a`) | Docs + App |
| Sleep and restart | The thread pauses while the computer sleeps and stops if the app or the CLI quits. "Lost contact with your folder" is the error. "Keep this computer awake for Remote Control" is an option | docs | Docs |
| Requeue on restart | On restart, the bridge re-queues parked project-thread sessions, ends the stale ones, defers others "to the next message", and carries the rest. An idle child is "parked idle; the server re-queues it on the next message" | binary `tengu_bridge_project_thread_requeue` (requested / requeued / dropped / deferred / unattempted); "Session … parked idle" | Binary |
| Mount wait | A local thread waits for the `hearthbot` MCP to connect before its first turn, and measures the wait | `tengu_bridge_projects_mount_wait` (`waited_ms`, `settled`, `connected`) | Binary |
| Turn must end with a post | A local thread's turn has to end with a "terminal tool" (`reply`, `no_reply_needed`, `post_message`, `react`, `update_message`, `update_status`). Ask limits are 0 to 4 asks after a person or a server event | binary schema `terminal_tools`, `max_asks_after_person ≤4` | Binary |
| Trust gate | Blocked when **Require trusted devices** is on ("Work locally" greyed out) | docs; `project_thread_trusted_device_org` | Docs + App |
| Errors | "Couldn't start in {folder}", "Claude is out of date on your device", `device_off`, `thread_has_session`, `too_many_threads` (`project_too_many_sessions`), `daily_limit` | docs; `oO()`/`kf()` in `c1cf588e0`, `c57eefbba` | Docs + App |
| Capacity | A `claude remote-control` server holds up to 32 sessions by default (`--capacity`) | remote-control docs | Docs |

## 14. Trust and permission rules for threads

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Approvals stay in the thread | A permission prompt waits inside the thread. "Go ahead" typed in the coordinator does **not** reach it | docs | Docs |
| Marked messages | The harness re-emits each human message the server attributes to the owner (or a member) with a marker saying where it came from: the timeline, this thread, or another thread. Coordinator relays are tagged "[Coordinator session's relay." and are **never** taken as consent | binary `DVs()`/`LVs()`, strings "Coordinator session's message", "[Verified message from this session's user written" | Binary |
| No bare-"yes" laundering | A bare "yes" on the timeline or in another thread approves nothing here. Only a message that names the action and its target clears a soft block | binary auto-mode rules | Binary |
| Default mode | Threads run in auto mode when the model supports it. Cloud threads ignore repo permission rules | docs | Docs |

## 15. Project settings reference

Settings tabs in the bundle: **General, Environment, Plugins, Connectors, Usage, Memory, Threads, Thread rules, Advanced**. Shared-project variants exist (`access`, `auto_mode`, `tags`, `private_chat`, `private_memory`). Source: `Fp`/`Ip()` in `c57eefbba`.

| Setting | What it controls | Confidence |
|---|---|---|
| Name, icon, color, goal | Identity and the one-line goal | Docs + App |
| Coordinator model and effort; Thread model and effort | Defaults: Opus everywhere, low effort for the coordinator, high for threads | Docs |
| Auto-continue when usage limits reset | On by default, for the whole project | Docs |
| Restart Claude | Restarts the coordinator | Docs |
| Pause / Resume | Stops everything: threads are interrupted, nothing new starts, schedules don't run, and no messages are taken | Docs |
| Archive / Unarchive | Hides the project and archives its threads, which stops PR watching. Unarchiving does not unarchive the threads | Docs |
| Delete | Removes the threads, memory and files, and turns off schedules. It can't be undone. GitHub branches and PRs stay | Docs |
| Thread rules | quietAfterDays (default 3) and autoResolveDays (default 7) | App |
| Usage | Tokens by thread and by model, plus the coordinator's share | Docs + App |
| Connectors tab | It exists in the project settings, even though the docs say the coordinator has no connectors | App |

## 16. Limits (numbers)

| Limit | Value | Source |
|---|---|---|
| New threads per day (all projects) | **500** (error `thread_spawn_daily_cap`) | Docs + App |
| Concurrent threads | No fixed cap. "Run at most N" is only a preference. Local: `project_too_many_sessions` exists | Docs + App |
| Instructions | 16,000 characters | Docs + App |
| Upload | 1,000 files / 2 GB per upload; 480 MB per file | Docs |
| Folders | 10 folders plus Drive folders per project | Docs |
| Progress checklist | 32 items, 512 chars each | Binary |
| Recap card | headline ≤60, happened/needs_you ≤100, reply ≤8 words | Binary |
| Auto-resolve | 7 days without activity (quiet at 3) | Docs + App |
| Prompt cache | 1 hour on Pro, Max and Ultra. Reviving an old thread re-reads its whole history | Docs |
| Scheduled runs | 100 per hour per account; 30 per hour per task for manual or API fires | Docs |
| Remote Control | 32 sessions per server by default; Claude Code v2.1.280 or later | Docs |
| Other error codes | `cloud_budget_reached`, `thread_spawn_protected_project`, `thread_spawn_github_app_not_installed`, `thread_spawn_repo_not_enabled`, `project_files_not_saved/_copied`, `init_container_limit`, `context_exceeded` | App |

## 17. What's missing, or weak

- **Single user.** There is no sharing, team or org control in the beta. Member support is built but hidden.
- **Cloud first, GitHub only.** There is no GitLab, Bitbucket or GHES. Local threads exist but lose project memory, and they stop when the laptop sleeps.
- **No local project object.** Sessions you start yourself can't join a project; you can only "bring their work in".
- **Soft limits only.** Concurrency and "ask before starting" are memory notes, not rules the system enforces.
- **No cross-thread file safety.** Two local threads in one folder can overwrite each other. Cloud threads meet only as ordinary PR merge conflicts. Nothing claims files or branches.
- **Lossy sandboxes.** A sandbox that fails to resume loses uncommitted work.
- **Coordinator blind spots.** It sees reports, not steps. It has no connectors. Approvals can't be relayed through it.
- **One engine.** Only Anthropic models and Claude Code run threads. There is no Codex or other engine.
- **No export or move.** Threads can't move between projects, and projects can't merge. Thread transcripts can't be shared.
- **Memory is opaque-ish.** Claude writes it on its own. You curate it afterwards in settings. It is not versioned, and there is no diff or undo in the UI.
- **Cost.** It burns plan limits fast (Opus at high effort by default). Idle PR watchers wake up and spend more.

## 18. Compared with plain claude.ai Projects (chat and Cowork)

| | Chat Projects (old) | Claude Code Projects (new) |
|---|---|---|
| Unit | A folder of separate chats | **One** coordinator conversation plus threads |
| Work | You chat; Claude answers | Claude splits the work into parallel cloud or local sessions that run while you are away |
| Context | Knowledge files (switch to retrieval search near the limit, "up to 10x"), custom instructions | Repos, file Library, instructions (16k), memory files, cloud environment, plugins |
| Memory | Project memory rebuilt nightly from chats, and private to each user | `MEMORY.md` files written on request or as preferences, editable in settings |
| Status | None | Overview with six state groups, recap cards, PR tracking |
| Automation | Scheduled tasks exist separately | Scheduled tasks run as threads inside the project |
| Sharing | Team/Enterprise: view or edit, or org-wide | None in the beta (hidden member support) |
| Plans | All, including Free (5 projects) | Pro, Max and Ultra beta |
| Migration | — | Some old projects are being moved over. Nothing is deleted, and an email comes first if the project was used in the last 30 days |

The CLI also has separate `project_read` / `project_write` / `project_search` / `project_delete` / `project_list` / `project_memory_read`/`_write` tools. They are for sessions started inside an old-style claude.ai project (knowledge docs with an `if_version` check and a project size cap). They are not part of Code Projects. Source: binary strings.

---

## What Warpcore should copy, and what it can do better with Synapse

### Copy (proven ideas worth taking as-is)

1. **One conversation per project, with a coordinator.** You send work to one place, and the coordinator decides: answer, new thread, or route to an existing thread. Show the decision ("Started thread X", "Sent to thread Y") as a small card, not as prose.
2. **The state model, not just "running / done".** Copy the three layers:
   - The engine status
   - The derived board state, including PR signals
   - Five or six attention groups: **Waiting on you, Working, Ready for review, Landing, Idle, Resolved**
   
   "Landing" (PR approved or queued) is a smart split; Warpcore has nothing like it.
3. **The recap card contract.** Each finished turn yields `state`, `headline` (≤60), `happened`, `needs_you` (one verb, one object) and a one-tap `reply`. That one-tap reply is never offered for actions that touch the world. This maps directly onto Warpcore's UX rule: "say it in the fewest words, show it as a state".
4. **Approvals live where the risk is.** A permission prompt is answered inside its thread. A relayed "yes" never counts as consent. Keep that rule.
5. **Auto-resolve and quiet rules.** Resolve after N quiet days, resolve when the last human step is done (PR merged), and allow a reopen. This stops the board rotting.
6. **A progress checklist tool** (≤32 items) and **decision cards** (`ask_decision`/`close_decision`). They are a structured, visual way for agents to report. They are better than paragraphs.
7. **Setup recommendations on day one.** Propose repos, schedules and first threads from recent history, all switched on, with one "Update setup" button.
8. **Instructions plus memory plus repo `CLAUDE.md` as three separate layers**, each with a clear owner.

### Do better, using Synapse

1. **Local-first, not cloud-first.** Anthropic's local threads are second-class: no memory, they stop when the laptop sleeps, and they need a trusted-devices dance. Synapse already has a hub per machine with a session registry (`sy-hub/registry.rs`, states `active → quiet → lost`). Warpcore can make local and VM threads equal: same memory, same instructions, same card. It can also show live device health on each row.
2. **Real claims instead of "two threads can overwrite each other".** Projects has no file, branch or path locking. Its only answer is PR merge conflicts. Synapse's **leases and claims** (`sy-hub/lease.rs`, `coord_claims`, `coord_collision`) can stop collisions before they happen. Show them as a badge on each thread, such as "holds `apps/api/**`" or "collides with thread B".
3. **Batons as the memory, versioned.** Project memory is Claude-written files with no diff or undo. Synapse batons (`SESSION-STATE.md`, `sy-write/baton.rs`: compare-and-swap, diff, exact undo) plus `asks.md` are a better memory. They are human-readable and live in git, and every write is a proposal you can accept or roll back. Warpcore's task `Checkpoint` already has the baton shape.
4. **Hard limits, not polite requests.** Make concurrency, "propose before start", spend caps (Warpcore has `spend_cap_usd`) and "no PR before plan" into enforced project policy, not memory notes.
5. **Cross-engine threads.** Projects is Claude-only. Warpcore has Codex, OpenHands and nanocoder adapters, plus an engine-neutral Checkpoint. Let the coordinator pick the engine per thread. Synapse handoffs (`sy-hub/handoff.rs`) can carry a stalled thread to another engine with its baton.
6. **See the steps when you want to.** The coordinator "sees reports, not steps". Warpcore stores every engine event (`task_events`) and its diff from git. Offer a drill-down from card to step stream, while the default view stays the card.
7. **Threads that aren't trapped.** Projects can't move threads between projects or merge projects. With Synapse project homes (`sy-hub/home.rs`), a thread can be re-homed, or linked into two projects.
8. **Connectors for the coordinator.** Anthropic's coordinator has none. Warpcore's coordinator could read the tracker (Linear, or whichever tracker Synapse says leads the project, from `sy-service/sessions.rs`) to route and dedupe work.
9. **No lost work on resume.** Projects loses uncommitted changes when a sandbox can't resume. Warpcore's checkpoint-and-resume, plus a rule to auto-commit work in progress to the thread branch, would close that gap.
10. **Sharing from day one, safely.** Anthropic has already built member markers ("which member said this, from where") into its permission rules. That is the right design for multiplayer. Warpcore can adopt the same attribution model, with the Access identity per message, before it adds sharing.
