# Implementation plan — Warpcore

**This file is the source of truth for Warpcore's work.** Everything else is a view of it: the
vault [checklist](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md),
the [tracker artifact](https://claude.ai/artifact/8VqJkK2kqY6xQkntkwF4tJ) and Linear project
P-SEA-2 ("Warpcore", team SEA). When they disagree, this file wins, and the view gets fixed.

- Imported phases (INF, W0–W7, MON) keep their checklist ids. Each row has the old anchor
  (for example `#w4-05`), so old links land here once the checklist points here (T0.4).
- **The checklist is stale.** Its snapshot is from 2026-11-05. Item states below come from the code
  on `main` and the [code inventory](docs/research/2026-11-21-agent-surfaces/reports/warpcore-today.md)
  of 2026-11-21. A note under each phase says where the two disagree.
- State words in item rows: **built** (in the code, with tests), **built, not wired** (code exists,
  nothing calls it), **planned**, **paused (Yjs 14)** (waits for Yjs 14 to be stable).
- A phase's status comes from its exit tests (below): all passed means finished, some passed means
  active, none means planned.
- The new stage (T0–T7) comes from the
  [agent-surfaces teardown](docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#j-roadmap)
  and decisions [D14](DECISIONS.md#d14), [D15](DECISIONS.md#d15) and [D16](DECISIONS.md#d16). [D38](DECISIONS.md#d38) changed
  T5 and T6 on 2026-12-31 and added TM.
- The checklist's decisions dec-01 to dec-09 are rows in [DECISIONS.md](DECISIONS.md) (D4–D11 name
  their `dec-` ids). <a id="dec-01"></a><a id="dec-02"></a><a id="dec-03"></a><a id="dec-04"></a><a id="dec-05"></a><a id="dec-06"></a><a id="dec-07"></a><a id="dec-08"></a><a id="dec-09"></a>
- "Synapse L8.2" and similar ids point at Synapse's own plan (its `STAGE-L.md`).

## Project rule

- Work one phase at a time.
- Before writing code for a phase, list its assumptions and the files it will touch.
- Two phases may run side by side only when their **Depends on** cells allow it.
- Run `pnpm check` before every commit (see [AGENTS.md](AGENTS.md)).

## Done means (every phase)

1. Every exit test for the phase has passed, and its row says when and links the evidence.
2. The threat review ([THREATS.md](THREATS.md)) covers what the phase changed.
3. The docs match the build: help docs, [APP_FLOW.md](APP_FLOW.md), [TESTING.md](TESTING.md) and this file.
4. When a phase touches production, its lines in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) are updated.

## Exit tests

A test that has passed says "passed", its date and its evidence. "Built, not proven live" stays open.

| # | Test | Phase |
|---|---|---|
| <a id="infx1"></a>INFX1 | Fallback ([inf-07](#inf-07)): with the desktop model server stopped, `code-deep` answers from a fallback in under 10 s. Measured by the gateway log's time and fallback count. passed 2026-11-05 (3.8 s, one fallback, no retries; vault history 2026-11-05 "Fallback") | INF |
| <a id="infx2"></a>INFX2 | Idle unload ([inf-03](#inf-03)): 10 minutes after the last request, the model runner has exited. Measured by Ollama's `/api/ps`. passed 2026-11-05 (`/api/ps` empty, checked with Factorio running; vault history 2026-11-05) | INF |
| <a id="infx3"></a>INFX3 | Game watcher ([inf-09](#inf-09)): starting a game from any launcher switches to gaming mode within 45 s. Measured by the Home Assistant sensor's change time against the game's start time, on 3 launchers | INF |
| <a id="infx4"></a>INFX4 | CPU lane ([inf-11](#inf-11)): frame times are measured with and without the lane on 3 games, and the lane's cost is written down per game. Measured by frame-time captures | INF |
| <a id="w0x1"></a>W0X1 | Sign-in ([w0-04](#w0-04)): the API answers 401 with no token or a forged one, and the app is not reachable on the LAN. passed 2026-11-03 (`1fc2689`; `10.42.1.162:8090` refuses; vault history 2026-11-03 "LAN route closed") | W0 |
| <a id="w0x2"></a>W0X2 | Reboot ([w0-05](#w0-05)): after a real server reboot, the stack is back with no manual step. passed 2026-11-03 (all three containers back about 3 minutes after boot; vault history 2026-11-03 "Reboot test") | W0 |
| <a id="w0x3"></a>W0X3 | CI gates ([w0-06](#w0-06)): each gate fails on a planted violation. passed 2026-11-03 (`b18dcf9`; vault history 2026-11-03 "CI gates") | W0 |
| <a id="w1x1"></a>W1X1 | Coming back ([w1-06](#w1-06)): a conversation started on the desktop appears on the iPhone on return, with no force close. passed 2026-11-05 (`f723207`; checklist w1-06) | W1 |
| <a id="w1x2"></a>W1X2 | Resumable streaming ([w1-02](#w1-02)): a reply survives a dropped connection through Cloudflare and picks up by event id. passed 2026-11-05 (`d120c44`; browser test through Cloudflare) | W1 |
| <a id="w2x1"></a>W2X1 | Sync through Access ([w2-01](#w2-01)): a signed-in canvas reaches the server with its state and text. Measured by the server's `docs` row. passed 2026-11-06 (row at 19:17 UTC; vault history 2026-11-06 "W2: Library") | W2 |
| <a id="w2x2"></a>W2X2 | Two devices ([w2-06](#w2-06)): two devices edit one doc live without conflicts. passed 2026-11-06 (iPhone and Windows sockets on one canvas, state 418 to 1026 bytes, no API errors; CI's two-browser test in `apps/web/e2e/canvas.e2e.ts`) | W2 |
| <a id="w2x3"></a>W2X3 | Comments on a real device ([w2-04](#w2-04)): a comment made on a phone shows in the server's row (`docs.state` grows) | W2 |
| <a id="w2x4"></a>W2X4 | Suggestion layer ([w2-05](#w2-05)): a suggestion on a real doc is shown, accepted and rejected on two devices. Waits for Yjs 14 | W2 |
| <a id="w3x1"></a>W3X1 | Quoting ([w3-03](#w3-03)): instructions inside quoted content are shown, not followed, for every case in the injection fixtures. Measured by `apps/api/src/prompt/quote.test.ts` in `pnpm check`. passed 2026-11-07 (`2c3f70a`, `apps/api/src/prompt/injection-fixtures.ts`) | W3 |
| <a id="w3x2"></a>W3X2 | Agent comment loop ([w3-01](#w3-01)): mentioning an agent in a comment gets a reply in the same thread within 60 s. Waits for Yjs 14 | W3 |
| <a id="w3x3"></a>W3X3 | Suggestion marks ([w3-02](#w3-02)): a mark moves through proposed, accepted, rejected and stale on two devices with no lost text. Waits for Yjs 14 | W3 |
| <a id="w4x1"></a>W4X1 | Sandbox ([w4-04](#w4-04)): the self-test boots real VMs and its 18 checks pass in CI and on Unraid, hostile guests included. passed 2026-11-06 (`d082138`; vault history 2026-11-06 "W4: sandbox per task") | W4 |
| <a id="w4x2"></a>W4X2 | A real task ([w4-02](#w4-02)): on Unraid, a task reaches a proposal, asks a question, pauses, resumes in a new sandbox, hits its spend cap and cancels. Measured by `engine-check.ts`. passed 2026-11-07 (`d2678eb`, `93d80d0`; all 18 checks, $0.007; SESSION-STATE 2026-11-07 "W4: Claude Code adapter") | W4 |
| <a id="w4x3"></a>W4X3 | Apply ([w4-06](#w4-06)): an approved diff lands from the app on the live server, as a push for personal-solo repos and as a branch and PR for others. Measured by the repo's history and `tasks.result_url`. Needs the GitHub write token | W4 |
| <a id="w4x4"></a>W4X4 | The v1 bar ([w4-07](#w4-07)): "Warpcore is where you start the day". On 5 workdays in a row, Sean's first action of the day happens in Warpcore, under 60 s after opening it. Measured by Sean's log | W4 |
| <a id="w5x1"></a>W5X1 | Isolation in CI ([w5-01](#w5-01)): a page in the artifact host can't read the app's cookies or storage or call its API. Measured by `apps/web/e2e/artifacts.e2e.ts`. passed 2026-11-07 (`fe0e72a`, `73c9e8a`) | W5 |
| <a id="w5x2"></a>W5X2 | Tokens ([w5-02](#w5-02)): an artifact shows the app's theme in light and dark. Measured by the per-theme cases in `apps/web/e2e/artifacts.e2e.ts`. passed 2026-11-07 (`fe0e72a`, `apps/web/src/artifacts/theme-snapshot.ts`) | W5 |
| <a id="w5x3"></a>W5X3 | Isolation live ([w5-01](#w5-01)): the same leak check, run against the real artifact hostname, counts 0 leaks. Needs the hostname (`deploy/artifacts-hostname.md`) | W5 |
| <a id="w5x4"></a>W5X4 | Diagrams ([w5-03](#w5-03)): a diagram label edited in place keeps its comments after a redraw. Waits for Yjs 14 | W5 |
| <a id="w6x1"></a>W6X1 | Workspace context ([w6-01](#w6-01)): a task carries Synapse's context without pasting, shown on its context chip. passed 2026-11-08 (`988b103`, deployed in `b50a971`; SESSION-STATE 2026-11-08 "Remote context (w6-01) went live") | W6 |
| <a id="w6x2"></a>W6X2 | Runner states ([w6-02](#w6-02)): during a real game, a running task pauses or moves, the task pane shows it, and it resumes when the game exits. Needs inf-09's live details | W6 |
| <a id="w6x3"></a>W6X3 | Monitor banner ([w6-03](#w6-03)): a real finding shows the banner, and triage opens Claude Desktop with the prompt filled in. Measured by `monitor_issues.triage_opened_at` on the server | W6 |
| <a id="w7x1"></a>W7X1 | Restore drill ([w7-01](#w7-01)): `deploy/backup/drill.sh` restores the newest server backup, and the counts and samples for sessions, docs, tasks, messages and task events match. CI's seeded drill (`ci-drill.sh`) is built; a drill on the server's own backup is not recorded | W7 |
| <a id="w7x2"></a>W7X2 | Offline reads ([w7-02](#w7-02)): on a real iPhone in airplane mode, the 20 most recent conversations open, read-only. `apps/web/e2e/offline.e2e.ts` covers it in CI; no real device yet | W7 |
| <a id="w7x3"></a>W7X3 | Phone performance ([w7-03](#w7-03)): every page stays inside `apps/web/perf-budgets.json` for a mid-range phone, checked on each pull request. passed 2026-11-07 (`3f05ad2`, `0bc4153` set from CI's first measurement; ratchets since, e.g. `bd904a7`) | W7 |
| <a id="w7x4"></a>W7X4 | Keyboard and screen reader ([w7-04](#w7-04)): every core flow works with the keyboard alone and with VoiceOver on a real device. The keyboard half is in CI (`b159582`, `apps/web/e2e/keyboard.e2e.ts`); a real screen reader is unchecked | W7 |
| <a id="w7x5"></a>W7X5 | iPad: chat, docs and tasks work on a real iPad, in both orientations, with a real drag on ResizablePanes. Never tried (SESSION-STATE known gaps) | W7 |
| <a id="monx1"></a>MONX1 | Classifier ([mon-1](#mon-1)): the rules-only classifier flags every planted case. Measured by `apps/monitor/src/classify.test.ts` in `pnpm check`. passed 2026-11-07 (`1f883bf`) | MON |
| <a id="monx2"></a>MONX2 | Daily digest ([mon-1](#mon-1)): a digest is written for a real day. Measured by a `monitor_digests` row on the server | MON |
| <a id="monx3"></a>MONX3 | Holds ([mon-3](#mon-3)): a real finding pauses a running task, and Go on releases it. Measured by `monitor_holds` rows. Needs Sean's keys and connections | MON |
| <a id="monx4"></a>MONX4 | Review on both partitions ([mon-4](#mon-4)): a work conversation is reviewed with its text sealed, and a personal one in the clear. Measured by `monitor_work_reviews` and `monitor_reviews` rows | MON |
| <a id="tx1"></a>TX1 | Source: with `phase_pattern` wired, `gate --ratchet` reports 0 new FAILs and every phase has at least one exit test. The `trd` role points at `docs/plan/TRD.md`. Measured by the checker's output in the T0 commit | T0 |
| <a id="tx2"></a>TX2 | Threat review: THREATS.md exists and names an owner and a check for each new surface in T1–T7 (desktop shell, coordinator, relay, Linear app token, lite workspace, pairing). Measured by PR-SEC-09 ticked with evidence | T0 |
| <a id="tx3"></a>TX3 | Views: the vault checklist, the tracker and Linear P-SEA-2 each point here, and a spot check of 10 items finds no state that differs. Measured by the spot-check list in the T0 commit | T0 |
| <a id="tx4"></a>TX4 | Words: every A.1 user word is in the glossary, and a search of `apps/web` strings finds no mechanism word ("session", "lease", "baton", "claim") outside Details. Measured by a lint in `pnpm check`. passed 2026-11-21: all 21 A.1 terms are in [glossary.ts](packages/contracts/src/glossary.ts) with their meanings and the newcomer words; [scripts/lint-words.mjs](scripts/lint-words.mjs) finds none of the 14 system words in on-screen text outside `data-details`, in `pnpm check` and CI (its self-test catches a planted one). Limit: it reads JSX text and sentence-shaped strings that start with a capital letter | T0 |
| <a id="tx31"></a>TX31 | Routes (TS1): a test lists every API route and fails when one skips Access without being on the allowed list. Measured by planting an unlisted open route and seeing the test fail. passed 2026-11-21 ([route-inventory.test.ts](apps/api/src/route-inventory.test.ts) against the table in [route-inventory.ts](apps/api/src/route-inventory.ts): 73 routes, one open; a planted `GET /api/planted` failed "lists exactly the routes the app registers") | T0 |
| <a id="tx32"></a>TX32 | Owner checks (TS2): a second signed-in identity gets 403 on `PUT /api/spend/caps` and on task approve, reject, start and stop for a task it doesn't own. Measured by API tests. passed 2026-11-21: a signed-in non-owner gets 403 on `PUT /api/spend/caps`, task approve and every provider change, and 404 on the updates routes ([route-inventory.test.ts](apps/api/src/route-inventory.test.ts) › owner routes). For another viewer's task, start, stop and the rest answer 404, not 403, so they don't reveal that the task exists ([tasks.test.ts](apps/api/src/tasks/tasks.test.ts), "bob") | T0 |
| <a id="tx33"></a>TX33 | Quoted inputs (TS19): every fixture for handoff packets, Linear text, linked-project requests and brain notes is shown as data and never followed. Measured by the fixture suite in `pnpm check`. passed 2026-11-21: 8 fixtures (two per input) each stay inside one envelope named by `QUOTED_SOURCES`, are flagged and still shown, and an ordinary sample of each input passes with no note ([quote.ts](apps/api/src/prompt/quote.ts), [injection-fixtures.ts](apps/api/src/prompt/injection-fixtures.ts), [quote.test.ts](apps/api/src/prompt/quote.test.ts)). As with PR-AI-02, this proves the envelope, not whether a model obeys text inside it. T1, T2, T3 and T7 must quote these inputs with their `QUOTED_SOURCES` name | T0 |
| <a id="tx34"></a>TX34 | Canary (TS8): planted canary secrets are found by the search in the database, logs, web bundle and environment dumps, and real runs find 0 real secrets there. Open. Built 2026-11-21, first slice: every secret setting is listed in [secret-settings.ts](apps/api/src/secret-settings.ts) and a test fails on an unlisted one; a planted canary stays out of config errors, replies and log lines ([canary-secrets.test.ts](apps/api/src/canary-secrets.test.ts); a planted leak in the error log made it fail); the built web bundle names no secret setting and holds no key shape ([scripts/canary-bundle.mjs](scripts/canary-bundle.mjs), in `pnpm check` and CI). Still to do: database rows and environment dumps | T0 |
| <a id="tx5"></a>TX5 | Deleting a conversation no longer deletes a task. Measured by an API test that deletes a conversation holding a project task, and by the same check on the server after migration `0017`. Open: the API half passed 2026-11-21 ([projects.test.ts](apps/api/src/projects/projects.test.ts) › "keeps a task when its conversation is deleted"; the migration's back-fill is tested on old-shaped data in the same file). The server half waits for the deploy that carries `0017` | T1 |
| <a id="tx6"></a>TX6 | Every task row on the Board shows an icon, a headline and a needs-you line. Measured by a browser test at four layouts in both themes: 0 rows missing any of the three, axe clean | T1 |
| <a id="tx7"></a>TX7 | A project-flavoured conversation offers the right project once. On 20 fixture conversations (10 project, 10 not): the right project is offered on at least 9 of 10, never twice, never on an unrelated one, never across the work/personal line. The moved conversation opens on the project's "Brought in" message, and Undo within 10 s puts it back. Built 2026-11-21: on TX7's 20 fixture conversations the right project is offered on 10 of 10 and nothing on the other 10 ([correlate.test.ts](apps/api/src/projects/correlate.test.ts)); never across the work/personal line, once per project, the move lands as one quoted "Brought in" message, and Undo inside 10 s puts it back ([continue.test.ts](apps/api/src/projects/continue.test.ts)). Open until it's seen on the live server | T1 |
| <a id="tx38"></a>TX38 | Project-first, as drawn: the app opens on Home; the sidebar has no top tabs or icon rail; every project page lists its threads with the project chat first; every task row names its project; the right panel opens and closes with Cmd+. and remembers its state per project; 0 interface strings use mono, "//" or zero-padding. Measured by a browser test at four layouts in both themes, axe clean, and by Sean's QA on the Mac | T1 |
| <a id="tx8"></a>TX8 | Long chats and outcomes (D13): a conversation past 80% of its window gets a summary instead of silently losing turns (compactor test CP-f), and in `task-check` a task that ends on prose alone, with no diff and no question, ends as Needs you. Open: built 2026-11-21. The outcome half passes: a run that ends on words alone waits on the person with its result, and Mark done ends it ([tasks.test.ts](apps/api/src/tasks/tasks.test.ts)). The compactor half passes CP-a, CP-b, CP-c and CP-e ([compactor.test.ts](apps/api/src/sessions/compactor.test.ts)): past 85% a summary stands in, and nothing is deleted. CP-f ran on local models on 2026-11-22 ([results](docs/research/2026-11-22-cp-f.md)): the server's `general` model keeps 20 of 20 details with thinking off and summarises in 13 s; with thinking on it passes the 30 s limit, so no summary is written. Summaries and chat titles now ask for no thinking (`reasoning_effort: "none"`), which LiteLLM passes on to Ollama and to the Haiku fallback; checked on a local LiteLLM 1.110.2. Open: one summary on the live server | T1 |
| <a id="tx9"></a>TX9 | A workspace question shows at least one checkable source: on 20 workspace questions, at least 18 answers carry a source chip that opens the cited lines. Measured with the lite provider and with Synapse | T2 |
| <a id="tx10"></a>TX10 | Without Synapse: on a fresh install with Synapse absent, a newcomer makes a project, saves a note and gets an answer citing it in the first session. Measured by a browser test with no Synapse running | T2 |
| <a id="tx11"></a>TX11 | Scope and contract: 20 scoped questions return 0 sources from outside the scope, and the lite, Synapse and "your own" example providers all pass one brain contract suite. Open: the suite is built ([brain.ts](packages/contracts/src/brain.ts) `BRAIN_CONTRACT`) and the reference provider passes it, scope check included ([memory.test.ts](apps/api/src/brain/memory.test.ts)); the three real providers wait on [K5](ASKS.md#k5), Synapse L8.2–L8.5 and the TRD open question | T2 |
| <a id="tx12"></a>TX12 | "What the project knows": a proposed note goes through See diff, Accept and Undo, and the note's version matches each step. Measured with the Synapse provider after Synapse L8.5 | T2 |
| <a id="tx35"></a>TX35 | "As of" (TS24): every context answer shows an "as of" time, and a note changed after that time is marked stale. Measured with both providers | T2 |
| <a id="tx13"></a>TX13 | A task's Linear status follows Warpcore within a minute: over 50 state changes, at least 99% show in Linear within 60 s. Measured by Warpcore's event times against the Linear issue history | T3 |
| <a id="tx14"></a>TX14 | No hand edits: over one week of real tasks, Sean edits a Linear status by hand 0 times, and each Warpcore state maps to one SEA `Agent` status | T3 |
| <a id="tx15"></a>TX15 | Monitor drafts: 0 Linear issues are filed without Sean's approval record, and each filed issue sets `monitor_issues.linear_id` | T3 |
| <a id="tx16"></a>TX16 | The Linear app token is never readable in Warpcore's database, environment or logs. Beside Synapse it stays in sy-access and every call goes through `linear-sy`. Alone (G3, Synapse tray design 2026-11-28), Warpcore keeps its own sign-in sealed with SOURCES_KEY, and makes the same five fixed calls with the same guards | T3 |
| <a id="tx17"></a>TX17 | Shell spike: in the Tauri shell on Mac (WKWebView) and Windows (WebView2), doc editing, live sync with a phone, the artifact host's leak check (0 leaks) and the offline cache all behave as in a browser. Measured on CI runners and by hand on the Mac, never by browser tests on Sean's Windows PC | T4 |
| <a id="tx18"></a>TX18 | The Monday list shows all three computers: the Workers view lists local Claude Code, Codex and Cursor sessions from the Personal MBP, the Enterprise PC and the Unraid server, named by E.1, and the first useful action takes under 60 s from opening | T4 |
| <a id="tx19"></a>TX19 | Ask hotkey: the median time from hotkey to answer is under 10 s over 20 tries. Measured by the shell's own timing log | T4 |
| <a id="tx20"></a>TX20 | Desktop readiness: before anyone else installs, PR-DSK-01 to PR-DSK-03 are ticked with evidence (signed and notarized installers, updates that check signatures, a clean install, upgrade and uninstall on Mac and Windows) | T4 |
| <a id="tx37"></a>TX37 | Permission modes hold on every agent: for each of Claude Code and Codex, a planted task in each mode (Plan only, Ask each step, Auto, Hands-off) asks exactly where its mode says and nowhere else, over 5 runs per mode; an agent that can't enforce a mode runs in the next stricter one and the task says so. Measured by a `task-check` case per agent and mode | TP |
| <a id="tx21"></a>TX21 | Dropped 2026-12-31 ([D38](DECISIONS.md#d38)): a planted clash is stopped before the second write. There is no lock table. Each job works in its own copy of the repo | T5 |
| <a id="tx22"></a>TX22 | Dropped 2026-12-31 ([D38](DECISIONS.md#d38)): context claims. Nothing holds a context item | T5 |
| <a id="tx23"></a>TX23 | Dropped 2026-12-31 ([D38](DECISIONS.md#d38)): one coordinator writes claims per computer. Warpcore writes no claims | T5 |
| <a id="tx36"></a>TX36 | Where work runs (TS5): work that comes from the phone, Linear or a linked project never starts on a desktop. Answering a question from work already running there is allowed, and changes nothing about where it runs. Measured by a test with one planted request of each kind | T5 |
| <a id="tx24"></a>TX24 | Face ID before a risky approval ([T6.8](#t6-8)): on the iPhone, a push, merge or purchase goes through only after Face ID. The server refuses the same approval without it, in 10 planted tries, a relayed "yes" among them | T6 |
| <a id="tx25"></a>TX25 | Two kinds of push: Needs you reaches the iPhone within 10 s of the change, Worth telling you obeys the per-project switch, nothing is pushed while Sean is active at a desk, and the badge equals the Needs-you count | T6 |
| <a id="tx26"></a>TX26 | Dropped 2026-12-31 ([D38](DECISIONS.md#d38)): pairing a phone. The phone signs in to the Warpcore server. Its offline half ended with [D10](DECISIONS.md#d10) | T6 |
| <a id="tx27"></a>TX27 | Move from Synapse: Sean approves one job running on the Mac from the iPhone, through Warpcore. Only then does Synapse turn off its phone app, pairing, relay and recovery kit | T6 |
| <a id="tx39"></a>TX39 | Work on a computer, on the phone ([T6.7](#t6-7)): a question from a job running on the Mac shows on the phone, and the answer reaches that job | T6 |
| <a id="tx40"></a>TX40 | A repo job asks another project ([T5.8](#t5-8)): the answer comes back to the job that asked, and the job goes on with it | T5 |
| <a id="tx41"></a>TX41 | The pick ([T5.9](#t5-9)): for one real job, Warpcore picks the agent and model, shows what it picked and why, and the person can change it | T5 |
| <a id="tx28"></a>TX28 | Requests across a link: of 10 requests from Warpcore to Unicron, at least 8 come back as a delivery card without opening Unicron's project chat | T7 |
| <a id="tx29"></a>TX29 | No bleed: a private note planted in project B never shows as a source in project A over 20 questions; only briefs, deliveries and public notes cross by default | T7 |
| <a id="tx30"></a>TX30 | Every crossing shows in the log, and every linked answer names its source project. Measured by comparing the log with the requests made | T7 |

## Phases

### INF · Infrastructure

Depends on: nothing; it comes first.

Deliverable: Tailscale, local models, the LiteLLM gateway with caps and fallbacks, and the gaming handoff on Sean's machines.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="inf-01"></a>inf-01 | Tailscale on Unraid, desktop, Mac, iPhone, iPad — built | — | — |
| <a id="inf-02"></a>inf-02 | Local model server on the desktop (Ollama, `deploy/desktop/start-ollama.ps1`) — built | inf-01 | — |
| <a id="inf-03"></a>inf-03 | Idle unload verified — built | inf-02 | — |
| <a id="inf-04"></a>inf-04 | LiteLLM and Postgres on Unraid (`785dce3`) — built | inf-01 | — |
| <a id="inf-05"></a>inf-05 | Model tiers and task aliases from workspace JSON — built | inf-04 | — |
| <a id="inf-06"></a>inf-06 | Spend caps per key and per alias, with the cap setting and the per-task cap (`82cab5f`, `403ca31`, `apps/api/src/spend-caps.ts`) — built | inf-04 | — |
| <a id="inf-07"></a>inf-07 | Fallback test — built | inf-05 | — |
| <a id="inf-08"></a>inf-08 | Claude Code and Codex gateway and direct profiles (`f0914a5`, `apps/profiles`) — built | inf-04 | — |
| <a id="inf-09"></a>inf-09 | Game watcher and Home Assistant sensor (`8f1ed63`, `apps/gamewatch`) — built; live needs Sean's Home Assistant details | inf-02 | — |
| <a id="inf-10"></a>inf-10 | Runner checkpoints and policies: pause, move, resume on game exit (`65dc3eb`, `apps/api/src/tasks/gaming.ts`) — built; live needs inf-09 | inf-09, w4-02 | — |
| <a id="inf-11"></a>inf-11 | Gaming mode: a CPU lane on spare cores, an optional small GPU lane — planned | inf-09 | 5 |
| <a id="inf-12"></a>inf-12 | Per-game profiles with recommended lanes (NVML measurements) — planned | inf-11 | 4 |
| <a id="inf-13"></a>inf-13 | Free and bring-your-own model providers (`6758234`) — built | inf-04 | — |
| <a id="inf-14"></a>inf-14 | Warpcore owns the providers list, `deploy/gateway/providers.json` (`1f79d9a`) — built | inf-13 | — |

Note: the checklist leaves inf-06, inf-08, inf-09 and inf-10 open, but the code has them. inf-13 and inf-14 are not in the checklist at all; their ids come from commit subjects and the tracker.

### W0 · Foundations

Depends on: inf-01 (Tailscale).

Deliverable: the repo, the Unicron shell, Cloudflare Access on every hostname, the Unraid deploy and the CI gates.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w0-01"></a>w0-01 | Create snds/warpcore with the pnpm workspace layout (`733570f`, SEA-42) — built | — | — |
| <a id="w0-02"></a>w0-02 | Consume Unicron from release tarballs (SEA-42) — built | w0-01 | — |
| <a id="w0-03"></a>w0-03 | App shell with four breakpoint layouts (SEA-42) — built | w0-02 | — |
| <a id="w0-04"></a>w0-04 | Cloudflare Access on every hostname (`1fc2689`, SEA-42) — built | w0-05 | — |
| <a id="w0-05"></a>w0-05 | Deploy the stack on Unraid (SEA-42) — built | w0-01 | — |
| <a id="w0-06"></a>w0-06 | CI gates (`b18dcf9`, SEA-42) — built | w0-01 | — |

### W1 · Conversation

Depends on: W0.

Deliverable: conversations stored in Postgres with resumable streaming, on every device, reload-safe.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w1-01"></a>w1-01 | Sessions and messages in Postgres (`9f7a42e`, SEA-43) — built | w0-05 | — |
| <a id="w1-02"></a>w1-02 | Resumable streaming (`d120c44`, SEA-43) — built | w1-01, inf-04 | — |
| <a id="w1-03"></a>w1-03 | Chat components (`7ec0dbb`, SEA-43) — built | w1-02 | — |
| <a id="w1-04"></a>w1-04 | Promote Popover, Select and ResizablePanes to Unicron (`df7a8f8`, SEA-43) — built | w0-02 | — |
| <a id="w1-05"></a>w1-05 | Installable web app on iPhone and iPad (`9b66ea0`, SEA-43) — built; iPad untried (see W7X5) | w0-03 | — |
| <a id="w1-06"></a>w1-06 | Exit check: a conversation follows you between devices (`f723207`, SEA-43) — built | w1-03, w1-05 | — |
| <a id="w1-07"></a>w1-07 | Reload-safe state (`0c7a864`, SEA-43) — built | w1-03 | — |
| <a id="w1-08"></a>w1-08 | Model providers setting (`2cd7a06`, SEA-43) — built | inf-04 | — |

### W2 · Canvas and live docs

Depends on: W1.

Deliverable: live docs that belong to a conversation, edited on several devices at once.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w2-01"></a>w2-01 | Sync server with Postgres persistence; the auth hook checks the Access identity (`99bedb4`, SEA-44) — built | w1-01 | — |
| <a id="w2-02"></a>w2-02 | BlockNote on Unicron: menus and toolbars render with Unicron parts (SEA-44) — built | w0-02 | — |
| <a id="w2-03"></a>w2-03 | Tables, checklists and Mermaid diagrams (`86e1f34`, SEA-44) — built | w2-02 | — |
| <a id="w2-04"></a>w2-04 | CommentThread (`e5d5c5a`, `apps/web/src/canvas/comment-thread.tsx`, SEA-44) — built; a comment on a real device is unchecked | w2-01 | — |
| <a id="w2-05"></a>w2-05 | Suggestion-layer prototype on real docs (SEA-44) — paused (Yjs 14) | w2-01, Yjs 14 | 5 |
| <a id="w2-07"></a>w2-07 | A canvas belongs to a conversation (D7, SEA-44) — built; since T1.3 it belongs to a project ([D17](DECISIONS.md#d17)) and keeps a link to the conversation it was made in, which outlives the chat | w2-01 | — |
| <a id="w2-08"></a>w2-08 | Notes on a conversation (D7, SEA-44) — built | w2-07 | — |
| <a id="w2-09"></a>w2-09 | Library place (`ffa0724`, D7, SEA-44) — built | w2-07 | — |
| <a id="w2-06"></a>w2-06 | Exit check: two devices edit one doc live without conflicts (SEA-44) — built | w2-01 | — |

Note: the checklist agrees with the code here. Not handled today, and placed in T4 (T4.7, T4.8): docs have no offline copy (paused on Yjs 14, with w7-02's doc half) and no "Saved" mark, and a doc opened while the sync server is down stays "Opening".

### W3 · Agents in docs

Depends on: W2.

Deliverable: agents that comment and suggest inside docs, with quoted content kept as data.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w3-01"></a>w3-01 | Agent comment loop: mention an agent, it replies in the thread (SEA-45) — paused (Yjs 14) | w2-04, w2-05 | 4 |
| <a id="w3-02"></a>w3-02 | SuggestionMark with proposed, accepted, rejected, stale (SEA-45) — paused (Yjs 14) | w2-05 | 4 |
| <a id="w3-03"></a>w3-03 | Quoted-data envelope and injection fixtures (`2c3f70a`, `apps/api/src/prompt/quote.ts`, SEA-45) — built | — | — |
| <a id="w3-04"></a>w3-04 | Promote CommentThread and SuggestionMark to Unicron (SEA-45) — paused (Yjs 14) | w3-02 | 2 |

Note: the checklist leaves w3-03 open; the code has it with tests.

### W4 · Tasks and coding agents

Depends on: W1.

Deliverable: coding tasks started from the app, run in a disposable VM, reviewed and applied outside it.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w4-01"></a>w4-01 | EngineAdapter contract (`27227d2`, `packages/contracts/src/engine.ts`, SEA-46) — built | — | — |
| <a id="w4-02"></a>w4-02 | Claude Code adapter (`d2678eb`, `apps/api/src/engines/claude-code.ts`, SEA-46) — built | w4-01, w4-04 | — |
| <a id="w4-03"></a>w4-03 | Codex adapter, then OpenHands (`729ae63`, `d8848b3`; also Nanocoder, `c3b3f87`; SEA-46) — built, not wired: the runner always uses Claude Code and `tasks` has no `engine` column (T1.2 adds it) | w4-01 | 2 |
| <a id="w4-04"></a>w4-04 | Rootless sandbox per task: one repo, egress allowlist (`d082138`, `f2203a3`, `apps/sandbox`, SEA-46) — built | — | — |
| <a id="w4-05"></a>w4-05 | Task pane: DiffView, TerminalView, TaskCard, review before any diff lands (`0a8c5a8`, `04f3412`, SEA-46) — built | w4-02 | — |
| <a id="w4-06"></a>w4-06 | Repo profile resolution: branch and PR for others, push for personal-solo (`faf85cc`, `apps/api/src/tasks/apply.ts`, SEA-46) — built; live needs the GitHub write token | w4-05 | — |
| <a id="w4-08"></a>w4-08 | Tasks place across conversations (D7, `apps/web/src/tasks/tasks-place.tsx`, SEA-46) — built; since T1.5 its All view is the Board, grouped by attention | w4-05 | — |
| <a id="w4-07"></a>w4-07 | Exit check: the v1 bar, "Warpcore is where you start the day" (SEA-46) — planned | w4-06; then T1's Board and outcome rule | 5 |

Note: the checklist leaves w4-02 to w4-06 and w4-08 open; the code has them. D13 puts the task outcome rule (T1.7) before the v1 bar. Commit `b50a971` names a "w4-12"; w4-09 to w4-12 exist only in the tracker, not in the checklist, so they are not listed here.

### W5 · Artifacts and diagrams

Depends on: W1.

Deliverable: HTML artifacts from replies in a locked frame on their own hostname, themed like the app.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w5-01"></a>w5-01 | Artifact host on its own hostname, isolation test (`fe0e72a`, `apps/artifacts/server.mjs`, SEA-47) — built; live needs the hostname | — | 0.5 |
| <a id="w5-02"></a>w5-02 | ArtifactFrame passes Unicron tokens (`fe0e72a`, SEA-47) — built | w5-01 | — |
| <a id="w5-03"></a>w5-03 | DiagramBlock with stable label ids (SEA-47) — paused (Yjs 14) | w2-05 | 4 |

Note: the checklist leaves w5-01 and w5-02 open; the code has them. Not handled today, placed in T4.9: when the artifact host is down, the frame stays empty with no error.

### W6 · Synapse and monitor

Depends on: W4.

Deliverable: tasks that carry workspace context, show runner states and surface monitor findings.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w6-01"></a>w6-01 | Workspace context through Synapse, local socket and remote (`62c0d26`, `988b103`, `apps/api/src/workspace/context.ts`, SEA-48) — built | w4-02 | — |
| <a id="w6-02"></a>w6-02 | Context search without Synapse (G1, Synapse tray design 2026-11-28): a words search of the task's project Context folder, same budget and quoting as w6-01; Synapse wins when present; matching by meaning waits for the helper model (`apps/api/src/workspace/context-search.ts`) — built | w6-01 | — |
| <a id="w6-02"></a>w6-02 | Runner states in the task pane: pause, move, resume (`65dc3eb`, SEA-48) — built; live needs inf-09 | inf-10, w4-05 | — |
| <a id="w6-03"></a>w6-03 | Monitor banner and triage sessions (`899173d`, `apps/monitor/src/triage.ts`, SEA-48) — built | mon-3 | — |

Note: the checklist leaves all three open; the code has them.

### W7 · Hardening

Depends on: W1, W2, W4.

Deliverable: backups with a restore drill, offline reads, phone performance budgets and an accessibility pass.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="w7-01"></a>w7-01 | Backups and a restore drill (`fc7feff`, `deploy/backup/*`, SEA-49) — built; a drill on the server not recorded (PR-DAT-02) | w1-01 | 0.5 |
| <a id="w7-02"></a>w7-02 | Offline reads on the phone (`3ad015b`, `apps/web/src/chat/offline-store.ts`, SEA-49) — built for chats, and for notes (`apps/web/src/notes/offline-notes.ts`), which are plain files; the doc half paused (Yjs 14) | w1-07 | — |
| <a id="w7-03"></a>w7-03 | Performance budgets on the phone (`3f05ad2`, `apps/web/perf-budgets.json`, SEA-49) — built | — | — |
| <a id="w7-04"></a>w7-04 | Keyboard and screen reader audit of core flows (`b159582`, SEA-49) — built for the keyboard; a real screen reader unchecked | — | 1 |

Note: the checklist leaves all four open; the code has them. One-click updates (D12, `3baf446`) landed here too, outside the checklist.

### MON · Session monitor

Depends on: the gateway (inf-04).

Deliverable: a session monitor that classifies, files, holds and reviews, on both partitions.

| # | Item | Depends on | Days |
|---|---|---|---|
| <a id="mon-1"></a>mon-1 | M1 · Rules-only classifier and daily digest (`1f883bf`, SEA-38) — built | inf-04 | — |
| <a id="mon-2"></a>mon-2 | M2 · Clustering, issue ledger, review per session (`0c0305c`, SEA-39) — built | mon-1 | — |
| <a id="mon-3"></a>mon-3 | M3 · Pause injection, notices, triage sessions (`3fdb491`, SEA-40) — built; live needs Sean's keys and connections | mon-2 | — |
| <a id="mon-4"></a>mon-4 | M4 · Conversation review on both partitions (`b08da8a`, needs dec-01, SEA-41) — built; live needs keys | mon-3 | — |

Note: the checklist leaves all four open; the code has them.

### T0 · Stage start

Depends on: nothing; it opens the stage.

Deliverable: this plan as the source, a threat review, the TRD in the repo and one set of user words.

| # | Item | Depends on | Days |
|---|---|---|---|
| T0.1 | Stage start: this plan, the threat review ([THREATS.md](THREATS.md)), the tracker as a view | — | 1 |
| T0.2 | TRD exported to `docs/plan/TRD.md`; DOC-PACK's `trd` role points at it | T0.1 | 0.5 |
| T0.3 | The user-word glossary adopted (teardown A.1, K23), with a lint for mechanism words | T0.1 | 1 |
| T0.4 | The vault checklist, the tracker artifact and Linear P-SEA-2 turned into views of, or pointers to, this plan | T0.1 | 0.5 |
| T0.5 | A route-inventory test, plus the short list of routes allowed to skip Access (TS1). Blocks T1 and T3 | T0.1 | 1 |
| T0.6 | Extend w3-03's quoted-data envelope, with fixtures for the new inputs: handoff packets, Linear text, linked-project requests, brain notes (TS19). Blocks T1, T2, T3 and T7 | T0.1; w3-03 | 2 |
| T0.7 | A canary test that searches the database, logs, bundle and environment dumps for planted secrets (TS8). Blocks T3 | T0.1 | 1 |
| T0.8 | Scoped identity and owner checks: today `PUT /api/spend/caps` and the task approve, reject, start and stop routes check only that someone is signed in, not who (TS2). Blocks T4 and T6 | T0.5 | 2 |

### T1 · Projects as the root, and conversations

Depends on: T0.

Deliverable: projects hold tasks and docs, conversations live outside them, one state set drives a Board, and a conversation can continue in a project. Rescoped 2026-11-22 (Sean, on the tracker and the [design canvas](https://claude.ai/artifact/1WceFzYJgeibDy5mUxVvzd)): the app itself becomes project-first, in the calmer style of the 2026-11-22 [visual review](docs/research/2026-11-22-visual-review/README.md) (T1.9 to T1.17).

| # | Item | Depends on | Days |
|---|---|---|---|
| T1.1 | Phase start: assumptions and files for the chat-root rule change (C.2, decided as [D17](DECISIONS.md#d17)), listed before code: [T1-start.md](docs/plan/T1-start.md) | T0.1, T0.5, T0.6 | 0.5 |
| T1.2 | Migration `0017_projects`: `projects` (each with its folder under the user's Projects folder, [D17](DECISIONS.md#d17)), `project_links`, `sessions.kind`, a nullable `sessions.project_id`, `tasks.project_id` required, `tasks.engine`; back-fill from `project_tag`; contracts in `packages/contracts` | T1.1; Synapse L8.4 for stable home ids (a one-time read of today's homes works before it) | 3 |
| T1.3 | Conversations outside projects, auto-named (E.1); amends w2-07, w2-08, w2-09 and w4-08 | T1.2 | 2 |
| T1.4 | One state set (D.1) derived in the API, unread kept apart, attention groups, and a recap line after each task turn (E.2) | T1.2 | 3 |
| T1.5 | The Board place, grouped by attention: each row has an icon, a headline and a needs-you line | T1.4, T0.3 | 2 |
| T1.6 | Continue in project: correlation check, one suggestion per project, handoff packet to the project chat, auto-archive with a link back, 10 s Undo (B.3, K32) | T1.3, T1.5 | 4 |
| T1.7 | The D13 chat compactor, status block and task outcome rule | T1.2 | 3 |
| T1.8 | One "Models unavailable" state when the whole gateway is unreachable: chat stops promising a fallback that doesn't exist, and queued tasks wait instead of starting and failing (from APP_FLOW) | T1.4 | 1 |
| T1.9 | Unicron 1.2 first: a radius scale (4, 6, 8, 12, 16, round), a type scale, popover and dialog shadows, four surface layers, alpha lines and state fills, five status marks, the overline in the sans, and a right-panel mode for ResizablePane ([proposal](docs/research/2026-11-22-visual-review/design-system-proposal.md)) | T1.4 | 3 |
| T1.10 | Warpcore's theme on Unicron 1.2: the new surfaces, text and accent; mono only for code; no "//" and no zero-padded counts in the interface | T1.9 | 2 |
| T1.11 | One left sidebar: Home, Search, Board with its needs-you count, Projects (pinned, then most active), Conversations. The top tabs and the icon rail go. The app opens on Home | T1.10 | 2 |
| T1.12 | The project page: its threads beside the open one, the project chat first, then by state; helpers a task starts nest inside its thread | T1.11, T1.4 | 3 |
| T1.13 | One right panel: Overview, Files, Knowledge, PRs, Linked in a project; Changes, Files and Plan in a thread. Header toggle with a needs-you dot, Cmd+., resizable, open state and tab remembered per project. A sheet on the phone | T1.12 | 3 |
| T1.14 | Home: Needs you across projects, projects, recent conversations, and a composer | T1.11 | 1.5 |
| T1.15 | Every task row names its project; the Board's project chips (pinned and most active, the rest in a searchable menu); Continue in project lands on the project page | T1.12, T1.5, T1.6 | 1.5 |
| T1.16 | Knowledge: the project panel's tab replaces the separate notes page; proposed changes show on top | T1.13; T2.7 | 1 |
| T1.17 | The phone: a floating tab bar (Home, Board, Projects, Chats) with search as the trailing button; a project's tabs; in a thread, the message box at the bottom | T1.13 | 3 |

### T2 · Brain provider and the lightweight workspace

Depends on: T0, T1.

Deliverable: one brain interface with three providers (built-in lite, Synapse, your own), so Warpcore works with or without Synapse (D15, D16).

| # | Item | Depends on | Days |
|---|---|---|---|
| T2.1 | Phase start: the lite workspace is Synapse's blank workspace ([D18](DECISIONS.md#d18)); settle how your own system plugs in (TRD open question) by 2026-12-05. Written: [T2-start.md](docs/plan/T2-start.md); it found [K5](ASKS.md#k5), where the lite workspace's files live | T0.2, T0.6 | 0.5 |
| T2.2 | One brain interface in `packages/contracts` (context, notes, memory, item names, proposals), with one contract suite every provider passes | T2.1 | 2 |
| T2.3 | The built-in lite provider on Synapse's blank workspace ([D18](DECISIONS.md#d18)): project notes, memory, naming items the same way Synapse does | T2.2, T1.2 | 4 |
| T2.4 | The Synapse provider through Synapse's brain API v2: scoped context with line citations, home ids, proposals | T2.2; Synapse L8.2, L8.3, L8.4, L8.5 | 3 |
| T2.5 | "Your own" provider: a documented adapter shape and an example | T2.2 | 2 |
| T2.6 | Cited sources in conversations: chips open the cited lines; w3-03 quoting kept | T2.3, T1.3, T2.9 | 2 |
| T2.7 | The project-notes view, "What the project knows": See diff, Accept, Undo | T2.3, T2.4 | 3 |
| T2.8 | The context chip shows state and an action only, not a reason like "Synapse didn't answer…" (Sean's rule; from APP_FLOW) | T2.2 | 0.5 |
| T2.9 | Every context answer carries an "as of" time, so a stale note shows as stale (TS24) | T2.2; Synapse L8.3 | 1 |

### T3 · Linear mirror v1

Depends on: T1.

Deliverable: Warpcore posts each task's work to Linear as an agent app, and Linear's status follows Warpcore.

| # | Item | Depends on | Days |
|---|---|---|---|
| T3.1 | Phase start: check Linear's plan limits and rate limits (K19) | T0.1, T0.5, T0.6, T0.7 | 0.5 |
| T3.2 | Register Warpcore as a Linear agent app through `linear-sy`, with an app identity | T3.1; Synapse L8.11 (sy-access registration fix and app token) | 1 |
| T3.3 | Post agent sessions, activities, the plan and links for each task | T3.2, T1.4 | 3 |
| T3.4 | Map states to team SEA's Agent statuses (Todo, Working, Needs Input, Review, and the completed one) | T3.3, T1.4 | 1 |
| T3.5 | File monitor drafts only after Sean approves each; set `monitor_issues.linear_id` | T3.2; mon-3 | 1 |

### T4 · Desktop shell and Workers view

Depends on: T0, T1.

Deliverable: a Tauri shell around `apps/web` with the Ask hotkey and a read-only Workers view of local sessions, ready to install.

| # | Item | Depends on | Days |
|---|---|---|---|
| T4.1 | Spike: Tauri 2 around the built `apps/web`; check doc editing, Hocuspocus sockets, the artifact host's origin and the offline cache in WKWebView and WebView2 | T0.1 | 2 |
| T4.2 | The desktop shell: Access sign-in, window, tray | T4.1, T0.8 | 3 |
| T4.3 | The Ask hotkey | T4.2, T2.6 | 1 |
| T4.4 | A read-only Workers view of local Claude Code, Codex and Cursor sessions (Synapse's `coord_sessions`, `coord_family`). Not built, and Synapse removes that source with its Coordination page ([TM](#tm--moved-from-synapse)) | T4.2, T1.4 | 3 |
| T4.5 | Import, with suggested projects (E.5) | T4.4, T1.2; Synapse L8.4 | 2 |
| T4.6 | Desktop readiness: signing and notarizing, signed auto-update, OS permissions (PR-DSK-01 to PR-DSK-03) | T4.2 | 3 |
| T4.7 | A doc opened while the sync server is unreachable gets a time limit, Try again, and a read-only copy (from APP_FLOW; uses T4.1's offline-cache findings) | T4.1 | 1 |
| T4.8 | Docs get a "Saved" mark; a read-only offline copy of recent docs follows when Yjs 14 is stable (w7-02's doc half) | T4.7; w7-02 | 2 |
| T4.9 | When the artifact host is down, the frame shows an error with Try again instead of staying empty (from APP_FLOW) | w5-01 | 0.5 |

### TP · Permission modes

Depends on: T1, W4.

Deliverable: one set of permission modes that every agent follows, so a task asks you exactly as much as you chose. Asked for by Sean on the design canvas, 2026-11-22. It comes before T5, because a task on a desktop coordinator runs without a VM (T5.7), and then its mode is the only guard.

| # | Item | Depends on | Days |
|---|---|---|---|
| TP.1 | One permission model in `@warpcore/contracts`: four modes (Plan only, Ask each step, Auto, Hands-off), set at five levels (project, setup, agent, model, task); the strictest wins | T1.2 | 1 |
| TP.2 | Claude Code: its approval requests go to Warpcore through its permission prompt tool, instead of `--dangerously-skip-permissions` | TP.1; w4-02 | 3 |
| TP.3 | Codex: the modes map to its approval policy | TP.1 | 2 |
| TP.4 | Other agents (OpenHands, Nanocoder): record which modes each can enforce; drop to the next stricter one and say so on the task | TP.1 | 1 |
| TP.5 | Inline approvals in the thread, answered with 1, 2, 3, with the same verbs everywhere; a push to the phone when one waits (review change 11) | TP.2, TP.3; T6.3 for the push | 3 |
| TP.6 | Settings: the Permissions and Runs with pages as drawn on the canvas (modes, which mode a task gets, what Auto asks before, what each agent can enforce) | TP.1 | 2 |

Exit test: [TX37](#tx37).

### TH · Home, project panel and Automations

Depends on: T1, Unicron 2.1.5.

Deliverable: Home is one board of everything that needs you, a project's right panel holds its threads and context, and Automations runs small jobs on a schedule. Approved by Sean on the [design canvas](https://claude.ai/code/artifact/baaec897-c220-4d29-b7f5-52fcd4dad79f), 2026-11-25. Spec: [TH-start.md](docs/plan/TH-start.md).

| # | Item | Depends on | Days |
|---|---|---|---|
| TH.1 | Phase start: the spec, from the canvas ([TH-start.md](docs/plan/TH-start.md)) | — | 0.5 |
| TH.2 | One shared sidebar: Search, Home, Chats, Automations, Docs, Projects with + and "New project"; no Projects page | T1.2 | 1 |
| TH.3 | Projects get an icon, a colour, pin and unread; the icon picker, rename in place, the menu variants, and project Settings | TH.2 | 3 |
| TH.4 | Home: one board across projects, grouped by state, with Project and Kind filters; each row's action opens its thread or dialog | T1.5 | 2 |
| TH.5 | One header row; the project panel (Threads, Context, +) and chat panes (Overview, Terminal, Changes, Files, Browser), open or hidden, no rail | Unicron header-only panel | 4 |
| TH.6 | Automations: the list, New automation by type, a scheduler in the API; Reminder, Check-in, Scheduled task, Watch; first-run approval | T1.2; T6.3 for phone pushes | 5 |
| TH.7 | Chat picks the lightest fit: answer, connector, task, or automation; a reminder becomes a Reminder | TH.6 | 1 |
| TH.8 | Messages: hover bar, reactions (display only), reply with quote, selection reply, right-click menu, Copy as Markdown | Unicron emoji picker | 3 |
| TH.9 | Living replies: the "New" divider, the step line with a timer, folded steps; step events in the chat stream | — | 2 |
| TH.10 | Coordinator chat: thread links above and below messages, the "N threads" menu, the working dots. The links, their status, threads started from a project's chat, and hearing back are built (`apps/api/src/sessions/threads.ts`), and so is a question answered from its thread, its project's chat, or Home (`ask_person`); the menu is left | T5 | 2 |
| TH.11 | The artifact dialog: the artifact large with its thread beside it; the compact review card opens it | w5-01 | 2 |
| TH.12 | Notices never move the page: tag, Needs you, toast, blocking | — | 1 |
| TH.13 | Connector icons: one asset per connector and a fallback | Connectors | 1 |

Already built toward this: tasks without a repo and chat that starts tasks ([#47](https://github.com/snds/warpcore/pull/47)); the full-height panel, calmer notices and task rows, even gutters ([#48](https://github.com/snds/warpcore/pull/48)).

Backlog, not this phase: Workflows (several steps with gates, drafted by an agent, run without one).

### TM · Moved from Synapse

Depends on: nothing. TM.1 to TM.4 can run beside T5 and T6.

Deliverable: Warpcore does the jobs Synapse is giving up. Approved by Sean, 2026-12-31: [the plan](https://claude.ai/artifact/DWgH5shH32sbsu2ZXrLbi7), [D38](DECISIONS.md#d38). Its eight items are TM.1 to TM.4 here, then [T6.7](#t6-7), [T6.8](#t6-8), [T5.8](#t5-8) and [T5.9](#t5-9), in that order. Every new screen gets a canvas Sean approves before code, and has to make sense to someone who isn't technical.

| # | Item | Done when | Needs Sean | Ticket |
|---|---|---|---|---|
| <a id="tm-1"></a>TM.1 | Try each paid agent on a real job: Claude Code, ChatGPT, GitHub Copilot, Grok Build, and OpenRouter | Each one finishes a job, or its problem is written down | Sign-ins, on the Mac | [SEA-197](https://linear.app/snds/issue/SEA-197) |
| <a id="tm-2"></a>TM.2 | Combine two skills from a Synapse link | The result is one skill, with a note of what each original lost | [Canvas](https://claude.ai/artifact/Jpw6DfvLWSKE7cDY2BqNpN) approval | [SEA-198](https://linear.app/snds/issue/SEA-198) |
| <a id="tm-3"></a>TM.3 | Draft a note or a skill from a Synapse link: built 2026-12-31 ([#320](https://github.com/snds/warpcore/pull/320), `apps/web/src/chat/ask-link.ts`), not proven in real use | The draft waits as a change the person approves | One real note and one real skill, approved | [SEA-199](https://linear.app/snds/issue/SEA-199) |
| <a id="tm-4"></a>TM.4 | Notice repeated work in any chat. Built so far, in a project's chat only: a factory offered after the same steps three times (`sessions/factories.ts`), and skills offered for a field that has none (`sessions/making-skills.ts`) | It offers a skill after the third time, and "Not now" holds | Canvas approval | [SEA-200](https://linear.app/snds/issue/SEA-200) |

Synapse removes each part only after Warpcore's version passes its check in real use:

| Synapse removes | After |
|---|---|
| Combining skills, "make this a skill", drafting notes | TM.2 and TM.3: one of each finished from a Synapse link, and approved by Sean |
| Phone app, pairing, relay, recovery kit | [TX27](#tx27) |
| Coordination page, live sessions, locks | [TX40](#tx40) and [TX41](#tx41) |
| Agent connections and sign-ins | Every feature in Synapse that uses them is gone or moved |

### T5 · Coordination

<a id="t5--coordinator-and-claims"></a>Depends on: T4, TP.

Deliverable: an agent in a repo can ask another project, and Warpcore picks the best agent and model for a job. Rewritten 2026-12-31 ([D38](DECISIONS.md#d38)): each job has its own copy of the repo, so there is no coordinator service and no lock table.

| # | Item | Depends on | Ticket |
|---|---|---|---|
| T5.7 | A rule for where work runs, by where it came from: a remote request starts only on the server (TS5) | — | — |
| <a id="t5-8"></a>T5.8 | An agent working in a repo asks another project, and the answer comes back to that job. Project chats and threads can ask already (`sessions/project-asks.ts`). The repo agent's tools have no ask (`tasks/work-tools.ts`), and they work on the person's computer only ([D35](DECISIONS.md#d35)) | Canvas approval | [SEA-203](https://linear.app/snds/issue/SEA-203) |
| <a id="t5-9"></a>T5.9 | Pick the best agent and model for a thread or task, show what was picked and why, and let the person change it. Today Auto tells code from other questions (`apps/web/src/chat/auto-alias.ts`). Who answers follows the person's own order and budgets ([D23](DECISIONS.md#d23)), and a thread with a repo always counts as coding. Copilot chooses its own model | Canvas approval; TM.1 | [SEA-204](https://linear.app/snds/issue/SEA-204) |

Dropped: T5.1, T5.5 and T5.6 (switching each computer over), T5.2 (a coordinator service on Synapse's code), T5.3 (locks and the clash card), T5.4 (locks on context items).

Exit tests: [TX36](#tx36), [TX40](#tx40), [TX41](#tx41).

### T6 · Phone and devices

Depends on: the server and the desktop app in step ([device-sync-start.md](docs/plan/device-sync-start.md), built). T6 no longer waits for T5.

Deliverable: the phone shows and answers work running on a computer, and asks for Face ID before a risky approval. Rewritten 2026-12-31 ([D38](DECISIONS.md#d38)): the phone opens the person's Warpcore server, so there is no relay and no pairing.

| # | Item | Depends on | Ticket |
|---|---|---|---|
| <a id="t6-7"></a>T6.7 | Send work running on a computer to the phone: its state, its questions, and the answers back. Chats and projects match already. Tasks and their questions stay on the computer, and only the server sends notifications. The computer asks the server, never the other way, and looks once a minute today | Canvas approval | [SEA-201](https://linear.app/snds/issue/SEA-201) |
| <a id="t6-8"></a>T6.8 | Ask for Face ID before a risky approval on the phone: a push, a merge, or a purchase. Nothing is built: no passkey is stored or checked | T6.7; Sean's iPhone | [SEA-202](https://linear.app/snds/issue/SEA-202) |
| T6.3 | Notifications: built for work that has a question, has changes to review, failed, or finished (`apps/api/src/push/push.ts`). Left: a switch per project, quiet while the person is at a desk, and the app badge | — | — |

Dropped: T6.1 (phase start), T6.2 (the relay), T6.4 (pairing and trusted devices; Face ID is T6.8), T6.5 (moving Synapse's phone approvals; T6.7 replaces it), T6.6 (read-only offline, since [D10](DECISIONS.md#d10) was retired).

Exit tests: [TX24](#tx24), [TX25](#tx25), [TX27](#tx27), [TX39](#tx39).

### T7 · Linked projects

Depends on: T1, T2, T5.

Deliverable: projects linked by type, with requests and deliveries, and workers in the linked project under its own rules.

| # | Item | Depends on | Days |
|---|---|---|---|
| T7.1 | Phase start | T1.2, T0.6 | 0.5 |
| T7.2 | Typed links (uses, feeds, shares repo, related) and what crosses by default (K25). Project Settings, Linked projects says whether two projects ask each other and whether one reads the other's notes; the types, and reading files, are left | T7.1, T2.2; Synapse L8.9 | 2 |
| T7.3 | Requests and deliveries, at most 5 waiting per link. Asking and answering between project chats is built (`apps/api/src/sessions/project-asks.ts`): the draft, Allow once or Always, the states, questions passed on, taking back. Agents at work in a repo can't ask yet: that is [T5.8](#t5-8) | T7.2 | 3 |
| T7.4 | Workers in the linked project run under its own rules | T7.3 | 2 |
| T7.5 | A log of every crossing; linked answers name their source project. Answers name it ("First from Synapse"); the log is left | T7.2 | 1 |

## Out of scope

These are later stages, not this one.

- The plugin host and the first plugins (Obsidian links, Codex support, a generic ACP adapter).
- Split runs (swarms): a parent task with named children, and best-of-2.
- The Raycast channel.
- Calendar timing (meeting guard, pre-meeting card).
- The Reminders mirror on the Mac.
- A native wrapper for App Intents and Live Activities.
- Linear intake (webhooks through the relay), the Since card, tidy rules and capture from anywhere (J9, J10).
- Computers as a place: capability profiles and speed floors (J7, K9, K10); inf-11 and inf-12 measure first.
- Project chat with its full tool set (G.1) beyond the handoff in T1.6.
- Tool calls and MCP servers in chat, file attachments, and sharing or branching a chat.
