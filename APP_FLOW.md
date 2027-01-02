# App flow

How a person moves through Warpcore: chat, docs, artifacts and tasks, on each device.

- **Today** means shipped on `main`, read from the code in [`apps/web/src`](apps/web/src) and the
  user help in [`docs/help/`](docs/help/). Nothing marked today is invented.
- **(T1)…(T7)** marks a flow the new stage adds. The ids are the phases in
  [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Design source:
  [design-and-journeys.md](docs/research/2026-11-21-agent-surfaces/design-and-journeys.md).
- Screens use the words people see (Project, Conversation, Ask, Task, Worker, Needs you…).
  Mechanisms (gateway, alias, Synapse, Yjs) stay behind **Details**.
- UI rule: a screen shows a state and an action, never a paragraph of reasons. Reasons go to logs
  and help.

## Devices

| Device | How it runs today | Layout | Later |
|---|---|---|---|
| Mac, Windows | A browser tab or the installed web app (a PWA: a web page installed like an app) | **Desktop** (1024 px up) or **Wide** (1280 px up): chat list as a column, chat in the middle, context panel on the right | The Tauri desktop shell (a native window around the same app) with the Ask hotkey (T4) |
| iPad | Installed web app | **Tablet** (600–1023 px): one column; chats and context open on request | Board left, worker right (T6) |
| iPhone | Installed web app | **Phone** (under 600 px, or any short screen): floating top and bottom rows, sheets, swipes | Decision cards and two kinds of push (T6) |

Layout rules live in [`layout/layout.ts`](apps/web/src/layout/layout.ts). Under 1280 px the chat list
and the context panel take turns. A short screen (phone in landscape, folded phone) always uses sheets.

## Entry points

**Today**

- The bare address `/` opens **Home**: the greeting, every task by state, and the box to start a
  chat at the foot ([`home.tsx`](apps/web/src/home/home.tsx)). `/new` opens an empty chat.
- A shared or bookmarked address reopens the exact place: `/c/<chat>`, `/c/<chat>?beside=…` (a pane
  beside the chat), `/c/<project's chat>?thread=…` (a thread in the panel beside it, and with
  `&beside=…` what it made, large over both), `/docs/<doc>`, `/tasks/<task>`, `/tasks/<task>/review`, `/search?q=`, `/spend`,
  `/settings/<section>` ([`chat/route.ts`](apps/web/src/chat/route.ts)).
- The installed app icon on any device. It opens where you were.
- **Quick create** and the **command menu** (Cmd or Ctrl + K) from any screen: New chat, New task,
  New doc. `/` jumps to Search; `?` lists the keys.
- The **Needs you** strip and the chat-list mark, when a task waits on you.

**New stage**

- **Ask**: the quick way to start a conversation, from anywhere: the Home Ask box (T1), the phone's
  first tab (T1), and a system-wide hotkey on Mac and Windows (T4).
- **Home**: "what needs me, and what happened since I left" (T1).
- A **Project page** address and the **Board** (T1).
- A tap on a push: **Needs you** or **Worth telling you** (T6). It opens the decision card or
  the worker.
- Linear: delegate an issue to Warpcore (T3). It lands as a task in its project.

## Primary journey

Ask a question → it turns into project work → a task does it → you check it.

```mermaid
flowchart LR
  A["Ask"] --> C["Conversation<br/>auto-named"]
  C -->|"stays unrelated"| C
  C -->|"chip: Continue in project? (T1)"| P["Project page<br/>project chat"]
  P --> T["Task: plan"]
  T -->|"Start"| W["Working"]
  W -->|"question"| Y["Needs you"]
  Y -->|"answer"| W
  W --> R["To review<br/>Review diff"]
  R -->|"Approve: push or PR"| D["Done"]
  R -->|"Reject"| D
```

**Today** the same road runs inside one chat, because every doc and task belongs to a chat:

1. Open or start a chat. Type and **Send**. The reply streams in. It survives a dropped network and
   resumes ([chat-workspace help](docs/help/chat-workspace.md)).
2. **New task** (in the chat's Tasks tab, quick create, or Tasks). Fill in task, repo, branch, model,
   budget cap. Press **Plan** ([tasks help](docs/help/tasks.md)).
3. Check the plan: change, add or remove steps. **Start**.
4. The task runs in its own sandbox (a small virtual machine). Its steps show live.
5. If it asks: **Deny**, **Allow once**, **Always for <project>**, or **Reply**.
6. When it's done: **Review diff**. The main button says what approving does: **Push to <branch>**,
   **Open pull request**, or **Approve**. **Reject** asks first.

**New stage (T1)**: the project is the root, not the chat. A conversation can live outside any
project. When it looks like project work, one quiet chip offers **Continue in <project>** or
**Keep here**. On yes, the whole conversation goes to that project's chat, you land there, and the
original is archived with a link back and **Undo** for 10 seconds.

## Screens

### Chat (conversation)

- Purpose: ask, read replies, start work from them.
- Primary action: **Send** (Enter). It becomes **Stop** while a reply is written.
- Secondary action: model chip, **Edit message** (last turn only), **Copy**, **Try again**.
- Loading: the chat list shows skeleton rows. Offline, a recent chat opens from the copy kept on the device.
- Empty: with no model connected, "Connect a model." and **Connect** (owners only). Otherwise an
  empty box.
- Error: a reply that broke off shows one line and **Try again** under the newest message. A chat
  deleted elsewhere: "This chat isn't here." and **New chat**.
- Exit / recovery: drafts are kept per chat on the device. **Archive** and **Unpin** offer **Undo**.
  **Delete** asks first and says what goes with it.

| Device | Chat list | Context panel (Tasks, Artifacts, Envs, Files) |
|---|---|---|
| Mac, Windows | Left column; **Hide chats** / **Show chats** (Cmd or Ctrl + `\`) | Right: open, a thin rail, or hidden; drag to resize |
| iPad | **Show chats** opens the list as its own screen | **Show context** opens it from the side |
| iPhone | Tap the title, then **All chats**; swipe left for More and Archive, right for Pin | Tap the title: the **Chat sheet** with tab counts |

### Conversations (T1)

- Purpose: questions that belong to no project. Named for you; your own name wins.
- Primary action: Ask (type and send). Cmd or Ctrl + Enter makes a task instead.
- Secondary action: **Continue in <project>**, **Keep here**, **Start a project from this**.
- Loading / empty / error: as Chat.
- Exit / recovery: a moved conversation is read-only with "Continued in <project>" and a link.
  **Restore** reopens it as a conversation.

### Project page (T1, the hub)

- Purpose: one goal and everything about it.
- Primary action: type in the project chat.
- Secondary action: open a task row, **What the project knows** (T2), **Linked projects** (T7),
  files and outputs.
- Layout: chat on the left, tasks in attention groups on the right. On a phone, chat and tasks are
  tabs.
- Empty: a new project shows its chat and "No tasks yet." with **New task**.

### Board (T1)

- Purpose: every task and worker, across all projects, in attention groups.
- Groups, the same as Home's: **Needs you** (questions, failed work, and changes to review) · **Working** ·
  **Coming up** · **Done** (shut by default), each with its count. A filter picks one project; a sort orders each
  group. Each row: state icon, title, what happened, project and time, unread badge, and one action.
- Primary action: open the top row of **Needs you**.
- Secondary action: batch decisions for low-risk items of one kind in one project (T6 on phone).
- Today's nearest screen: **Tasks** (one list across chats, with state chips and filters).

### Tasks and a task

- Purpose: see and steer coding work.
- Primary action: **New task** (list); **Start** (plan); **Review diff** (done).
- Secondary action: **Stop**, **Cancel task**, **New task from this one**, **Patch** (download).
- Loading: "Tasks // Loading" and skeleton rows.
- Empty: "No tasks yet." with **New task**.
- Error: "Tasks couldn't be loaded." with **Try again**. A failed task shows its one-line outcome.
- Exit / recovery: **Reject** asks first; nothing lands without approval. A stopped or failed task
  offers **New task from this one** with the same plan.
- States shown today: planned, queued, running, paused, needs you, done, stopped, failed. T1 maps
  them to the one user state set (Draft, Queued, Working, Needs you, Failed, Waiting, Ready to
  check, Finishing, Quiet, Done).

### Docs (canvas and note) and Docs list

- Purpose: live documents shared across devices. Canvases are shared with models; notes are yours.
- Primary action: type in it. On a phone it opens to read; **Edit** makes it editable, **Done** ends.
- Secondary action: comments (canvas), **Rename**, **Add to message** (note), **Open chat**, **Delete**.
- Loading: "Opening" placeholder while it connects.
- Empty: "No docs yet." with **New doc**.
- Error: "This doc couldn't be loaded." with **Try again**. A deleted doc: "This doc isn't here any more."
- Exit / recovery: **Close** or Escape returns to where it was opened. Delete asks first.
- Comments stand beside the text from 880 px wide, else docked under it.

### Artifacts (HTML pages, diffs) and the pane beside the chat

- Purpose: see what a chat or task made without leaving the chat.
- Primary action: open the card. An HTML page runs only once its reply is written and you open it,
  in a locked frame that can't reach your data. **Code** shows its source.
- Secondary action: **Maximize**, **Close** (Escape).
- Empty: "Nothing made yet." in the Artifacts tab, with a New canvas button.
- Error: "Artifacts couldn't be loaded." / "This couldn't be loaded." with **Try again**.
- Device: on Mac, Windows and iPad the item opens in a pane beside the chat, kept in the address. On a
  phone a page opens as its own screen; canvases, notes, diffs and tasks open in Docs or Tasks.

### Search, Spend, Settings

- Search: one box across chats, docs and tasks, with chips to narrow.
- Spend: today's spend against the daily cap and per model. **Change** sets both caps. On a phone it
  opens from Settings.
- Settings: Models (providers), Tasks (download sources), Appearance, About (versions, updates).

### Home (T1), Computers (T4, T5), Workers view (T4)

- Home, **today**: the greeting, then one board of every task across projects in **Needs you**,
  **Working**, **Coming up** and **Done** (collapsed), with failed work, changes to review, and due reminders under Needs you
  and the setup list until setup is done; with Synapse, its workspace row too. The box sits at the foot.
  **Review** opens the work's chat with its changes beside it, and **Back to Home** leads the path; on a
  phone the changes fill the screen, Back returns to Home, and a button opens the chat. Once its chat was deleted,
  it opens the review page. On a desktop that page's path reads project, then chat, too, and lights the same row.
  Empty: "Nothing needs you" with three ways to start. Tasks that can't load: "Tasks couldn't be
  loaded" with **Try again**. Brief: [`design/screens/SCR-home/brief.md`](design/screens/SCR-home/brief.md).
- Home, **planned (T1)**: a "Since you left" card and recent projects.
- Workers view (T4, desktop only, read-only): local Claude Code, Codex and Cursor sessions, with
  **Import** and suggested projects.
- Computers (T5): one card per computer: runs workers, runs models, asleep.

## Decision points

| Where | Branches on | Today or phase |
|---|---|---|
| Send | A model is connected? Work chat? (work chats use only local models or Claude, D11) | Today |
| Send while offline | The message waits and sends when the server is back | Today |
| A task asks | Deny / Allow once / Always for project / Reply; no answer by the time limit = Deny | Today |
| Review | Push (personal project) or open a pull request (others), or Reject | Today |
| Spend cap reached | Paid models wait until 00:00 UTC; free local models still answer | Today |
| Conversation looks like project work | Continue in project / Keep here / Start a project from this; never across the personal–work line | T1 |
| Phone decision | One tap for safe replies; Face ID first for a push, a merge or a purchase; never one tap for deploy or network allows | T6 |
| A project needs another project | Send a request card; the linked project's own rules decide if it needs an OK | T7 |
| Which brain answers | Built-in lite workspace, Synapse, or your own | T2 |

## Secondary flows

- **Returning on another device** (today): the chat catches up from where the other device left it.
- **Tidy chats** (today): Rename, Project tag, Pin, Archive, Delete; view options sort, group and
  filter, kept per device.
- **Sign-in expired** (today): one banner on every screen; the offline copy is cleared.
- **New version** (today): a toast offers to reload when the app or the server updated.
- **Connect a model** (today): Settings → Models. Owners only.
- **Monitor** (today): its banner's **Review** lists paused tasks and flagged issues; **Go on** releases
  a hold; **Triage** opens Claude Desktop with a filled, unsent prompt.
- **Resume ("Pick up")** (T1): a worker opens at its last step with "Since you left: …".
- **Import old sessions** (T4): suggested projects as cards; accept, rename, or dismiss.
- **Linear mirror** (T3): tasks and their states show in Linear; drafts are filed only after you approve
  each one.
- **Work on a computer, from the phone** (T6): its question shows on the phone, and the answer goes back to it.
- **Linked projects** (T7): request → the linked project plans and runs it under its own rules →
  delivery card back → the waiting task goes on.
- **Account deletion, paid plans**: n/a (single owner, self-hosted; sign-in is Cloudflare Access).

## States

The full list the build must cover. [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) item PR-UX-01
checks against it.

### Per area

| Area | Loading | Empty | Error | Offline |
|---|---|---|---|---|
| Chat | Skeleton rows | "No chats yet."; "Connect a model." | One line + **Try again** under the newest message | Top bar or strip says **Offline**. Recent 20 chats readable from the device. Send waits: "Sends when you're back online." |
| Docs | "Opening" placeholder | "No docs yet." + **New doc** | "This doc couldn't be loaded." + **Try again** | Open doc: "Reconnecting // edits sync when it's back"; typing goes on. A doc not opened before: the error above. No offline copy of docs (paused on Yjs 14) |
| Artifacts | Frame loads lazily | "Nothing made yet." | "Artifacts couldn't be loaded." + **Try again** | Cards from kept chats show; pages need the artifact host |
| Tasks | "Tasks // Loading", skeleton rows | "No tasks yet." + **New task** | "Tasks couldn't be loaded." + **Try again**; a failed task shows its outcome line | List stays as last loaded; background checks stay quiet |

### Per device, where it differs

| State | Mac, Windows | iPad | iPhone |
|---|---|---|---|
| Offline | **Offline** in the top bar | As Mac | The offline strip at the top; **Check again** buttons |
| Offline writing | Send waits; open docs keep typing | As Mac | As Mac: sends wait and go once it's back ([D10](DECISIONS.md#d10), retired 2026-11-28) |
| Doc editing | Typing at once | Typing at once | Read first; **Edit** to type |
| Desktop shell offline cache | n/a today; the T4 spike checks it in the Mac and Windows web views | n/a | n/a |

### Gateway down

The gateway is the model router (LiteLLM on the home server). It holds the fallback order: the local
model (Ollama on the desktop) → connected providers that don't train → providers that may train (chat
only) → Claude ([D11](DECISIONS.md#d11), [providers help](docs/help/providers.md)).

| Case | Chat today | Tasks today |
|---|---|---|
| One model fails | The gateway moves to the next in the order. The reply's details say it came from a fallback | Same; the task keeps its one route |
| A provider rate-limits | Skipped for a minute; the call moves on | Same |
| Work chat, local model down | No cloud fallback by rule; the reply fails with **Try again** | Work tasks: n/a today |
| The whole gateway unreachable | The reply fails: "The model stopped responding. Try again, and it will use its fallback if it's still down." **Gap:** there is no fallback when the gateway itself is down, so the line misleads | The task ends **Failed** with a general outcome line; **New task from this one** retries. **Gap:** no gateway-down state; queued tasks still start and fail |
| Every route fails | Same as unreachable | Same |
| No gateway configured | "Connect a model." Send is off | "Tasks aren't set up on this server." |

**Should be (T1):** one **Models unavailable** state for chat and tasks: chat shows it once above the
box with **Try again**; tasks wait (**Waiting**) instead of starting and failing.

### Mac off

Synapse runs on the Mac. When the Mac is off or asleep, remote context (`/v1/context`, the workspace
files picked for a task) can't be fetched. Tasks still run, without context.

| When | What the person sees |
|---|---|
| Today | The task's context chip shows a cloud-offline icon. Its label: "No workspace context." Opened, it adds one line. Nothing else changes. Chat has no workspace context at all, so chat shows nothing |
| Synapse locked (today) | A lock icon on the same chip |
| T2, built-in lite workspace | No change: the lite workspace runs on the server, so the Mac doesn't matter |
| T2, Synapse provider | One line on the answer or task: "Without project notes." The worker chip shows the Mac as asleep (T5). No explanation on screen |
| T5, a worker on the Mac | The worker shows **Waiting** with "computer asleep". "Keep going on the home server?" is offered (E.4) |

**Gap today:** the chip's opened line explains the reason ("Synapse didn't answer…"). Sean's rule
says state and action only. T2 should cut it to the state line.

### Yjs blocked

Live docs run on Yjs (shared-editing data) synced through Hocuspocus (the doc sync server). The agent
features wait on Yjs 14 stable.

| Case | What docs show |
|---|---|
| Waiting on Yjs 14 (today) | Agents can't edit docs, suggest edits, or answer in comments. No button offers it. Paused items: [w2-05](IMPLEMENTATION_PLAN.md#w2-05), [w3-01](IMPLEMENTATION_PLAN.md#w3-01), [w3-02](IMPLEMENTATION_PLAN.md#w3-02), [w3-04](IMPLEMENTATION_PLAN.md#w3-04), [w5-03](IMPLEMENTATION_PLAN.md#w5-03). The offline copy of docs is paused too |
| Sync server unreachable on open | "Opening" placeholder stays. **Gap:** no time limit, no **Try again**, no read-only copy |
| Sync server drops while open | "Reconnecting // edits sync when it's back". Typing and comments go on locally and sync on return |
| Doc deleted or sign-in refused | "This doc isn't here any more." |

**Should be:** while the sync server is down, a doc opens **read-only** from its last saved text with
one line, "Can't edit right now", and **Try again** (T4 spike, offline cache). Agent edits, when they
arrive, pause in the same state and show **Waiting** on the task.

### Other states

- **Saved / synced**: chats save on send; docs save as you type. No "Saved" mark today (docs show
  "edited <time>").
- **Validation error**: task form fields (repo must be `https` with no login; budget $0–10; plan 1–30
  steps); provider keys refused stay in the box with the reason.
- **Spend**: **Near cap**; at cap, "Paused: today's spend cap is reached. It resets at midnight UTC."
- **Sign-in expired**: one banner on every screen.
- **Stopping**: a task says Stopping until its run has really ended.
- **Held**: a task paused by the monitor or a game on the desktop goes on by itself, or with **Go on**.
- **Artifact host missing**: HTML shows as code only. **Gap:** an artifact host that is set but down
  leaves an empty frame with no error.
- **Every sandbox in use**: the task's steps say it starts when one is free (two run at once by default).
- **Unread, snoozed, computer asleep** (T1, T5): marks beside the state, never in place of it.
