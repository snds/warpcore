# Warpcore: product design core (2026-11-21)

**What this is.** The design heart of the Warpcore teardown: the two modes, the project model, the states, memory, coordination, the phone, and 33 user journeys (11 journeys × 3 personas). It rests on the research reports in `scratchpad/rea/` (30+ products) and on Warpcore's code at `757bd8a`. Nothing in any repo was changed.

**Status.** Proposal. It assumes option F from `interface-options.md`: Warpcore is the coordinator (a desktop app, a background coordinator on each computer, a phone/iPad web app, an optional home server); Synapse is the headless brain (memory, rules, notes, tools). Open choices are in section K.

**The answer first.**
- **People think in a few concrete things, so the screen shows only those.** Project, Ask, Task, Worker, Waiting on you, Ready to check, Done. Coordinators, swarms, threads, claims, engines, batons and servers do the work behind the scenes (principle 1, table A.1).
- **The project is the hub.** Most work starts and ends on a project's page. Its context stays its own. Projects can be **linked**, and a linked project does requested work under its own rules, then sends the result back (C.3, J11).
- **Two modes, one door.** A **conversation** belongs to no project: ask anything, it gets named for you and stays independent. It may read the workspace and shows its sources. A **Project** is a long-running place with its own chat, tasks, workers and notes. When a conversation turns out to be project work, the system suggests "Continue in <project>"; on yes the project's chat gets the whole conversation and the original is archived with a link (B.3).
- **Change the chat-root rule.** Today a chat is the root of everything. Make the **Project** the root, and make a chat one kind of conversation inside it (C.2).
- **One fixed state set,** shown as 6 attention groups, with **unread kept separate**. Every engine's own states and Linear's statuses map into it (D).
- **"Where did I leave off" is answered by views and recaps, not names.** A Since card, a Waiting-on-you list ordered by attention, a recap line per worker, and names taken from the task, PR or issue (E).
- **Memory is the project's notes, versioned.** Every change is a proposal with a diff and an undo, which beats Claude Code Projects' unversioned memory (F).
- **Clashes are stopped before they happen,** with claims Warpcore enforces wherever it starts the work (G).
- **The phone is a remote:** start, watch, decide, steer, check. Two kinds of push, batch decisions for safe kinds only, and an icon badge (H).
- **First five build items** are in J.3: the project root (the chat-root rule), the state set and recap, cited memory for Asks, a read-only Workers view with import, and the Linear mirror.

---

## A. Design principles

| # | Principle | Proven by | Disproven or missed by |
|---|---|---|---|
| **1** | **Work like people think, not like the system works.** The screen shows a few concrete things people can hold on to: Project, Ask, Task, Worker, Waiting on you, Ready to check, Done. Every mechanism stays behind the scenes. P3 sees system words behind Details only. | Notion names runs after the task card, so names stay stable. Linear's typed states (`awaitingInput`) become "needs you" in its Inbox. Antigravity names swarm workers by job (`@parser`). | Claude Code Projects shows "threads", "coordinator", "Landing". Windsurf shows a dozen session states and mode badges. Copilot exposes "Agent Host" and "harness" in the list. |
| **2** | **The project is the hub, and its context stays true to it.** Most actions start and end on the project page. Nothing from one project reaches another unless they are linked. | Claude Code Projects (one coordinator per project), Cursor Projects, Perplexity Projects with Brain, ChatGPT project-only memory, Windsurf Spaces turned into parent sessions. | Codex, Zed and Claude Code CLI have no local project object, only folders. Claude Code Projects can't move threads or let projects talk. |
| **3** | **Show state, not prose.** One fixed state set, each with an icon, a colour and a shape. Unread is a separate dot. A recap line replaces reading the chat. | Claude Code's recap card (headline ≤ 60 chars, one ask), Warp's fixed five states, Codex Priority view, Copilot's separate unread rule. | Cursor and Zed: no status triage beyond row marks. Antigravity has no Inbox in the app. |
| **4** | **Waiting on you comes first, ranked so nothing collides.** Order by what blocks the most work, then by age. | Copilot's attention ranking, Windsurf "Switch to Highest Priority Session", Codex "next thread needing attention", Nimbalyst's Live Activity ranking. | Plain recency lists (Claude Desktop Recents, Zed history) bury the item that matters. |
| **5** | **Limits are rules, not requests.** Concurrency, "plan before start", spend caps and retry counts are enforced. | Warpcore's spend caps (inf-06), Claude Code's 500 threads/day cap, AgentBoard's atomic claims. | Claude Code Projects stores "at most two at a time" as a memory note it may ignore. |
| **6** | **Memory you can read, change and undo.** The project's notes are human-readable files; every write is a proposal with a diff. Answers cite their sources. | Synapse batons (compare-and-swap, exact undo), Perplexity shows memories used as sources, LobeHub "white-box" memory, Notion's editable Memories database. | Claude Code Projects memory has no diff or undo. Raycast and Linear agent memory are summaries you can't audit. |
| **7** | **Local first, and every computer equal.** A worker on the Mac, the PC or the home server gets the same notes, the same card and the same rules. The tracker is a mirror, not the source. | Synapse's per-machine hub, Nimbalyst (desktop is where agents run), Linear's own docs calling offline "a failsafe". | Claude Code Projects' local threads lose memory and stop when the laptop sleeps. Linear-only designs break offline. |
| **8** | **Small core, plug-in layers.** Every capability is a module in one of six layers. A plugin is a package above them. Secrets never reach a plugin. | Claude Code, Cursor, Codex and Devin all landed on "a plugin bundles skills, hooks, MCP, commands". Zed and Devin moved engines to ACP processes. | Obsidian plugins run with full access. Open WebUI tools run user Python in-process. |

### A.1 Words the user sees ↔ what the system does

P1 and P2 see only the left column. P3 sees the right column behind Details.

| The user sees | Meaning on screen | What the system does behind it |
|---|---|---|
| **Project** | The place for one goal. Everything about it lives here. | Project row rooted at a Synapse project home; repo list; tracker link; rules; baton |
| **Project chat** | Talk to the project. It answers, or starts tasks. | Coordinator conversation with its own tool set (G.1) |
| **Conversation** | A chat that belongs to no project. Named for you, kept, findable. | A thread of kind `conversation` with no project; AI title (your name wins); scoped `/v1/context` calls with cited sources |
| **Ask** | The quick way to start a conversation, from anywhere. | Hotkey, phone first tab or Raycast channel opening a new conversation |
| **Continue in project** | "This looks like your Warpcore work. Take it there?" | Correlation check against project homes; handoff packet to the project's coordinator; the original conversation auto-archived with a link |
| **Task** | One thing to get done. | Task record (local), mirrored to a Linear issue |
| **Worker** | The helper doing a task. P1 sees "helper". | A session or thread: an engine (Claude Code, Codex…) in a sandbox, worktree or local folder |
| **Split the work** | Do a task with several workers at once. | Fan-out run: parent plus child sessions, claims per child, a progress checklist |
| **In use by …** | Another worker is changing this part right now. | Claim or lease on paths, branches or context items; contention scoring |
| **Continue elsewhere** | Keep going on another computer or helper. | Handoff: checkpoint to baton, new session from it |
| **What the project knows** (Project notes) | The project's memory, readable and fixable. | Baton (`SESSION-STATE.md`), asks, decisions, via Synapse's proposal writer |
| **Computers** | This Mac, the PC, the home server. | Devices, coordinators, servers, capability profiles, model lanes |
| **Waiting on you** | It needs your answer or OK. | `needs_input`, approval, elicitation, failed start |
| **Working** | It's running. | `queued`, `running` |
| **Waiting** | It's waiting on something that isn't you. | Blocked by a claim, a linked project, a computer asleep, or paused |
| **Ready to check** | There's a result or a PR to look at. | Review state, open PR, finished answer |
| **Finishing** | Approved; it's being merged. | Landing: approved PR or merge queue |
| **Quiet** | Nothing happening, nothing needed. | Idle, draft, snoozed |
| **Done** | Finished and put away, still findable. | Resolved, archived |
| **Linked project** | Another project this one works with. | Project link (type, what crosses), cross-project request and delivery |
| **Plugins** (P1: "Connections") | Things you add to Warpcore. | Plugin packages with manifests, pins and grants across six layers |

**Rule for every screen:** if a step makes the user decide about a mechanism (which engine, which server, which claim, which model), the system decides, shows the choice as a small chip, and puts the control behind Details.

---

## B. Information architecture

### B.1 Top-level places

| Place | What it's for | First view (P1/P2) | Behind Details (P3) |
|---|---|---|---|
| **Home** | "What needs me, and what happened since I left" | Since card, Waiting-on-you list, recent projects, Ask box | Raw counts per computer and engine |
| **Conversations** | Questions and chats that belong to no project. Opened by Ask (hotkey on desktop, first tab on phone) | List of auto-named conversations, newest first; answer with source chips; a "Continue in project" chip when one fits | Load set, scores, budget, why a project was suggested |
| **Projects** | The hub. A list, then one page per project | Project page: chat, tasks by group, project notes card, linked projects, files | Rules, claims, family tree, link crossing log |
| **Board** | Every task and worker across all projects, by attention group | Six groups with recap lines; batch decisions | Filters by computer, engine, origin |
| **Computers** | What runs where: "This Mac", other computers, home servers | One card each: runs workers? models? asleep? | Profile, lanes, speed floors, sessions seen on disk |
| **Settings** | Connections (plugins), models, spend, appearance, about | Plain toggles | Grants, pins, gateway config |

Two things are not places: **Inbox** is the Waiting-on-you group of the Board, shown on Home and the phone. **Library** (docs, files, outputs) is a tab inside each project, plus a search across all.

### B.2 How the two modes relate

- **Conversations stand on their own.** A question that isn't about a project stays a conversation: auto-named, kept in Conversations, independent of every project. It may still read the workspace and cite its sources (F.1). Nothing forces it into a project.
- **Conversation → Project, suggested by the system.** When a conversation starts to look like a project's work, Warpcore offers "Continue in Warpcore?" once. On yes, the project's chat receives the whole conversation and picks up from there, and the conversation is archived with a link to where it went (B.3).
- **Project → quick question.** The project chat answers quick questions in place, using only that project's notes (and linked projects' allowed notes).
- **Conversation → Task.** Cmd+Enter in the Ask box makes a task. With no project, it lands in Inbox with a suggested project.
- **Project ↔ Project.** A linked project gets requests and sends back deliveries (C.3).

```mermaid
flowchart TB
  subgraph Doors["Ways in"]
    HK["Ask hotkey / Raycast"]
    SH["Phone share sheet / Shortcut"]
    LN["Linear: delegate or 'Open in coding tool'"]
    APP["Warpcore app (desktop, phone, iPad)"]
  end
  HOME["Home<br/>Since card · Waiting on you · Ask box"]
  ASK["Conversations<br/>auto-named, no project, cited sources"]
  INBOX["Inbox<br/>captures waiting for a project"]
  subgraph PJ["Project page (the hub)"]
    PC["Project chat"]
    TK["Tasks by group"]
    PN["What the project knows"]
    LIB["Files and outputs"]
    LK["Linked projects"]
  end
  PJ2["Linked project page<br/>(its own chat, rules, notes)"]
  BOARD["Board<br/>all tasks by attention group"]
  COMP["Computers"]
  SET["Settings · Connections"]
  HK --> ASK
  SH --> INBOX
  LN --> TK
  APP --> HOME
  HOME --> ASK
  HOME --> PJ
  HOME --> BOARD
  ASK -- "Continue in project (suggested)" --> PC
  PC -. "original archived, links here" .-> ASK
  ASK -- "Make a task" --> INBOX
  INBOX -- "Put in project" --> TK
  PC -- "starts" --> TK
  PC -- "answers quick questions" --> PC
  TK -- "proposes updates" --> PN
  LK -- "request" --> PJ2
  PJ2 -- "delivery" --> LK
  BOARD --> TK
  COMP -. "where workers run (chip)" .-> TK
```

### B.3 Conversations, and moving one into a project

Sean's rule (2026-11-21): a person can ask anything without starting a project. If the conversation turns out to be about a project, the system notices, suggests taking it there, hands the whole conversation to that project's chat, and archives the original. Conversations that stay unrelated stay conversations: auto-named and independent of projects.

**What a conversation is.** A chat with no project. It gets a name from what it's about after the first real turn, and your own name always wins (E.1). It lives in **Conversations**, is searchable, and never shows up on a project page. It may read the workspace with cited sources (F.1), but it writes nothing to any project.

**When the system suggests a project.** A correlation check runs after each turn, in the background. These signals add up:

| Signal | Example |
|---|---|
| Cited sources cluster in one project's notes | 3 of 4 sources come from Warpcore's baton and decisions |
| The conversation names project things | a repo, a file path, `@warpcore`, `WC-123`, `SEA-62`, a branch |
| What's said is close to a project's goal, tasks or recent work | "the phone approval flow" matches an open Warpcore task |
| The person shifts from asking to doing | "let's build", "fix", "plan this", "can you change…" |
| It keeps going | several turns on the same topic |

- **Suggest, never move on its own.** One quiet chip under the answer: "Looks like Warpcore. Continue there?" with **Continue in Warpcore** and **Keep here**.
- **Once per project.** "Keep here" means that project isn't suggested again for this conversation unless a much stronger signal shows up (a task ID or the same repo).
- **Two close matches:** show the top two. **None strong enough, but it reads like work:** offer "Start a project from this".
- **Linked projects:** suggest the project the work belongs to. Its links still apply after the move.
- **Never across a privacy line.** A work conversation is never suggested into a personal project, and the reverse is also true. The check runs on this computer and in Synapse, and nothing leaves for a model except what that conversation already sent.

**What "Continue in Warpcore" does.** The person sees one step. Behind it:

1. Warpcore builds a **handoff packet**: the full transcript, attachments, cited sources, the answers so far, the open question, and a short summary on top.
2. The packet goes to the **project's chat** (the coordinator) as a "Brought in from a conversation" message. The coordinator reads it as context, not as an order. It replies in the project with what it understood and the next step, and it may propose notes or tasks (as proposals, F.2).
3. The person lands on the project page, at that message, and keeps typing there.
4. The original conversation is **archived automatically**. It is read-only and still findable, with a banner: "Continued in Warpcore → link". **Undo** for 10 seconds puts it back and withdraws the handoff. "Restore" later reopens it as a conversation without touching what the project did.
5. Unread state and notifications follow the work into the project.

**What stays out.** The project's coordinator doesn't get the person's other conversations, only this one. A conversation that is never moved never touches project memory.

**Who does this already.** Cursor has the closest piece: `SuggestProjectForChat`, behind a flag, suggests a project for a chat and can move a chat in with its full history. ChatGPT and Claude let you move a chat into a project by hand. No product reviewed both moves the context into a project's coordinator and archives the original with a link back. That part is new.

---

## C. The object model

### C.1 Objects

Owner key: **W** = Warpcore (API + Postgres on the server, coordinator on each computer); **S** = Synapse brain; **Srv** = server tier (gateway, sandboxes); **L** = Linear mirror (copy only).

| Object (user word) | Key fields | Relations | Owner | Borrowed from |
|---|---|---|---|---|
| **Project** (Project) | id, name, icon, colour, goal, `home_id` (Synapse project home), repos[], tracker {kind, team, project}, rules {max_workers, plan_first, spend_cap_usd, retry_limit, auto_tidy_days}, memory_scope (default / project-only), state (active, paused, archived) | has Coordinator 1, Threads *, Tasks *, Links *, Artifacts * | W (home and baton: S) | Claude Code Projects (goal, rules, setup), Cursor Projects, ChatGPT memory scope, Synapse `home.rs` |
| **ProjectLink** (Linked project) | from_project, to_project, type (uses / feeds / shares-repo / related), crosses {decisions, public notes, deliveries, none}, needs_ok (bool), created_by | Project ↔ Project | W | Linear blocked-by relations; Windsurf ticket dispatch; new |
| **Coordinator** (Project chat) | id, project_id, model alias, effort, tool set (G.1), last_route | is a Thread of kind `coordinator` | W | Claude Code `overview_session`, Cursor coordinator, Antigravity coordinator |
| **Thread** (Worker / Conversation / chat) | id, kind (conversation, coordinator, worker, side), project_id (null for conversations), moved_to {project_id, coordinator_msg_id, at}, archived_reason (moved / tidy / user), suggestion {project_id, score, dismissed_projects[]}, task_id?, parent_id, reports_to_id, engine, where {computer, sandbox, worktree, folder}, native_id (engine's session id), title, title_source, custom_title, state, unread, last_seen_seq, recap {headline, happened, needs_you, reply}, presence (active / quiet / lost) | → Project, Task, parent Thread; has Steps *, Approvals *, Claims * | W (registry); engine holds the transcript | Nimbalyst (parent vs manager, `has_been_named`), Claude Code CLI (custom vs AI title), Synapse registry |
| **Task** (Task) | id, short_id (`WC-123`), project_id, title, goal, plan, state, priority, origin (chat, capture, linear, link-request, schedule), linear_issue_id?, requested_by_project?, next_step, last_step, pr_url, result | → Project; has Threads *, sub-Tasks *; mirrors to Linear issue | W (mirror: L) | pm-surfaces local Task, Cursor tracked tasks, Nimbalyst tracker, Linear issue, Notion task card as the anchor of each run ("Ready for Agent" starts work) |
| **Step** (shown as the checklist and the trace) | thread_id, seq, kind (thought, action, ask, answer, error, checklist), body, ephemeral, ts | → Thread | W (`task_events`) | Linear AgentActivity, Claude Code `update_status`, Warp task chip |
| **Approval / Ask-for-input** (Waiting on you) | id, thread_id, kind (question, permission, plan, network, push, merge, spend), options, risk, batchable, scope options (once / project rule), expires_at, answered_by, answered_from_device | → Thread | W | Warpcore `task_allowances`, Linear `elicitation` + `select`, Windsurf inbox kinds, Claude Code marked messages |
| **Artifact** (Files and outputs) | id, project_id, thread_id?, kind (doc, page, diff, PR, file, image), title, url, comments[] | → Project, Thread | W | Antigravity artifacts with comments, Claude Code Library, Warpcore docs |
| **Memory item** (What the project knows) | id, project_id or global, source path, line, kind (decision, fact, preference, next-step), version | belongs to Baton or global memory | S | Synapse batons and asks, Perplexity Brain, Kiro steering |
| **Baton** (Project notes) | project_home, version (hash), next_step, open asks, decisions, proposal queue | → Project; written only by S's proposal writer | S | Synapse `SESSION-STATE.md`, Conductor `.context`, Cline Memory Bank |
| **Claim** (In use by …) | id, holder_thread_id, project_id, target {paths, branch, context item}, mode (exclusive / shared), lease_until, enforced (bool) | → Thread; checked across projects that share a repo | W | Synapse `lease.rs`, AgentBoard |
| **Device** (Computer) | id, name, kind (desktop, phone, server), scope (full / phone), trusted_until, coordinator_online, presence | runs Threads; pairs to Server | W | Synapse roster, Claude Trusted Devices |
| **Server** (Computer: home server) | id, address, pairing, profile {runs_workers, slots, kvm, lanes[{alias, speed, floor_ok}]}, room | hosts sandboxes and gateway | Srv | interface-options §6, Perplexity RemoteBox, Cursor private workers |
| **Engine** (hidden; P3: helper type) | id (claude-code, codex, openhands, nanocoder, acp:*), adapter, supports {resume, plan, subagents, hooks}, surface profile | used by Threads | W adapter; S surface profile | Warpcore `engines/*`, Zed ACP registry, Devin Desktop connectors |
| **Plugin** (Connection) | id, version, pin, layers[], permissions granted, devices enabled, state | contributes to six layers | W host; S takes capabilities as proposals | extensibility §3.4, Claude Code / Codex marketplaces |

### C.2 the chat-root rule: from "chat is the root" to "project is the root"

**Today.** A `sessions` row (a chat) is the root. Docs and tasks cascade-delete with it. Projects are free-text `project_tag`. Tasks have no `engine` column.

**Problem.** A project's work can't outlive the chat that started it. Two chats can't share a task. Local sessions (Claude Code, Codex, Cursor) have nowhere to live. Deleting a chat can delete work.

**Proposal.**
1. Add `projects` (id, home_id from Synapse, name, rules, memory_scope…). Back-fill one project per distinct `project_tag`, matched to Synapse project homes where the names agree.
2. Rename the idea, not the table: `sessions` becomes the **Thread** table with `kind` (`ask`, `coordinator`, `worker`, `side`) and nullable `project_id`. Asks keep `project_id = null`.
3. `tasks.project_id` becomes required; `tasks.session_id` becomes an optional "started from" link. Deleting a chat never deletes a task.
4. `docs.session_id` becomes optional; add `docs.project_id`. A doc belongs to a project, optionally pinned to a thread.
5. Add `tasks.engine`, `threads.engine`, `threads.native_id`, `threads.where` so local and sandbox workers share one table.
6. Add `project_links` and `claims` (the claim table mirrors the coordinator's leases for the server view).
7. Keep `task_allowances.project_tag` working through a view until it moves to `project_id`.

The checklist items marked "the chat-root rule" ([w2-07](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-07), [w2-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-08), [w2-09](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-09), [w4-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-08)) get amended: "belongs to a project; may be opened from a chat".

### C.3 Linked projects

Projects can overlap. Each stays an isolated build with its own repo, rules and notes, but they can ask each other for work.

| Link type | Example | What crosses by default | What never crosses |
|---|---|---|---|
| **uses** | Warpcore uses Unicron; Warpcore uses Synapse | Requests (brief, reason, done-when) one way; deliveries (what changed, version, how to use) back; the other project's public notes (README-level) for Asks | The other project's baton, decisions in progress, transcripts, rules, secrets |
| **feeds** | Monitor findings feed a Warpcore backlog | Deliveries only | Everything else |
| **shares repo** | Two projects in one monorepo | Claims on the shared repo (so work can't clash) | Notes, transcripts |
| **related** | Legion art and Legion code | Asks may cite the other's public notes | Requests unless upgraded to "uses" |

**How a request works.**
1. A worker or the project chat in project A sees it needs something from linked project B.
2. The system drafts a **request card** in A: what, why, done-when. The user sends it (or the link's rule sends it).
3. B gets a **task** with `origin = link-request` and `requested_by_project = A`. It shows at the top of B's Waiting-on-you list if B's link rule says "needs my OK".
4. B's own project chat plans it and starts **B's workers**, with **B's notes, rules and repo**. A's context is not loaded; only the brief is.
5. When done, B sends a **delivery card** to A: what changed, where (version, PR), how to use it.
6. A's waiting task resumes. A's notes get a proposed one-line update ("Uses Unicron 1.2: BatchBar"). Linear, when mirrored, shows a blocked-by relation between the two issues.

```mermaid
erDiagram
  PROJECT ||--|| COORDINATOR : "has one project chat"
  PROJECT ||--o{ THREAD : "holds workers and chats"
  PROJECT ||--o{ TASK : "holds"
  PROJECT ||--o{ ARTIFACT : "holds"
  PROJECT ||--|| BATON : "notes (Synapse)"
  PROJECT ||--o{ PROJECT_LINK : "from"
  PROJECT_LINK }o--|| PROJECT : "to"
  TASK ||--o{ THREAD : "worked by"
  TASK ||--o{ TASK : "sub-tasks"
  TASK }o--o| TASK : "requested by (cross-project)"
  TASK ||--o| LINEAR_ISSUE : "mirrors to"
  THREAD ||--o{ STEP : "reports"
  THREAD ||--o{ APPROVAL : "asks"
  THREAD ||--o{ CLAIM : "holds"
  THREAD }o--o| THREAD : "parent / reports to"
  THREAD }o--|| ENGINE : "runs on"
  THREAD }o--|| DEVICE : "runs where"
  DEVICE }o--o| SERVER : "is or pairs to"
  BATON ||--o{ MEMORY_ITEM : "contains"
  PLUGIN }o--o{ PROJECT : "enabled for"
  THREAD ||--o| LINEAR_SESSION : "mirrors to"
```

---

## D. Session state model

### D.1 One fixed set

Each state has an icon, a colour and a shape, so colour is never the only signal. Colours are Unicron tokens (names below are semantic roles, not values).

| State (user word) | Icon and colour (in words) | Attention group | Meaning |
|---|---|---|---|
| **Draft** | Hollow circle, neutral | Quiet | Planned, not started |
| **Queued** | Clock, neutral | Working | Waiting for a free slot |
| **Working** | Spinning ring, info colour | Working | Running |
| **Waiting on you** | Filled circle with "!", attention colour | Waiting on you | A question, an approval, a plan, or a start that failed for a fixable reason |
| **Failed** | Triangle with "×", danger colour | Waiting on you | Stopped by an error; needs a look |
| **Waiting** | Hourglass, muted | Waiting | Blocked by something that isn't you: a claim, a linked project, a computer asleep, a pause |
| **Ready to check** | Eye, accent colour | Ready | A result or PR to look at |
| **Finishing** | Arrow into a box, success outline | Ready | PR approved or in the merge queue |
| **Quiet** | Small filled dot, neutral | Quiet | Finished a turn, needs nothing |
| **Done** | Check, success colour | Done (hidden by default) | Resolved; findable |

**Kept separate:** **Unread** (a dot beside the row, cleared on open, can be set by hand); **Snoozed** (moon overlay, back at a time); **Computer asleep** (a dimmed computer icon overlay with "as of" time). These never replace the state.

**Tidy rules (enforced, tunable per project):** quiet after 3 days fades; after 7 quiet days with nothing open, unread or unsaved, the system **suggests** Done in the Since card. Merged PR → Done after the last human step. Never auto-Done: Working, Waiting on you, unread, or unsaved changes. (Claude Code Projects: `quietAfterDays 3`, `autoResolveDays 7`.)

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Queued: start
  Queued --> Working: slot free
  Working --> WaitingOnYou: question / approval / plan
  WaitingOnYou --> Working: you answer
  Working --> Waiting: claim held / linked project / computer asleep / paused
  Waiting --> Working: cleared
  Working --> Failed: error
  Failed --> Working: retry (limit enforced)
  Failed --> WaitingOnYou: retries used up
  Working --> ReadyToCheck: result or PR
  Working --> Quiet: turn done, nothing needed
  ReadyToCheck --> Working: comment / CI failed (auto-fix)
  ReadyToCheck --> Finishing: approved / merge queue
  Finishing --> Done: merged
  ReadyToCheck --> Done: you mark done
  Quiet --> Working: follow-up
  Quiet --> Done: you mark done / tidy accepted
  Done --> Quiet: reopen
  Done --> [*]
```

### D.2 How native states map in

| Warpcore state | Warpcore today (`task_state`) | Synapse registry | Claude Code (Projects thread / CLI) | Codex | Cursor | Devin | Copilot | Linear session | Linear SEA status |
|---|---|---|---|---|---|---|---|---|---|
| Draft | planned | — | todo | — | — | draft | Untitled | pending | Agent Todo |
| Queued | queued | — | — | — | — | queued | — | pending | Agent Todo |
| Working | running | active | working / running / in_progress | running; goal "pursuing" | Running | working | InProgress | active | Agent Working |
| Waiting on you | needs_you | — | needs_input / needs_reply / needs_approval | waiting (approval / response) | Needs attention | waiting_for_user, blocked (on user) | NeedsInput | awaitingInput | Agent Needs Input |
| Failed | failed | — | failed | error | — | — | Error | error | Agent Needs Input (plus error activity) |
| Waiting | paused (gaming, monitor hold) | quiet | paused | goal "paused" / "budget-limited" | — | paused, sleeping, suspended | On hold | active (thought: "waiting on …") | Agent Working + blocked-by relation |
| Ready to check | done with diff awaiting approve | — | review | — | Completed (unread) | — | Completed + PR | complete | Agent Review |
| Finishing | (new) approved, applying | — | landing | — | — | — | — | complete | Agent Review |
| Quiet | done (no diff) | quiet | idle | closed; goal "achieved" | Completed | finished | Completed | complete | Agent Review (needs a human look) |
| Done | done after apply; stopped | — | resolved / archived | archived | archived | stopped, archived | Done / Archived | complete | Agent Done |
| (overlay) Computer asleep | — | lost | "Lost contact with your folder" | — | — | — | — | stale | (unchanged) |

Derivation order (copied from Claude Code's board logic, adapted): resolved → waiting on you (open approval, failed start, failing PR after retries) → failed → working → waiting (claim, link, pause, asleep) → finishing (approved PR) → ready to check (open PR or result) → quiet. Unread and snooze are applied after, as overlays.

---

## E. Naming and "where you left off"

### E.1 Naming rules

1. **The user's name always wins.** Once a person renames, the system never renames again (`has_been_named`, Nimbalyst; `custom-title`, Claude Code).
2. **Otherwise, name from the work, in this order:** Linear issue (`SEA-62 Phone approvals`) → PR title → task title → branch → folder. (Conductor, Kanban Code, Notion.)
3. **AI title only as a fallback,** written after the first real turn, not from the first prompt alone, and with injected context left out (Windsurf v3.3.18).
4. **Retitle when the goal drifts** — only for system names. The project chat proposes "Rename to 'Server profile route'?" as a one-tap chip when the work has clearly changed (task linked, PR opened, or the recap headline differs from the title for three turns). No product reviewed does this well; Cursor, Windsurf and Zed never retitle.
5. **Stable IDs you can mention:** `WC-123` for tasks, `@warpcore` for projects, `#W-7f3a` for workers. Typed in any prompt, Ask or Linear comment, they resolve to links (Amp `@T-…`, Nimbalyst `#NIM-123` chips).
6. **Conversations are always named for you** (rule 3), since they have no task, PR or issue to name them from. A conversation that moves into a project keeps its name as the title of the "Brought in" message.
7. **Workers in a split are named by job** ("API", "Phone screens", "Tests"), not by number (Antigravity `@parser`).

### E.2 Recap line (per worker, after each turn)

Copied from Claude Code Projects' recap contract, written in plain words:

| Field | Limit | Example |
|---|---|---|
| state | one of the set | Waiting on you |
| headline | ≤ 60 chars; also the push text | Server profile route is built |
| happened | ≤ 100 chars | Added GET /api/server/profile and a test |
| needs_you | ≤ 100 chars, one verb + one object | Check PR #41 |
| reply | ≤ 8 words, one tap | "Looks good, merge" — **never offered** for push, merge, deploy, pay, post or approvals |

A permission wait needs no model call: "Waiting on you: allow registry.npmjs.org".

### E.3 Project overview (the project page)

- **Header:** name, goal, link chips ("uses Unicron"), rule chips (P3 Details), a computer-health strip.
- **Left:** project chat.
- **Right:** tasks in the six groups, each row = state icon, title, recap headline, worker chip, computer icon, unread dot. Six per group, then "show more".
- **Card: What the project knows.** Next step, open questions, last 3 decisions, "2 proposed updates" with Accept / See diff.
- **Tabs:** Files and outputs · PRs · Linked projects.

### E.4 Resume flow ("Pick up")

1. Open a row → the worker opens at its last step, not the top of the chat.
2. A strip shows "Since you left: 3 steps · project notes changed (see diff)".
3. If its computer is asleep: "Keep going on the home server from the saved point?" (checkpoint + baton handoff).
4. If the conversation is long or cold: "Start fresh from a summary?" (Zed "New From Summary"; D13 compactor).
5. Reply box is focused; the recap's one-tap reply is offered when safe.

### E.5 Import existing sessions, with suggested projects

- **What is read, in place, read-only:** Claude Code JSONL (`~/.claude/projects/*/*.jsonl`: custom-title, ai-title, pr-link, worktree-state), Codex sessions and rules, Cursor agent-host sessions (via logwatch first; ACP `list_sessions` where offered). Synapse's `logwatch.rs` already reads all three.
- **Grouping signals, strongest first:** Synapse project home for the folder → repo remote → branch prefix → Linear/PR IDs in titles → time clusters.
- **Suggested projects** appear as cards with counts and the reason ("62 sessions in `snds/warpcore`"). Accept, rename, or dismiss (Cursor `SeedStagedProjects`).
- **Never:** import work-partition sessions into personal projects; move or edit source files; put away anything open, unread or with unsaved changes. Re-import is idempotent.

---

## F. Memory in both modes

### F.1 What a conversation may read

- **Default:** the whole personal workspace, through Synapse's router, within its budget (12 files / 240 KB today). Work files and `remote: false` items never leave.
- **Shown as sources** under every answer, with project icon, file and line (Perplexity). No source chip = no workspace content was used.
- **Scope switch per Ask:** Workspace (default) · One project (`@project`) · None (plain model). P1 is asked once before the first read.
- **Inside a project chat:** that project's notes plus linked projects' allowed notes only.

### F.2 Project memory = versioned notes

- The project's memory **is** its baton and asks, held by Synapse, in git.
- Workers and the project chat **propose** changes. Each proposal shows a diff. Accept, edit or reject. Undo is exact (compare-and-swap).
- **Better than Claude Code Projects:** its memory files are written by Claude with no diff, no undo, and local threads don't read them at all. Here every computer reads the same notes.
- **Snapshot rule:** a worker reads the notes at start and at each "Pick up"; a strip says when the notes changed underneath it.

### F.3 Memory scope choice per project

| Choice | Means | Borrowed from |
|---|---|---|
| **Default** | The project's Asks may also use global workspace memory; the project's notes are visible to Asks elsewhere | ChatGPT "Default" project memory |
| **Project-only** | Nothing outside comes in; nothing goes out except through links | ChatGPT "Project-only" (set at creation, can't change later; Warpcore allows change with a warning) |

---

## G. Multi-agent coordination (behind the scenes)

### G.1 Project chat tools

`answer` · `start_task` · `route_to_worker` · `split_work` · `ask_decision` / `close_decision` · `update_checklist` (≤ 32 items) · `read_notes` · `propose_notes` · `claim` / `release` · `continue_elsewhere` (handoff) · `list_workers` / `read_worker` · `set_title` (system titles only) · `mark_done` · `link_issue` · `request_from_linked_project` / `deliver_to_linked_project` · `schedule` · `search_memory`. Unlike Claude Code's coordinator, it **can** read the tracker and the linked projects, and it **can't** approve on your behalf: a relayed "yes" never counts as consent.

### G.2 Claims before collision

- Every worker Warpcore starts gets claims for the paths or branch its plan names, before it starts.
- **Enforced** where Warpcore owns the choke point: its sandboxes, Claude Code's PreToolUse hook, git pre-commit. **Advised** (a "may clash" card) for sessions it can only watch.
- Claims cross projects that share a repo.
- A lost worker's claims lapse when its lease ends; the card says so.

### G.3 Handoffs ("Continue elsewhere")

Checkpoint → baton proposal (Synapse writes it) → new worker on another computer or engine starts from it. Used for: computer asleep, context too long, a different engine is better, or a linked project takes over.

### G.4 Cross-engine work

The engine is picked per task by the system (default Claude Code; Codex when [w4-03](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-03) is wired; any ACP engine later). The chip shows only a small logo; P3 can change it.

### G.5 Split runs (swarm-style)

A parent task, named children by job, one claim set each, one shared checklist in the project chat, an optional checker worker. Children report to the parent; the parent's state is its own, not a roll-up (Warp, Nimbalyst).

### G.6 Limits that are enforced

| Limit | Default | Where enforced |
|---|---|---|
| Workers at once, per project | 3 | Coordinator queue |
| Workers at once, per computer | from the profile (slots, RAM) | Server and desktop coordinator |
| Plan before start | on | Coordinator |
| Spend per task / per day | $2 / $10 (dec-02) | Gateway |
| Auto-fix retries on CI | 3 | Coordinator |
| New tasks per day | 200 | API |
| Cross-project requests waiting | 5 per link | Coordinator |

---

## H. Phone and iPad

- **Role:** a remote, never a runtime. Five verbs: **start** (Ask, capture, start a task), **watch** (Board, recap lines, checklist), **decide** (decision cards), **steer** (reply, stop, snooze), **check** (PR summary, diff, comments, merge with typed confirm).
- **Two kinds of push** (Claude): **Waiting on you** (always, unless you are at the desk) and **Worth telling you** (finished, failed, delivery from a linked project; per-project switch). Presence suppresses push while you are active on a desktop.
- **Batch decisions:** only for the same kind, in the same project, and low risk (plan approvals, "looks good" on quiet results). Never in bulk: network allows, pushes, merges, spend raises.
- **Badge:** the home-screen icon shows the Waiting-on-you count (Badging API).
- **Security:** Face ID / passkey step-up after 18 hours (Claude Trusted Devices); phone devices get the `phone` scope (no file content, per Synapse `phone.rs`).
- **iPad:** split view: Board on the left, worker on the right.
- **Not possible as a web app:** Live Activities, widgets, App Intents. They need a native wrapper later (K).

---

## I. User journeys

### I.0 Feature catalog (provisional ids)

`feature-map.json` did not exist when this was written, so these ids are provisional and should be mapped to it later.

| id | Plain name | Phase |
|---|---|---|
| `project-hub` | Project page as the hub | Now |
| `project-chat` | Project chat that answers or starts tasks | Next |
| `setup-card` | Setup suggestions on a new project | Next |
| `project-memory` | What the project knows (versioned notes) | Now |
| `project-links` | Linked projects | Next |
| `cross-project-request` | Request work from a linked project | Next |
| `delivery-card` | Delivery back from a linked project | Next |
| `ask-box` | Ask box | Now |
| `ask-hotkey` | Ask hotkey on desktop | Next |
| `cited-sources` | Source chips on answers | Now |
| `memory-scope` | Memory scope choice | Now |
| `move-ask-to-project` | Move an Ask into a project | Now |
| `mention-ids` | Stable IDs you can mention | Next |
| `task-model` | Local task model | Now |
| `state-set` | One fixed state set | Now |
| `unread-flag` | Unread kept separate | Now (exists for chats) |
| `recap-card` | Recap line per worker | Now |
| `board` | Board by attention group | Now |
| `since-card` | Since-you-left card | Next |
| `pick-up` | Pick up where it stopped | Next |
| `keyboard-triage` | Keyboard triage | Next |
| `naming-rules` | Naming rules | Now |
| `tidy` | Tidy suggestions and rules | Next |
| `import-sessions` | Import sessions from disk | Now (read-only) |
| `suggest-project` | Suggested projects for sessions and captures | Next |
| `computers-view` | Computers view (incl. This Mac) | Next |
| `continue-elsewhere` | Continue on another computer or helper | Next |
| `routing-card` | "Started task / sent to worker" cards | Next |
| `progress-checklist` | Shared checklist | Next |
| `split-work` | Split the work (swarm) | Later |
| `claims` | Claims enforced where Warpcore launches | Next |
| `clash-card` | Clash card | Next |
| `enforced-limits` | Enforced project rules | Next |
| `engine-choice` | Engine choice (behind Details) | Next |
| `compare-runs` | Try two ways (best-of-2) | Later |
| `family-tree` | Family tree of workers | Later |
| `decision-card` | Decision card | Now (exists for tasks) |
| `decision-rules` | Per-project decision rules | Now (exists: "Always for project") |
| `batch-decide` | Batch decisions | Next |
| `phone-app` | Phone/iPad app triage | Next |
| `push-two-kinds` | Two kinds of push | Next |
| `badge` | Icon badge | Next |
| `trusted-devices` | Trusted devices step-up | Next |
| `review-diff` | Review with comments | Now (diff exists) |
| `pr-watch` | Watch PR, auto-fix, Finishing state | Next |
| `linear-intake` | Start from Linear | Now |
| `linear-mirror` | Linear mirror | Now |
| `computers` | Add a computer | Next |
| `computer-profile` | Computer profile | Next |
| `model-routing` | What-goes-where routing with speed floors | Next |
| `spend-caps` | Spend caps | Now (exists) |
| `plugins` | Plugin host | Later |
| `plugin-permissions` | Plugin permission review | Later |
| `safe-start` | Start without plugins | Later |
| `deep-links` | Deep links (warpcore://, Obsidian) | Next |
| `capture` | Capture from share sheet, Shortcut, CLI | Next |
| `raycast-channel` | Raycast front end | Later |
| `details-sheet` | Details sheet for P3 | Now |
| `glossary-hover` | Glossary meanings on hover | Now |

### I.1 Journey summary

| Journey | P1 pain → target | P2 pain → target | P3 pain → target |
|---|---|---|---|
| J1 Quick question with memory | 3 → 1 | 4 → 1 | 3 → 1 |
| J2 Start a project | 3 → 1 | 4 → 2 | 3 → 2 |
| J3 Monday morning | 3 → 1 | **5 → 1** | 4 → 1 |
| J4 Phone triage | 3 → 1 | 4 → 2 | 3 → 2 |
| J5 Several workers, no clash | 2 → 1 | 4 → 2 | 4 → 2 |
| J6 Issue → PR → Linear | 3 → 2 | 4 → 1 | 3 → 2 |
| J7 Add a computer | **5 → 2** | 3 → 1 | 3 → 2 |
| J8 Plugin | 4 → 2 | 3 → 1 | 3 → 2 |
| J9 Capture | 3 → 1 | 4 → 1 | 2 → 1 |
| J10 Clean up sprawl | 2 → 1 | **5 → 1** | 4 → 2 |
| J11 Linked projects | 3 → 1 | 4 → 1 | 3 → 2 |

The same data is in `journeys.json` beside this file.

### J1. Quick question that pulls workspace memory

#### J1-P2 · P2 Practitioner (Sean): Ask about a past decision without leaving what I'm doing

- **Trigger:** Mid-task in another app, Sean wonders what was decided about the Linear team key.
- **Goal:** A correct answer, with where it came from, in under 15 seconds, without opening a project.
- **Pain today → target:** 4 → 1 (5 = worst)
- **Success metric:** Median hotkey-to-answer under 10 s; at least one cited source on 90% of workspace questions

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Any app | Presses the Ask hotkey | A small Ask box floats over the current app | Chip under the box: 'Uses your workspace' (on by default) |
| 2 | Ask box | Types the question, presses Enter | The answer streams in; Warpcore asked the brain for the few notes that matter | Source chips under the answer: project icon + note name |
| 3 | Ask box | Hovers a source chip | A preview opens at the quoted line | Chip reads 'Warpcore notes · line 41' |
| 4 | Ask box | Presses Enter again | The answer is pasted into the app he came from; the Ask is kept in Asks | Toast: 'Saved to Asks' |
| 5 | Ask box | Realises this is Warpcore work; picks 'Move to Warpcore' | The Ask moves into the Warpcore project chat with its answer and sources | Project badge on the Ask; it now lives in the project |

- **Behind Details:** Which router picked the notes and why; Files refused because they are work files; Model, alias, tokens and cost; The context budget.
- **Edge cases:**
  - Brain is locked or the Mac is off: the answer comes without memory and says so in one line
  - Work files are never sent, even if they match; the answer says 'some sources are private to Work'
  - Two notes disagree: both chips show, the newer one first, marked 'newer'
  - On the phone there is no hotkey: Ask is the first tab
- **Compared with others:**
  - Raycast Quick AI: hotkey, Tab, Enter pastes back, Cmd+J continues in chat. Warpcore copies the flow and adds workspace sources.
  - Perplexity shows the memories it used as sources. Warpcore does the same for workspace notes, because a cited line is checkable.
  - Gemini applies global memory to quick chats with no project picked. Warpcore does that too, but limited to what the brain allows.
  - Claude Code Projects answers quick questions inside the coordinator. Warpcore lets the project chat do that, and lets a stray Ask move in later.
- **Features:** `ask-hotkey`, `ask-box`, `cited-sources`, `memory-scope`, `move-ask-to-project`

#### J1-P1 · P1 Newcomer: Ask a question that uses my own notes

- **Trigger:** A new user wants to know what they wrote down about a trip.
- **Goal:** An answer from their own notes, with no setup words.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** First answer with a cited note within the first session for 70% of new users

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Home | Types in the Ask box | A one-time card: 'Let Ask read your notes when it helps? Only what's needed, and it shows you which.' Allow / Not now | Card waits for a choice |
| 2 | Home | Taps Allow | The answer arrives with 'From your notes' chips | Chips with note names |
| 3 | Ask | Taps a chip | The note opens beside the answer, at the line | Line highlighted |
| 4 | Ask | Taps 'Keep in a project' | Offers 'Trip' (suggested) or 'New project' | Ask now inside the Trip project |

- **Behind Details:** Everything about how notes are picked; Models and costs.
- **Edge cases:**
  - No notes connected: answer as normal, plus a quiet 'Connect your notes' card, shown once
  - Not now: never asked again for this Ask; asked again only from Settings
- **Compared with others:**
  - Gemini and Raycast apply memory to quick questions by default. Warpcore asks once first, because P1 needs to know what is read.
  - ChatGPT warns when a project's memory scope is picked. Warpcore uses the same plain warning.
- **Features:** `ask-box`, `cited-sources`, `memory-scope`, `move-ask-to-project`, `glossary-hover`

#### J1-P3 · P3 Expert: Ask with a scoped set of sources and see why they were picked

- **Trigger:** An expert wants an answer from two projects' decisions only.
- **Goal:** A scoped answer, with the selection reasons one step away.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** Scoped Asks answered with zero out-of-scope sources

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Ask box | Types '@warpcore @synapse what did we decide on D13?' | Answer uses only those two projects' notes | Scope chips: Warpcore, Synapse |
| 2 | Ask box | Opens Details | Sheet shows the load set, scores, sizes and which files were skipped | Details sheet |
| 3 | Details sheet | Pins one note, excludes another, asks again | New answer with the changed set | Pinned / excluded marks on chips |
| 4 | Raycast | Uses 'Ask Warpcore' from Raycast instead | Same answer through Warpcore's Raycast channel | Raycast shows the same chips |

- **Behind Details:** Nothing hidden from P3, but the raw view stays behind Details.
- **Edge cases:**
  - Mentioned project not found: suggests the closest match
  - Budget exceeded: says which sources were cut, in Details
- **Compared with others:**
  - Raycast @-mentions target tools and MCP servers. Warpcore @-mentions target projects, which is the concept people hold.
  - Synapse's router already returns load sets with reasons (sy-route). Warpcore only shows them.
- **Features:** `ask-box`, `cited-sources`, `mention-ids`, `details-sheet`, `raycast-channel`

### J2. Start a project from a goal or a Linear issue

#### J2-P2 · P2 Practitioner (Sean): Start a project from a goal, or from a Linear issue

- **Trigger:** Sean wants phone approvals built; or he delegates Linear issue SEA-61 to Warpcore.
- **Goal:** A project with the right home, repo and tracker, and work started, in a few clicks.
- **Pain today → target:** 4 → 2 (5 = worst)
- **Success metric:** Goal to first task Working in under 2 minutes; every Linear delegation answered within 10 s

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Projects | Clicks New project, types the goal | Name, home folder, repo and Linear project are filled in from the workspace | Everything pre-filled; each field editable |
| 2 | New project | Clicks Create | The project opens. Its chat posts a Setup card: 3 tasks to start, 1 weekly check, Linear on | Setup card with switches |
| 3 | Setup card | Switches off the weekly check, clicks Start all | Three tasks start; Warpcore picks where each runs and keeps them from touching the same files | Three rows: Working |
| 4 | Linear | Delegates SEA-61 to Warpcore instead | A task appears in the Warpcore project, named 'SEA-61 Phone approvals', with a plan | Row: Waiting on you (plan) |
| 5 | Plan card | Clicks Approve | Work starts; Linear shows 'Agent Working' and a link back to Warpcore | Row: Working; Linear chip in step |

- **Behind Details:** Engine and sandbox choice; Claims on files; Context the brain sent; Webhook timing.
- **Edge cases:**
  - The goal matches an existing project: 'This looks like Warpcore. Add it there?'
  - No GitHub write access: the task waits on you with 'Connect GitHub to save changes'
  - Warpcore is offline when Linear delegates: the home server answers Linear in time and queues the task
- **Compared with others:**
  - Claude Code Projects: name plus one-line goal, then Setup recommendations and Start all. Warpcore copies it and fills the home from the workspace.
  - Devin and Copilot start from a Linear assign. Warpcore does too, and keeps the task even when Linear is down.
  - Cursor Projects nudge 'start in a project'. Warpcore makes the project the default place work starts.
- **Features:** `project-hub`, `project-chat`, `setup-card`, `linear-intake`, `linear-mirror`, `claims`, `task-model`, `routing-card`

#### J2-P1 · P1 Newcomer: Start a project from a plain goal

- **Trigger:** A new user types 'Plan my kitchen renovation'.
- **Goal:** A place that keeps everything about the renovation together.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** 70% of new projects get a first task Done in the first session

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Home | Types the goal, picks 'Make it a project' | A project opens with a short welcome: what it is for, what it will keep | Project page |
| 2 | Project | Reads the suggestion card: 'Start with: a budget doc, a supplier list' | Two suggested tasks with Start buttons | Two Draft rows |
| 3 | Project | Taps Start on the budget doc | A worker writes the doc; it appears in the project | Row: Working, then Ready to check |
| 4 | Project | Opens the doc, taps Looks good | The task is done; the project remembers the budget | Row: Done; 'Project knows: budget' |

- **Behind Details:** Repos, trackers, engines, all mechanisms.
- **Edge cases:**
  - No goal typed: a blank project with three example starts
- **Compared with others:**
  - Gemini notebooks start from templates. Warpcore suggests first tasks instead, because a task is a thing P1 can see finish.
- **Features:** `project-hub`, `project-chat`, `setup-card`, `task-model`, `project-memory`

#### J2-P3 · P3 Expert: Start from a Linear issue with explicit rules

- **Trigger:** An expert delegates an issue and wants hard limits.
- **Goal:** A project with enforced limits and a chosen engine.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** Zero rule breaches on enforced limits

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Linear | Delegates the issue to Warpcore | Task created in the linked project | Row: Waiting on you (plan) |
| 2 | Project settings | Sets 'at most 3 workers', 'plan before start', spend cap $5 | Rules saved as enforced project rules | Rule chips on the project header |
| 3 | Plan card | Opens Details, picks Codex on the home server | The worker runs there | Row: Working · Codex chip in Details |
| 4 | Details | Opens the Linear session payload | Sees what Warpcore posted to Linear and what was kept back | Redaction list |

- **Behind Details:** Nothing; the raw payload is one step away.
- **Edge cases:**
  - Rule would stop a running worker: asks 'apply now or from the next task?'
- **Compared with others:**
  - Claude Code Projects saves 'at most two at a time' as a memory note, not a rule. Warpcore enforces it, because a limit you can't trust isn't a limit.
- **Features:** `linear-intake`, `enforced-limits`, `engine-choice`, `details-sheet`, `linear-mirror`

### J3. Monday morning: where did I leave off?

#### J3-P2 · P2 Practitioner (Sean): Monday: 15 sessions on 3 machines, find my place in a minute

- **Trigger:** Monday 9:00. Sessions are spread over the Personal MBP, the Windows PC and the home server.
- **Goal:** Know what needs him, what is ready, and what can go, without opening each one.
- **Pain today → target:** 5 → 1 (5 = worst)
- **Success metric:** Time from open to first useful action under 60 s; sessions opened only to learn what they are: 0

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Home | Opens Warpcore | A 'Since Friday' card: 2 waiting on you, 3 ready to check, 1 failed, 9 quiet, by project | Counts with state icons |
| 2 | Home | Clicks 'Waiting on you' | Two rows, oldest first; each shows one line of what happened and one line of what it needs | Rows with project chip and computer icon |
| 3 | Row | Clicks Pick up | Opens the worker at its last step, with the project notes' changes since Friday | Worker open; reply box focused |
| 4 | Worker | Answers the question | Work continues | Row moves to Working |
| 5 | Home | Clicks 'Tidy 5 finished' | Shows 5 rows with merged PRs or a week of quiet; Done keeps them findable | Preview list |
| 6 | Preview | Clicks Mark done | They leave the main view | Quiet count 9 -> 4 |
| 7 | Row on the PC | Sees 'PC asleep since Sat' | Offers 'Keep going on the home server' from the saved point | Row: Waiting (computer asleep) |

- **Behind Details:** Transcripts; Engine names; Branches and commits; Registry and ledger.
- **Edge cases:**
  - A computer is off: rows show the last known state with an 'as of' time
  - A session never got a name: it shows its task, PR, branch or folder, never a random title
  - Work MBP sessions: shown only as '2 on Work Mac', no content
- **Compared with others:**
  - Codex Priority view and 'next needing attention' shortcut. Warpcore copies both.
  - Claude Code Projects Overview groups and recap cards. Warpcore uses the same groups across all machines, not only cloud threads.
  - Copilot's Inbox ranks by attention and drops old history unless unread. Warpcore uses the same rule for the Since card.
  - Nimbalyst's Radar is a since-you-left digest. Warpcore's Since card is that, per project.
- **Features:** `since-card`, `board`, `recap-card`, `state-set`, `unread-flag`, `pick-up`, `computers-view`, `tidy`, `continue-elsewhere`, `project-hub`

#### J3-P1 · P1 Newcomer: Come back after a weekend

- **Trigger:** A new user returns after three days.
- **Goal:** Know if anything needs them.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** Return-visit answer time under 20 s

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Home | Opens the app | '1 thing needs you. 2 finished.' | Two plain lines |
| 2 | Home | Taps the thing that needs them | A card asks one question with two buttons | Card |
| 3 | Card | Taps an answer | The project goes on | 'Nothing needs you' |

- **Behind Details:** Everything else.
- **Edge cases:**
  - Nothing needs them: says so, and what is still running
- **Compared with others:**
  - Codex's 'Nothing needs attention' empty state. Warpcore uses the same reassurance.
- **Features:** `since-card`, `board`, `recap-card`, `state-set`

#### J3-P3 · P3 Expert: Keyboard triage across machines

- **Trigger:** An expert wants to clear the board fast.
- **Goal:** Clear every 'waiting on you' item with the keyboard.
- **Pain today → target:** 4 → 1 (5 = worst)
- **Success metric:** Board cleared in under 2 minutes for 10 items

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Board | Presses g b, then n | Jumps to the next item waiting on them | Focus ring on the row |
| 2 | Board | Filters by computer and engine | List narrows | Filter chips |
| 3 | Row | Opens Details | Family tree, claims, last events, presence | Details sheet |
| 4 | Row | Presses e to mark done, z to snooze | Row leaves or snoozes | Counts update |

- **Behind Details:** Nothing; detail one key away.
- **Edge cases:**
  - Stale presence: Details shows last heartbeat per computer
- **Compared with others:**
  - Windsurf 'Switch to Highest Priority Session'. Warpcore's n key does that across machines.
- **Features:** `board`, `keyboard-triage`, `details-sheet`, `computers-view`

### J4. Triage from the phone

#### J4-P2 · P2 Practitioner (Sean): Decide from the phone while out

- **Trigger:** A push: 'Waiting on you: allow a download from npm? (Phone approvals)'.
- **Goal:** Unblock work safely in seconds, and see the rest.
- **Pain today → target:** 4 → 2 (5 = worst)
- **Success metric:** Push to decision under 30 s; zero approvals granted by a relayed 'yes'

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Lock screen | Taps the push | The phone app opens at that decision; Face ID if the last check was over 18 hours ago | Decision card |
| 2 | Decision card | Reads what, why and risk; taps Allow once | The worker carries on | Row: Working |
| 3 | Inbox | Sees two plan approvals | Offers 'Approve both plans'; downloads, pushes and merges are never offered in bulk | Batch bar |
| 4 | Batch bar | Taps Approve both | Both start | Two rows: Working |
| 5 | Ready to check | Opens PR #41 summary, comments 'rename this' | The worker wakes and fixes it | Row: Working |
| 6 | Home screen | Glances at the icon | Badge shows 0 | Badge cleared |

- **Behind Details:** Full diff; Logs; Which computer ran it.
- **Edge cases:**
  - Phone offline: decisions are not queued; the card says 'Not sent, you're offline'
  - Decision timed out: 'Timed out at 14:02 and was denied. Ask again?'
  - At the desk: no phone push for the same item
- **Compared with others:**
  - Claude's two push kinds ('needs you', 'worth telling you') and no push while at the terminal. Warpcore copies both.
  - Claude Trusted Devices: Face ID before steering after 18 hours. Warpcore uses the same bar.
  - Nimbalyst's Live Activity ranks waiting items. A web app can't do that, so Warpcore uses the icon badge and an ordered Inbox.
- **Features:** `phone-app`, `push-two-kinds`, `decision-card`, `batch-decide`, `badge`, `trusted-devices`, `review-diff`

#### J4-P1 · P1 Newcomer: Answer one question from the phone

- **Trigger:** A push: 'Your project needs a yes or no.'
- **Goal:** Answer without fear.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** P1 decision with no 'What does this mean?' needed after the third time

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Push | Taps it | A card in plain words: 'The helper wants to install a free code package. Allow?' | Card |
| 2 | Card | Taps 'What does this mean?' | A two-line explanation | Hover text |
| 3 | Card | Taps Allow | Work goes on | 'Nothing needs you' |

- **Behind Details:** Package names, hosts.
- **Edge cases:**
  - Card risky: Allow needs a second tap that says what will happen
- **Compared with others:**
  - Claude mobile asks the same questions but in tool words. Warpcore rewrites them for P1.
- **Features:** `phone-app`, `decision-card`, `glossary-hover`, `push-two-kinds`

#### J4-P3 · P3 Expert: Steer from the iPad

- **Trigger:** An expert reviews a running job on the iPad.
- **Goal:** Read the raw request, set a batch rule, steer.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** Repeat decisions per project drop by half after rules

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Inbox (split view) | Opens a decision's Details | Raw request and history | Details sheet |
| 2 | Settings > Decisions | Adds 'always allow npm for this project' | Rule saved as a project rule | Rule chip |
| 3 | Worker | Types a steering note | Delivered to the worker | Working |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Rule wider than the project: refused; rules are per project
- **Compared with others:**
  - opencode's ordered allow/ask/deny rules. Warpcore keeps rules per project and shows them.
- **Features:** `phone-app`, `decision-card`, `decision-rules`, `details-sheet`

### J5. Several workers at once, collision avoided

#### J5-P2 · P2 Practitioner (Sean): Split one feature across three workers, no clashes

- **Trigger:** In the Warpcore project chat: 'Build phone approvals: API, phone screens and tests at the same time.'
- **Goal:** Parallel work that never overwrites itself, and one place to see it.
- **Pain today → target:** 4 → 2 (5 = worst)
- **Success metric:** Clashes caught before a write: 95% or more; merge conflicts from parallel work: near 0

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Project chat | Sends the request | A plan card: three workers, what each will change, where each runs | Waiting on you (plan) |
| 2 | Plan card | Clicks Start | Three workers start; each is given its own part of the code | Three rows: Working, each with an 'owns' line |
| 3 | Project chat | (nothing) | The phone-screens worker needs a shared file the API worker owns; Warpcore stops it before it writes | Phone row: Waiting (on the API worker) |
| 4 | Clash card | Reads 'Phone screens need a change in a shared file the API worker is changing'; picks 'Let the API worker make it' | The request goes to the API worker; the phone worker waits | Clash card closed |
| 5 | Project chat | (nothing) | API worker finishes that part; the phone worker carries on | Phone row: Working |
| 6 | Project chat | Reads the checklist | All three done; one PR to check | Ready to check |

- **Behind Details:** Claims and lease times; Contention scores; Engines and computers; Hook verdicts.
- **Edge cases:**
  - A session started outside Warpcore can't be stopped: the card says 'may clash' instead of 'stopped'
  - A worker's computer goes quiet: its part is released after a timeout, and the card says so
  - A fourth worker would break the limit: it waits in line
- **Compared with others:**
  - Claude Code Projects has no file locks; clashes show up as merge conflicts. Warpcore stops them first.
  - Antigravity /swarm uses a shared message board. Warpcore shows the same as one checklist in the project chat.
  - AgentBoard makes task claims atomic. Synapse leases already do this; Warpcore enforces them where it launches the work.
- **Features:** `split-work`, `claims`, `clash-card`, `enforced-limits`, `project-chat`, `routing-card`, `progress-checklist`

#### J5-P1 · P1 Newcomer: Make it go faster

- **Trigger:** A new user taps 'Do this faster' on a big task.
- **Goal:** Faster result, nothing broken.
- **Pain today → target:** 2 → 1 (5 = worst)
- **Success metric:** No P1 task fails because of parallel clashes

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Task | Taps 'Do this faster' | 'Using 2 helpers' | Row: Working (2 helpers) |
| 2 | Task | (nothing) | One helper waits for the other: 'Waiting for the other helper to finish this part' | Small wait note |
| 3 | Task | Opens the result | One result to check | Ready to check |

- **Behind Details:** Everything about splitting and clashes.
- **Edge cases:**
  - Splitting not worth it: stays one helper and says why in one line
- **Compared with others:**
  - Cursor's 'Build in parallel'. Warpcore offers it as one plain switch.
- **Features:** `split-work`, `claims`, `state-set`

#### J5-P3 · P3 Expert: Run a coordinated swarm with roles

- **Trigger:** An expert wants a builder, a reviewer and a tester with shared notes.
- **Goal:** Control roles and see contention.
- **Pain today → target:** 4 → 2 (5 = worst)
- **Success metric:** Swarm runs finish without manual unblocking in 80% of cases

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Project chat | Types '/split builder reviewer tester' | A plan card with roles, owned paths and a shared-notes item | Waiting on you |
| 2 | Plan card Details | Edits owned paths, marks the notes item 'shared' | Saved | Details |
| 3 | Board | Opens the family tree | Parent and children, with who reports to whom | Tree view |
| 4 | Clash card Details | Reads the score that decided who continues | One-line reason | Details |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Two roles claim the same path exclusively: refused at plan time
- **Compared with others:**
  - Nimbalyst separates where a session sits from who gets its reports. Warpcore keeps both in the family tree.
- **Features:** `split-work`, `claims`, `family-tree`, `details-sheet`

### J6. Issue to PR to review, Linear kept in step

#### J6-P2 · P2 Practitioner (Sean): From a Linear issue to a merged PR, with Linear kept in step

- **Trigger:** SEA-62 is in Linear. Sean clicks 'Open in coding tool'.
- **Goal:** Work, review and merge with no manual status updates anywhere.
- **Pain today → target:** 4 → 1 (5 = worst)
- **Success metric:** Linear status matches Warpcore within 1 minute 99% of the time; manual Linear status edits: 0

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Linear | Clicks 'Open in coding tool > Warpcore' | Warpcore opens a new task in the Warpcore project, named from the issue | Row: Draft |
| 2 | New task | Clicks Start | A plan appears; Linear shows 'Agent Needs Input' | Waiting on you (plan) |
| 3 | Plan card | Clicks Approve | Work runs on a branch; a PR opens; Linear gets the PR link | Ready to check; Linear 'Agent Review' |
| 4 | Review | Leaves a line comment | The worker wakes and fixes it; checks pass | Ready to check |
| 5 | Review | Clicks Merge and confirms | Merged | Finishing, then Done; Linear 'Agent Done' |
| 6 | Project notes card | Sees 'Proposed update: next step' | Clicks Accept | Project notes updated |

- **Behind Details:** What was sent to Linear and what was kept back; CI logs; Engine.
- **Edge cases:**
  - Checks fail: the worker tries to fix it up to 3 times, then waits on you
  - Linear is down: Warpcore keeps going; Linear catches up when it's back
  - Someone stops it in Linear: the worker pauses and says who stopped it
- **Compared with others:**
  - Claude Code Projects watches the PR, auto-fixes CI and has a Landing state. Warpcore copies it, with a hard retry limit.
  - Devin posts its plan, activity and PR link into Linear's agent session. Warpcore does the same, redacted.
  - Kanban tools move the card on PR state. Warpcore's task state follows the PR too.
  - Notion anchors each agent run on its task card, with a live transcript and progress comments, and a 'Ready for Agent' status starts the agent. Warpcore does the same: moving a task to Ready starts a worker, and the task page holds its recap and steps.
- **Features:** `linear-intake`, `linear-mirror`, `task-model`, `pr-watch`, `review-diff`, `project-memory`, `state-set`

#### J6-P1 · P1 Newcomer: Fix a reported problem

- **Trigger:** A new user's tracker (GitHub) has a bug report.
- **Goal:** A fix they can check in plain terms.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** P1 reviews end in a decision, not abandonment, 80% of the time

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Project | Taps 'Fix this' on the linked issue | A plan in three sentences | Waiting on you |
| 2 | Plan | Taps Go | Work runs | Working |
| 3 | Result | Reads 'What changed' in plain words, taps Looks good | Saved | Done; issue closed |

- **Behind Details:** Diff details (one tap away).
- **Edge cases:**
  - They don't understand the change: 'Explain this change' button
- **Compared with others:**
  - GitHub Copilot opens a PR from an issue but shows a raw diff. Warpcore leads with a plain summary.
- **Features:** `linear-intake`, `review-diff`, `pr-watch`, `state-set`

#### J6-P3 · P3 Expert: Compare two engines on one issue

- **Trigger:** An expert wants two attempts and the better one.
- **Goal:** Pick the best of two with evidence.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** Best-of-2 used on hard issues with a clear winner 70% of the time

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | New task Details | Picks 'Try 2 ways: Claude Code, Codex' | Two workers on two branches | Two rows Working |
| 2 | Compare view | Reads both diffs and checks | Side by side | Ready to check |
| 3 | Compare view | Keeps one | The other is closed and its branch removed | Done |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Both fail checks: both wait on you with the failing step
- **Compared with others:**
  - Copilot's best-of-N with a judge. Warpcore offers best-of-2 per task, with checks as the judge.
- **Features:** `engine-choice`, `compare-runs`, `review-diff`, `details-sheet`

### J7. Add a computer (GPU box, then a CPU-only box)

#### J7-P2 · P2 Practitioner (Sean): Add the home server, then a CPU-only box, and route models

- **Trigger:** Sean adds an old CPU-only box next to the Unraid server.
- **Goal:** Each computer does what it is good at, without picking models by hand.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** Adding a computer takes under 3 minutes; zero chat replies routed below the speed floor

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Settings > Computers | Clicks Add, pastes the home server address, signs in once | A card: 'Runs workers: yes. Models: big and fast (via the desktop GPU).' | Computer card: ready |
| 2 | Second box setup page | Scans its pairing code | Paired; it measures itself | Card: 'Runs workers: 2 at once. Models: small and slow. Used for titles and summaries.' |
| 3 | Settings > Models | Reviews the 'what goes where' table | Defaults already set from the measurements | Table with green and grey cells |
| 4 | New task | Starts a task | It runs where there is room | Row shows the computer icon |

- **Behind Details:** Quantisation, tokens per second, KVM, gateway config.
- **Edge cases:**
  - No virtualisation support: 'Can run models, not workers'
  - A model is too slow there: it is not offered for chat; the table says why
  - The box goes offline: its queued work moves or waits, and the row says which
- **Compared with others:**
  - Perplexity's RemoteBox and Cursor's private workers run agents on your own machines. Warpcore adds a measured profile so P1 never picks a model.
  - Codex pairs remote hosts with a code. Warpcore uses pairing codes by default and sign-in only for experts.
- **Features:** `computers`, `computer-profile`, `model-routing`, `spend-caps`

#### J7-P1 · P1 Newcomer: Add a spare computer so work keeps going overnight

- **Trigger:** A card: 'Add a computer to keep working while yours sleeps.'
- **Goal:** Work that continues overnight, with honest speed.
- **Pain today → target:** 5 → 2 (5 = worst)
- **Success metric:** P1 pairing success on first try 90%

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Home card | Taps Add a computer | Instructions: install one package, then scan the code it shows | Step list |
| 2 | Phone camera | Scans the code | Paired; it checks itself | 'Runs workers: yes. Answers: slow. Bigger questions go to Claude.' |
| 3 | Task | Starts a task at night | Runs on the spare computer | Computer icon on the row |

- **Behind Details:** Everything technical.
- **Edge cases:**
  - The computer can't run workers: says so and still offers it for small jobs
- **Compared with others:**
  - Self-hosting today needs Cloudflare and Docker knowledge. Warpcore's pairing code removes that for P1.
- **Features:** `computers`, `computer-profile`, `model-routing`

#### J7-P3 · P3 Expert: Tune lanes and speed floors

- **Trigger:** An expert wants their own lanes.
- **Goal:** Precise routing, measured.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** Routing changes need no config file edits

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Computer card Details | Runs 'Measure again' | New numbers per model | Details |
| 2 | Models Details | Sets floors: first token under 3 s, 15 tokens/s | Lanes below the floor hide | Table updates |
| 3 | Models Details | Opens the gateway config view | Read-only config | Config sheet |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Two computers offer the same model: names get a computer prefix
- **Compared with others:**
  - LM Studio exposes TTL and slots. Warpcore shows them only in Details.
- **Features:** `computer-profile`, `model-routing`, `details-sheet`

### J8. Install and allow a plugin

#### J8-P2 · P2 Practitioner (Sean): Install the Obsidian links plugin and handle an update

- **Trigger:** Sean wants 'Open in Obsidian' on project notes.
- **Goal:** Install safely; never be surprised by a later change.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** Plugin updates that widen access applied without an OK: 0

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Settings > Plugins | Opens Browse, picks Obsidian links | Card: what it adds, where it works, what it may do | Plugin card |
| 2 | Plugin card | Clicks Install | A sheet lists what it may do in sentences | Permission sheet |
| 3 | Permission sheet | Clicks Allow | Installed; project notes show 'Open in Obsidian' | Installed badge |
| 4 | Plugins (weeks later) | Sees 'Update: asks to read your tasks' | Shows the change; old version keeps running | Update badge |
| 5 | Update sheet | Clicks Keep old version | Nothing changes | Badge: update skipped |

- **Behind Details:** Commit pins, hashes, manifest.
- **Edge cases:**
  - Plugin built for another version: switched off with a badge, not half-loaded
  - Something breaks: 'Start without plugins' in the app menu
- **Compared with others:**
  - Codex makes changed hooks be trusted again. Warpcore holds any update that asks for more.
  - Claude Code and Codex install from git marketplaces. Warpcore does too, pinned.
- **Features:** `plugins`, `plugin-permissions`, `safe-start`, `deep-links`

#### J8-P1 · P1 Newcomer: Connect a tool during setup

- **Trigger:** Onboarding offers 'Connect Linear' and 'Open notes in Obsidian'.
- **Goal:** Useful add-ons with no risk words.
- **Pain today → target:** 4 → 2 (5 = worst)
- **Success metric:** Onboarding connect success 85%

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Onboarding | Taps Connect Linear | One sentence on what it does; Allow | Card |
| 2 | Linear sign-in | Signs in | Connected; tasks can link to issues | Connected badge |

- **Behind Details:** Scopes, tokens.
- **Edge cases:**
  - Sign-in fails: 'Try again' and 'Skip for now'
- **Compared with others:**
  - Claude.ai's connector directory. Warpcore keeps the token in the brain, never in the plugin.
- **Features:** `plugins`, `plugin-permissions`, `linear-mirror`

#### J8-P3 · P3 Expert: Install from a git URL and roll back

- **Trigger:** An expert tries a community plugin.
- **Goal:** Full control and a fast way back.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** Rollback in one action, under 10 s

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Plugins Details | Adds a git URL | Shows the manifest, pin and requested permissions | Review sheet |
| 2 | Review sheet | Allows two of three permissions | Installed with a narrower grant | Grant list |
| 3 | Plugins Details | Clicks Roll back | Previous pin restored | Badge: rolled back |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Plugin needs the refused permission: its feature shows as off with the reason
- **Compared with others:**
  - Obsidian community plugins run with full access. Warpcore sandboxes and narrows.
- **Features:** `plugins`, `plugin-permissions`, `details-sheet`

### J9. Capture from anywhere

#### J9-P2 · P2 Practitioner (Sean): Capture from phone, Mac, Linear and Raycast

- **Trigger:** Ideas arrive everywhere.
- **Goal:** Every capture lands in the right project, or in Inbox for later.
- **Pain today → target:** 4 → 1 (5 = worst)
- **Success metric:** Capture takes at most 2 taps or 1 hotkey; 90% of Inbox items placed within 48 h

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | iPhone share sheet | Shares a page to 'Capture to Warpcore' | Sent with the last project as a suggestion | Toast: 'Captured to Inbox' |
| 2 | Mac Ask box | Types an idea, presses Cmd+Enter | Made into a task in the current project | Row: Draft |
| 3 | Linear | 'Open in coding tool' | New task prefilled | Draft |
| 4 | Raycast | 'Ask Warpcore', then Cmd+J | Continues in Warpcore as an Ask | Ask in Asks |
| 5 | Inbox | Reviews 4 captures | Each has a suggested project; Accept all | Inbox empty |

- **Behind Details:** Tokens, endpoints.
- **Edge cases:**
  - Phone offline: the phone app keeps the capture and sends it later
  - Same link captured twice: merged into one item
- **Compared with others:**
  - Raycast's Services menu and hotkeys. Warpcore copies the hotkey and adds a Raycast channel.
  - Apple Shortcuts can post to an endpoint today; App Intents need a native Swift part on the Mac.
- **Features:** `capture`, `ask-hotkey`, `raycast-channel`, `deep-links`, `linear-intake`, `suggest-project`

#### J9-P1 · P1 Newcomer: Save something for later

- **Trigger:** A new user finds a useful article.
- **Goal:** Keep it with the right project.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** Inbox items older than a week: under 10%

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Share sheet | Taps 'Save to Warpcore' | Saved to Inbox | Toast |
| 2 | Inbox | Taps 'Put in Trip' | Moved | Inbox empty |

- **Behind Details:** Everything else.
- **Edge cases:**
  - No projects yet: offers to make one
- **Compared with others:**
  - Claude mobile's share sheet makes a chat. Warpcore makes an item in a project, so it isn't lost.
- **Features:** `capture`, `suggest-project`

#### J9-P3 · P3 Expert: Capture by command line and webhook

- **Trigger:** An expert scripts captures.
- **Goal:** Programmatic, scoped capture.
- **Pain today → target:** 2 → 1 (5 = worst)
- **Success metric:** Zero capture keys with more than capture rights

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Terminal | Runs 'wc capture --project warpcore "..."' | Task Draft created | Prints the task id |
| 2 | Settings Details | Creates a capture-only key for a webhook | Key shown once | Key list |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Key used for something else: refused and logged
- **Compared with others:**
  - Perplexity automations use signed webhooks. Warpcore's capture key can only create Inbox items.
- **Features:** `capture`, `mention-ids`, `details-sheet`

### J10. Clean up the sprawl

#### J10-P2 · P2 Practitioner (Sean): Bring 214 old sessions in, grouped and named

- **Trigger:** First run of the desktop app on the Personal MBP.
- **Goal:** Every old session findable under a project; the noise put away.
- **Pain today → target:** 5 → 1 (5 = worst)
- **Success metric:** 80% of imported sessions in a project; open sessions down by 70%

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | First run | Sees 'Found 214 sessions on this Mac' | Reads them in place; nothing is moved or changed | Count by app icon |
| 2 | Suggested projects | Reviews 'Warpcore 62, Synapse 48, Legion 20, Unsorted 84' | Each group shows why (folder, repo, branch, notes) | Group cards with Accept / Dismiss |
| 3 | Suggested projects | Accepts three, leaves Unsorted | Sessions join the projects; names come from their PR, issue or branch where he never named them | Projects show counts |
| 4 | Tidy | 'Put away 120 quiet for 2+ weeks' | Preview: none open, waiting, unread or with unsaved changes | Preview list |
| 5 | Tidy | Clicks Put away | Put away, undoable | Counts drop |
| 6 | Other computers | (nothing) | The Windows PC does the same and its suggestions join the list | Suggested projects badge |

- **Behind Details:** File paths, parsing, the ledger.
- **Edge cases:**
  - Work Mac sessions never join personal projects
  - A session with unsaved changes is never put away
  - 12 sessions can't be read: listed in the log, not on screen
  - Running import again changes nothing
- **Compared with others:**
  - Cursor's staged projects group old chats for you to promote or dismiss. Warpcore copies it across apps and computers.
  - Codex imports Claude Code and Cursor sessions. Zed imports threads over ACP. Warpcore reads them in place.
  - Claude Code resolves after 7 quiet days; Windsurf marks merged sessions done. Warpcore suggests, you confirm.
- **Features:** `import-sessions`, `suggest-project`, `naming-rules`, `tidy`, `computers-view`, `project-hub`

#### J10-P1 · P1 Newcomer: Sort my old chats

- **Trigger:** A new user who used Claude Desktop before.
- **Goal:** Old chats tidied into a few projects.
- **Pain today → target:** 2 → 1 (5 = worst)
- **Success metric:** First-run grouping accepted 60%

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | First run | 'We found 12 chats. Put them in 2 projects?' | Shows the two groups | Cards |
| 2 | Cards | Taps Yes | Done | Two projects |

- **Behind Details:** Everything else.
- **Edge cases:**
  - Says no: chats stay in Asks
- **Compared with others:**
  - Cursor nudges into projects. Warpcore asks once, with a preview.
- **Features:** `import-sessions`, `suggest-project`

#### J10-P3 · P3 Expert: Write my own grouping rules

- **Trigger:** An expert wants rules by repo and branch prefix.
- **Goal:** Deterministic grouping.
- **Pain today → target:** 4 → 2 (5 = worst)
- **Success metric:** Zero sessions in two projects by accident

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Import Details | Adds rule 'repo snds/unicron -> Unicron' | Preview updates | Rule list |
| 2 | Import Details | Applies | Grouped | Counts |

- **Behind Details:** Nothing.
- **Edge cases:**
  - Two rules match: the first one wins, shown in the preview
- **Compared with others:**
  - Copilot's placement precedence: each session in exactly one place. Warpcore uses the same rule.
- **Features:** `import-sessions`, `suggest-project`, `details-sheet`

### J11. Two linked projects

#### J11-P2 · P2 Practitioner (Sean): Warpcore needs a change in Unicron

- **Trigger:** A Warpcore task needs a new Unicron component, and Unicron is its own project with its own repo and rules.
- **Goal:** Ask Unicron for the change from inside Warpcore, get it back, and keep each project's context its own.
- **Pain today → target:** 4 → 1 (5 = worst)
- **Success metric:** Cross-project requests answered without opening the other project's chat: 80%; context bleed incidents: 0

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Warpcore project chat | 'We need a BatchBar component' | Warpcore sees Unicron is a linked project ('Warpcore uses Unicron') and drafts a request: what, why, done-when | Request card: 'Ask Unicron for this?' |
| 2 | Request card | Clicks Send to Unicron | The request lands in Unicron's project as a task, with only the brief and the reason | Warpcore row: Waiting (on Unicron) |
| 3 | Unicron project (same app) | Sees the request at the top; clicks Accept | Unicron's workers start under Unicron's own rules and notes | Unicron row: Working |
| 4 | Warpcore project | (nothing) | Unicron delivers a release; Warpcore gets a delivery card: what changed, version, how to use it | Delivery card |
| 5 | Delivery card | Clicks Use it | The waiting Warpcore task resumes with the new version | Warpcore row: Working |

- **Behind Details:** What crossed the link and what didn't; Unicron's memory and decisions; Workers, engines, claims.
- **Edge cases:**
  - Unicron declines or asks a question: the question shows on the Warpcore request card
  - Both projects share a repo: one project's work holds the files for both, and the other waits
  - Projects aren't linked yet: Warpcore offers 'Link Warpcore to Unicron: uses'
- **Compared with others:**
  - Claude Code Projects can't move threads or let projects talk. Warpcore links projects and keeps each one's context.
  - Windsurf Boards and Devin dispatch tickets with board context. Warpcore sends a request with only the brief, so context stays true to each project.
  - Linear has blocked-by relations across projects. Warpcore mirrors the request as a blocked-by link.
- **Features:** `project-links`, `cross-project-request`, `delivery-card`, `project-hub`, `claims`, `linear-mirror`

#### J11-P1 · P1 Newcomer: One project needs something from another

- **Trigger:** A new user's 'Kitchen' project needs the 'Budget' project's numbers.
- **Goal:** Get the numbers without mixing the two.
- **Pain today → target:** 3 → 1 (5 = worst)
- **Success metric:** Linked answers always show their source project

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Kitchen project | Asks 'What's my budget for the kitchen?' | 'Budget is another project. Ask it?' | Suggestion card |
| 2 | Card | Taps Ask Budget | Budget answers with one number and its source | Answer with a 'From Budget' chip |
| 3 | Card | Taps 'Always let Kitchen ask Budget' | Link saved | Linked badge on both projects |

- **Behind Details:** Link types, what crosses.
- **Edge cases:**
  - Says no: nothing from Budget appears in Kitchen
- **Compared with others:**
  - No product reviewed links personal projects. Warpcore asks first, then remembers.
- **Features:** `project-links`, `cross-project-request`, `cited-sources`

#### J11-P3 · P3 Expert: Set what crosses a link

- **Trigger:** An expert links Warpcore and Synapse ('Warpcore uses Synapse').
- **Goal:** Exact control of what crosses.
- **Pain today → target:** 3 → 2 (5 = worst)
- **Success metric:** All crossings appear in the log

| # | Screen | Action | System response | State shown |
|---|---|---|---|---|
| 1 | Project settings > Links Details | Picks link type 'uses' and allows 'decisions' and 'public API notes' to cross | Saved | Link card |
| 2 | Link card | Opens the crossing log | Every request, delivery and answer that crossed | Log |
| 3 | Synapse project | Sets 'requests from Warpcore need my OK' | Saved | Rule chip |

- **Behind Details:** Nothing.
- **Edge cases:**
  - A crossing would include a work file: refused, logged
- **Compared with others:**
  - Synapse already names project homes; Warpcore records links between them.
- **Features:** `project-links`, `cross-project-request`, `details-sheet`

---

### J12. A conversation turns into project work

Sean's rule (2026-11-21): ask anything without a project; if it turns out to be project work, the system suggests moving it, hands the whole conversation to the project's chat, and archives the original. See B.3. Steps for each persona are on the Journeys tab (`J12-P1`, `J12-P2`, `J12-P3`).

## J. Roadmap

Checklist links point at `07-projects/32-warpcore/checklist.md` in the workspace repo. Note: that checklist is stale (snapshot 2026-11-05); `warpcore-today.md` shows many unticked items already built.

### J.1 Now (fits today's code; mostly server-side)

| Item | Why now | Checklist / decision |
|---|---|---|
| Project as the root (the chat-root rule change, C.2) | Everything else hangs on it | amends [w2-07](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-07), [w2-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-08), [w2-09](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w2-09), [w4-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-08) |
| State set, attention groups, recap line | Fixes "where did I leave off" for tasks already in Warpcore | [w4-05](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-05), [w6-02](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w6-02); D13 status block |
| Chat compactor and "task can't end on text alone" | Long chats silently drop turns today | D13 (`notes/compactor-proposal_2026-11-12.md`) |
| Asks read the workspace, with source chips | Chat gets the context tasks already get | extends [w6-01](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w6-01); keeps [w3-03](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w3-03) quoting |
| Linear mirror, out first: file monitor drafts, post agent sessions | Code half-exists (`apps/monitor/src/linear.ts`) | relates to [mon-3](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#mon-3) |
| Read-only Workers view fed by Synapse's `coord_sessions`, plus import | Answers J3 and J10 before ownership moves | option-F step 4 |
| `tasks.engine` column | Opens engine choice | [w4-03](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-03) |

### J.2 Next (needs the desktop shell and the coordinator)

| Item | Checklist / migration step |
|---|---|
| Tauri desktop shell around `apps/web`; Ask hotkey | option-F step 4 |
| Warpcore coordinator daemon on each computer (sy-hub crates); claims enforced; clash cards | option-F steps 3 and 5 |
| Project chat with its tool set; setup card; routing cards; checklist | — |
| Codex adapter wired; engine choice behind Details | [w4-03](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-03) |
| PR watch with auto-fix and the Finishing state | [w4-06](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-06) |
| Relay, Web Push (two kinds), badge, trusted devices, phone decisions moved from Synapse's PWA | option-F step 6; [w7-02](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w7-02) |
| Computers: pairing, capability profile, speed floors | option-F step 6; [inf-11](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#inf-11) (CPU lane) |
| Linked projects, requests and deliveries | — |
| Linear intake (webhooks via relay), Since card, tidy, capture | — |
| Keyboard and screen-reader pass on every new place | [w7-04](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w7-04) |
| Exit check: "Warpcore is where you start the day" | [w4-07](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w4-07) |

### J.3 Later

Plugin host (Obsidian links first, then Codex support, Linear mirror, generic ACP adapter, per `extensibility.md` §3.8); split runs with roles and the family tree; best-of-2; Raycast channel; calendar timing plugin (meeting guard, pre-meeting card; Synapse holds the calendar, writes need an OK); Reminders mirror on the Mac; native wrapper for App Intents and Live Activities; retire Synapse's coordination screens and PWA (option-F step 7).

### J.4 Option-F migration order (from `interface-options.md` §8), with design dependencies

1. Confirm the split on paper (K1–K4). **Design need:** the vocabulary in A.1 goes into both READMEs at the same time.
2. Finish Synapse Stage L device checks.
3. Cut the hub crate (coordination vs workspace).
4. Desktop shell spike + read-only Workers view. **Design need:** state set (D) and recap (E.2).
5. Coordinator daemon; flip the Personal MBP first. **Design need:** claims and clash card (G.2).
6. Server coordinator, relay, pairing, phone decisions. **Design need:** H.
7. Retire Synapse's coordination screens and PWA.

### J.5 First five concrete build items

1. **Migration `0017_projects`:** `projects`, `project_links`; `threads.kind` (on `sessions`), nullable `project_id`; `tasks.project_id` required, `tasks.engine`; back-fill from `project_tag` matched to Synapse homes. Contracts in `packages/contracts`. Done when deleting a chat no longer deletes a task.
2. **State set and recap:** one `state` derivation in the API (D.1 order), `unread` separate, recap fields written after each task turn by a small model (permission waits without one). Board place groups by attention. Done when every task row shows icon + headline + needs-you line.
3. **Conversations with sources, and "Continue in project":** conversations live outside projects and call Synapse `/v1/context` with a scope; answers carry source chips. A correlation check suggests a project; on yes the coordinator gets a handoff packet and the conversation is archived with a link back. Done when a workspace question shows at least one checkable source, a project-flavoured conversation offers the right project once, and the moved conversation opens on the project's "Brought in" message.
4. **Workers view (read-only) and import:** read `coord_sessions` and `coord_family` from Synapse; list local Claude Code, Codex and Cursor sessions with names by E.1; suggested projects. Done when Sean's Monday list (J3) shows all three computers.
5. **Linear mirror v1 (out):** register Warpcore as a Linear agent app through `linear-sy`; post agent sessions, activities, plan and external URLs; map states to the five `Agent *` SEA statuses; file monitor drafts only after Sean approves each. Done when a task's Linear status follows Warpcore within a minute.

---

## K. Open decisions for Sean

Merged and de-duplicated from `interface-options.md` (12), `extensibility.md` (6), `pm-surfaces.md` (open checks) and this report. Source tags: IO = interface-options, EX = extensibility, PM = pm-surfaces, DJ = this report.

| # | Decision | Recommended answer | From |
|---|---|---|---|
| K1 | Confirm the coordinator / brain split and the §4 move table, including pairing, device roster and relay moving to Warpcore | **Yes.** Every journey here assumes one app on every device | IO1 |
| K2 | D1 flips: Warpcore is the product, Synapse the brain it ships with; Synapse-only users still supported | **Yes, and yes** (third-party chat apps keep the MCP and hooks) | IO4 |
| K3 | Context claims: Synapse names the item, Warpcore holds the lock | **Yes** | IO2 |
| K4 | Synapse.app's brain screens: keep as optional manager, or fold into Warpcore | **Fold into Warpcore** as "What the project knows" and Settings; keep Synapse.app only until parity | IO3 |
| K5 | A background coordinator on each desktop, running with the app closed | **Yes**, or Monday (J3) can't see local sessions | IO5 |
| K6 | Offer coordination to other apps through MCP or ACP | **Yes, later**: claims for Zed and Cursor sessions close the "may clash" gap (G.2) | IO6 |
| K7 | Projects as the root (the chat-root rule), sourced from Synapse project homes | **Yes**, per C.2; free-text tags migrate | IO7, DJ |
| K8 | Pairing instead of Cloudflare Access as the default for other people's servers | **Yes**; Access stays the expert path | IO8 |
| K9 | GPU in the Unraid box, or CPU-only with the 5090 as a remote lane | **Stay CPU-only for now**; measure the CPU lane (inf-11) first | IO9 |
| K10 | Speed floor values for local aliases | **First token < 3 s, ≥ 15 tokens/s for chat; ≥ 5 tokens/s for background jobs**, then tune from measurements | IO10 |
| K11 | Windows signing now or later | **Unsigned for yourself first**; sign before anyone else installs | IO11 |
| K12 | Work MBP sessions on the board | **Count only** ("2 on Work Mac"), no content, never imported into personal projects | IO12 |
| K13 | "Plugin" means a bundle; retire "extension" in Warpcore's UI | **Yes**; P1 sees "Connections" | EX1 |
| K14 | ACP as Warpcore's only engine protocol, with small adapter processes for others | **Yes** | EX2 |
| K15 | Surface profiles stay in Synapse (`sy-surface`) | **Yes** | EX3 |
| K16 | Third-party plugins, or first-party only until `pluginApi` 1 is stable | **First-party only** until then | EX4 |
| K17 | `plugins.json` beside `externals.json` with the same spec, or a new kind inside it | **Beside it, same spec** | EX5 |
| K18 | Synapse exports native bundles for Claude Code, Codex and Cursor | **Yes, after the plugin host**; Claude Code first | EX6 |
| K19 | Linear plan limits and API rate limits | **Check before the mirror ships**; design assumes the free plan is not enough for agent apps | PM |
| K20 | Can `linear-sy` hold an `actor=app` token next to the personal one, and receive webhooks | **Fix the sy-access registration first** (it refused this session), then test; webhooks go through the relay | PM |
| K21 | Linear's local coding sessions (flagged) overlap Warpcore's runner | **Treat Linear as a mirror and an intake only**; don't depend on Linear running work | PM |
| K22 | Which app owns phone approvals | **Warpcore's phone app**; Synapse's PWA retires | IO (§4), DJ |
| K23 | User-facing words (A.1): Project, Ask, Task, Worker, Waiting on you, Ready to check, Finishing, Quiet, Done | **Adopt them in the glossary** (`app/src/lib/glossary.ts` pattern) before building screens | DJ |
| K24 | Default memory for an Ask: whole workspace, or nothing until chosen | **Whole workspace for P2/P3, ask once for P1**, sources always shown | DJ |
| K25 | Project link types and the default for what crosses | **uses / feeds / shares repo / related**; only briefs, deliveries and public notes cross by default | DJ |
| K26 | Tidy rules: suggest Done after 7 quiet days, or auto-Done | **Suggest, never auto**, except Done after a merged PR's last human step | DJ |
| K27 | Retitling system names when the goal drifts | **Offer a one-tap rename chip**; never rename a name a person set | DJ |
| K28 | Project chat model | **A cheap model at low effort by default**; workers keep their own models | DJ (Claude Code default) |
| K29 | Obsidian Copilot's Agent Mode runs agents Warpcore can't see | **Retire it, or point it at Synapse's MCP** so its sessions count | DJ (obsidian.md) |
| K30 | Calendar timing and Reminders mirror | **Later**: calendar through Synapse, read-only first, writes need an OK; Reminders as a one-way "next actions" push on the Mac | DJ (apple, notion-calendar) |
| K31 | Raycast as a quick-ask front end through its channel protocol | **Yes, later**; Warpcore's own hotkey comes first | DJ (raycast.md) |
| K32 | Conversations outside projects: suggest a project automatically, and archive the original after a move | **Yes.** Suggest once per project, never move without a yes, 10-second undo, never across the work/personal line; the original stays findable and restorable (B.3) | Sean, 2026-11-21 |

---

*Evidence: `scratchpad/rea/*.md` (per-product teardowns), `warpcore-today.md` (code at `757bd8a`), `interface-options.md`, `extensibility.md`, `pm-surfaces.md`, `linear-app.md`, `/Users/snds/Projects/synapse/docs/personas.md`. Journeys data: `journeys.json`.*
