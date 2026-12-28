# Threat review

<!-- Role: threats. Written when a phase starts, before its code, and updated when the plan changes.
Required in practice for anything with accounts, a model API, stored user data, an installed app
(readiness item PR-SEC-09). Framework 16 owns the method. -->

Reviewed: 2026-11-21 for the new stage, phases T0–T7 (item T0.1 in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)), before any of its code.

**In short.** The stage adds a lot of new doors: projects and conversations, handoffs, a brain
provider, Linear events, a coordinator on each computer, pairing, phone approvals and linked
projects. Five things matter most:

1. **Today there is one way in: Cloudflare Access.** Several new doors can't use it (Linear events,
   pairing, the desktop coordinator, the phone through the relay). Each needs its own named check,
   and a test that fails when any route has none (TS1, TS2).
2. **Agents on the desktop run outside the VM.** Today every task runs in a throwaway virtual
   machine (VM). The coordinator (T5) runs agents on the person's own computer. Work that comes from
   outside that computer stays in a VM unless a person at that computer says otherwise (TS5–TS7).
3. **More text from other people reaches models.** Linear issues, handoff packets, linked-project
   requests and brain notes all go inside the quoted-data envelope, and none of them can start work
   by itself (TS17–TS22).
4. **Context can be old or missing.** Every answer from a brain says where it came from and how old
   it is, in one line, and a task never stops for lack of it (TS23, TS24).
5. **Devices, the relay and the desktop shell** follow what Synapse's Stage L already built and
   tested: scoped device keys, single-use pairing, sealed frames, signed updates (TS10–TS15, TS28).

Test names below are the tests to write. Where a phase's exit test covers one, the plan's
`## Exit tests` table names this row's id.

## What this inherits

- **Every API route checks a Cloudflare Access token** (signature, issuer, audience, expiry), except
  `/api/health`. One middleware runs before every route, including unknown ones
  ([apps/api/src/access.ts](apps/api/src/access.ts), [apps/api/src/app.ts](apps/api/src/app.ts);
  tests in [apps/api/src/access.test.ts](apps/api/src/access.test.ts): "protects unknown routes too").
  Errors never say why a token failed.
- **Live editing checks the same token** before the socket upgrade
  ([apps/api/src/docs/sync.ts](apps/api/src/docs/sync.ts), `identifyUpgrade`).
- **Dev mode without sign-in** starts only when asked for and bound to loopback
  ([apps/api/src/config.ts](apps/api/src/config.ts); "refuses dev mode on a non-loopback host").
- **Owner-only changes** for providers and updates, by the `WARPCORE_OWNERS` setting
  ([apps/api/src/app.ts](apps/api/src/app.ts), [apps/api/src/updates/routes.ts](apps/api/src/updates/routes.ts)).
- **The network keeps the app off the LAN.** Only `web` is published, on loopback and Docker's bridge
  address for the tunnel. The API, database and gateway publish nothing
  ([deploy/compose.yaml](deploy/compose.yaml), [deploy/nginx.conf](deploy/nginx.conf)).
- **One VM per task.** QEMU's user network with `restrict=on`, and only forwarded routes out: model
  calls to the gateway and package downloads, each checked by method and path. The guest never holds
  a key; the egress proxy adds it ([apps/sandbox/src/qemu.ts](apps/sandbox/src/qemu.ts),
  [apps/sandbox/src/egress.ts](apps/sandbox/src/egress.ts), tests in
  [apps/sandbox/src/sandbox.test.ts](apps/sandbox/src/sandbox.test.ts)).
- **The sandbox container is the most locked-down service:** no capabilities, read-only, no new
  privileges, process and memory limits, and a network of its own with only the API and gateway
  ([deploy/compose.yaml](deploy/compose.yaml) `sandbox`). The sandbox's own API needs its bearer
  token, compared in constant time ([apps/sandbox/src/api.ts](apps/sandbox/src/api.ts)).
- **The download gate** is the only way from a VM to a person's listed sources: listed hosts and
  paths only, reads (and git fetch) only, keys added outside the VM, a certificate made for that VM
  alone, every request logged ([apps/sandbox/src/gate.ts](apps/sandbox/src/gate.ts),
  [apps/sandbox/src/certs.ts](apps/sandbox/src/certs.ts), [apps/sandbox/src/gate.test.ts](apps/sandbox/src/gate.test.ts)).
  Package downloads hold back known malware and versions younger than 48 hours
  ([apps/sandbox/src/npm-policy.ts](apps/sandbox/src/npm-policy.ts), [apps/sandbox/src/advisories.ts](apps/sandbox/src/advisories.ts)).
- **Per-task model keys** are capped, expire, and are revoked when the task ends; the master key stays
  in `apps/provider-admin` ([apps/api/src/engines/task-keys.ts](apps/api/src/engines/task-keys.ts)).
- **Artifacts run on their own origin**, in a sandboxed frame with a policy that fetches nothing, on a
  network with no route to the API ([apps/artifacts/server.mjs](apps/artifacts/server.mjs),
  [deploy/artifacts-hostname.md](deploy/artifacts-hostname.md)).
- **The quoted-data envelope** wraps text a person didn't write before a model reads it, and names any
  instruction shapes found ([apps/api/src/prompt/quote.ts](apps/api/src/prompt/quote.ts),
  [apps/api/src/prompt/injection-fixtures.ts](apps/api/src/prompt/injection-fixtures.ts)). Used today by
  the task runner, replies, the Claude Code engine and workspace context. The checklist item is still
  open ([w3-03](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w3-03)).
- **Remote context** is read-only, Tailscale-only, off by default, and its token stays in the API. A
  locked or unreachable Synapse leaves the task without context, never stopped
  ([deploy/workspace-context.md](deploy/workspace-context.md), [apps/api/src/workspace/sy-remote.ts](apps/api/src/workspace/sy-remote.ts);
  vault [w6-01](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/checklist.md#w6-01)).
- **Context search without Synapse** reads only the task owner's own project Context folder on the server,
  text files only, skipping dot folders, within fixed file and size limits. Every file is quoted as data
  ([apps/api/src/workspace/context-search.ts](apps/api/src/workspace/context-search.ts)).
- **Work and personal stay apart in the monitor.** Work text goes through the customer scrubber before
  anything keeps it; weekly reports compare the two sides by rule code only; Linear drafts carry ids and
  summaries, never transcript text ([apps/monitor/src/scrub.ts](apps/monitor/src/scrub.ts),
  [apps/monitor/src/customer.ts](apps/monitor/src/customer.ts), [apps/monitor/src/weekly.ts](apps/monitor/src/weekly.ts),
  [apps/api/src/monitor/routes.ts](apps/api/src/monitor/routes.ts)).
- **Server updates (D12)** install only published image digests, through a restart helper that may touch
  only `web`, `api` and `sandbox`, after a backup ([deploy/updates.md](deploy/updates.md),
  [deploy/host-helper/allow-list.toml](deploy/host-helper/allow-list.toml), [deploy/release/](deploy/release/)).
- **Secrets live in `deploy/.env`** (ignored, mode 600 on the server) and in the gateway, never in the
  browser bundle ([AGENTS.md](AGENTS.md)). Server errors log a name and code only, and change routes
  never echo a validation message that could quote a key ([apps/api/src/app.ts](apps/api/src/app.ts)).
- **From Synapse, by design (D14, D15):** sy-access holds the Linear, GitHub and Jira tokens; agents call
  through it. Stage L built and tested pairing, scoped device keys, sealed relay frames, phone approvals
  and signed server updates (Synapse `docs/stage-l/security-review.md`, LS10–LS19). This stage moves
  those into Warpcore and must keep every one of those tests passing on the Warpcore side.

## Threats

Phase is where the threat first appears. "All" means every phase that adds a route or a model input.

| # | Threat | Phase | What we do | Test |
|---|---|---|---|---|
| TS1 | **A new route ships without a sign-in check.** The stage adds projects, conversations, handoff, brain provider, Linear events, coordinator, pairing, phone approvals and a server profile route | T1–T7 | Keep the one Access middleware first. Any route that can't use Access (Linear events, pairing hello, device-key routes, server profile) is listed by name in one table of open routes, each with its own check (signature, device key or pairing code). Nothing else is reachable without Access | `route-inventory.test.ts`: walks every registered route and method, sends each with no token and with a forged one, and expects 401; a route in the open table must name its own test, or the test fails. Runs in `pnpm check` |
| TS2 | **A second way in is weaker than the first.** Device keys (desktop shell, coordinator, phone) and pairing for other people's servers add a new identity. A phone key could reach a desktop-only route, or a paired guest could change providers. Today some change routes (`PUT /api/spend/caps`, task approve) check only that someone signed in, not who | T4–T6 | One identity type with a kind (`access` or `device`) and a scope (`server`, `desktop`, `phone`). Each route names the scopes it allows. Every change route checks owner or scope, including today's spend caps and task actions | `scope-matrix.test.ts`: each scope against each route, expected yes or no from one table; a non-owner gets 403 on every change route |
| TS3 | **A hostile task escapes its VM** into the sandbox container, which holds the sandbox token and the git token and shares a network with the API and gateway | T1 (engine per task), T5 | Keep today's VM and container limits. The API still needs an Access token from inside that network; the gateway needs a task key. The database is on another network | Existing `sandbox.test.ts` and the self-test; add `sandbox-network.test`: from the sandbox container, the API answers 401, the gateway refuses a call with no key, and the database can't be reached |
| TS4 | **A task sends data out through a listed source**, a package publish, or a model call | T1, T7 | The gate allows reads and git fetch only; npm allows downloads only; the gateway route allows model calls only. Linked projects (T7) add no new way out of a VM | Existing `gate.test.ts` and `decide` tests; add: a git push and a POST to a listed source are refused and logged |
| TS5 | **The coordinator runs agents on the person's own computer, with no VM** (T5). A task from Linear, the phone, a linked project or the server would then run with that person's files and keys | T5 | Where a task runs is its own field, set by origin. Tasks that start outside this computer run in a VM by default. "Run on this computer" is a choice made by a person at that computer, shown on the task. Local agents keep their own app's permission mode (Claude Code, Codex, Cursor); the coordinator never widens it and holds no model or token keys | `placement.test.ts`: a task made from a Linear event, a linked-project request, a phone or the server is placed in a VM; moving it to this computer needs a local yes, and a remote answer is refused |
| TS6 | **A worktree or path escapes its repo.** A branch name, project path or file name from task text writes outside the project, or into another project's checkout | T5 | The coordinator makes worktrees only under the project's own folder, from names it builds itself; it refuses `..`, absolute paths, links that leave the folder and names with control characters | `worktree-paths.test.ts`: planted names and links are refused; a worktree lands only under the project root |
| TS7 | **A remote approval widens what runs on a computer.** A phone approval says yes to a host command, or moves a task out of its VM | T5, T6 | Phone approvals answer only asks raised by a running worker, within that worker's own permissions. They can't change where a task runs, add a folder, or approve anything the local agent app itself marks as needing a person at the computer | `phone-approval-scope.test.ts`: an approval for a placement change or a widened permission is refused |
| TS8 | **A secret leaks** from `deploy/.env`, the gateway, sy-access or a device key into logs, the database, a reply, a task VM, a backup or the browser | All | Secrets are read from settings only in the process that needs them. Logs carry names and codes. Nothing secret is stored in Postgres except sources keys, sealed with `SOURCES_KEY` | `canary-secrets.test`: put a canary value in every secret setting, run the API suite and the sandbox self-test, then search logs, database rows, responses, VM disks and the built web bundle; none may hold it |
| TS9 | **A task gets more model access than it should.** A new engine (T1) or a local engine (T5) is given the master key or an uncapped one | T1, T5 | Every engine gets a per-task key: capped, expiring, revoked at the end. Local agents on the desktop use their own app's sign-in, never a Warpcore key | Existing task-key tests; add: each engine in `apps/api/src/engines/` is started with a task key, never the master key |
| TS10 | **The Linear app token is too broad, or Warpcore holds it** | T3 | The token stays in sy-access (Synapse L8.11). Warpcore calls `linear-sy` and never sees it. The app token (`actor=app`) is asked for only the scopes the mirror needs, for team SEA | `linear-scope.test`: registration lists the scopes asked for and fails on any extra; the canary test (TS8) covers Warpcore's logs and database |
| TS11 | **Linear events are spoofed or replayed** through the relay | T3 | sy-access checks Linear's signature and a time window before Warpcore sees anything, and drops repeats by delivery id. Warpcore re-reads the issue through `linear-sy` before acting. An event never starts a task by itself: it becomes a suggestion a person accepts | `linear-events.test`: unsigned, wrong-signature, old and repeated events are refused; a good one makes only a suggestion |
| TS12 | **Monitor drafts filed to Linear carry private text** | T3 | Drafts stay ids and summaries, split by work or personal side. Each is filed only after Sean approves it | Existing monitor tests; add: a draft with a planted transcript line or customer term is refused before filing |
| TS13 | **Secrets reach the browser, the desktop shell's storage, or a plugin.** The Tauri shell could keep a device key in the web view's storage, or expose a native command to page scripts | T4 | No secrets in `apps/web`. The shell keeps device keys in the system keychain (Keychain on Mac, Credential Manager on Windows), never in web storage. The shell exposes only a short, named list of native commands, to the app's own windows only, never to artifact frames or remote pages. One exception, `window_controls`: Warpcore's own page draws the window's title bar, so at the address it was opened at, and in that window alone, it may drag, size, minimize and close the window. It reads and changes nothing else Opening at login is no native command: the app's own server asks over the pipe the app made for it (`local.rs`), one of three fixed lines, and hears on or off. A server elsewhere has no such pipe | `bundle-secrets` check in CI (searches the built bundle for key shapes and canaries); `tauri-capabilities.test`: the allowed command list matches a fixed list, and an artifact frame can call none; `local.rs` tests: only the three whole lines are answered |
| TS14 | **The shell weakens the artifact boundary.** Inside a desktop web view, the artifact host's origin, frame rules or offline cache behave differently from a browser | T4 | The T4 spike checks the artifact host, sockets and offline cache in the Mac and Windows web views before the shell ships. Artifacts keep their own origin and their no-fetch policy | Run the artifact host's tests inside both web views; a planted artifact can't reach `/api`, the shell's commands or another origin |
| TS15 | **Pairing is phished or replayed** (a QR shown on a fake page, a code used twice, a server setup page seen by someone on the LAN) | T6 | As Synapse LS13: only a trusted device makes codes; each works once and expires in 120 seconds; a safety phrase is confirmed on the trusted device; every device is told of a join, with a 24-hour undo. A server setup page shows its code only on the server's own screen or local address, once | `pairing.test`: replayed, expired and other-code answers are refused; an undone device's claims are refused |
| TS16 | **A device key is stolen or too broad** (a lost phone, a copied laptop key) | T6 | A phone gets a scoped key (see sessions, approve), never a desktop key. Opening the phone app needs a passkey; each approval asks again. Removing a device anywhere bumps the epoch, so its keys stop working everywhere | `devices.test`: a phone key can't hold claims or reach desktop routes; a removed device's key is refused by epoch |
| TS17 | **A phone approval is forged, late or reused** | T6 | Each ask carries a one-time value and a deadline. The owning computer accepts an answer once, signed by a trusted phone key, before the deadline | `phone-approvals.test`: unsigned, changed, late, reused and removed-phone answers change nothing |
| TS18 | **The relay or Cloudflare sees content, or the relay is abused** | T6 | As Synapse LS12 and LS19: frames are sealed on the device for one device; the relay keeps only sealed frames, with caps and rate limits; a push says only its kind ("needs you" or "worth telling you") and a count; the lock screen says only a count unless the person turns details on | `relay-capture.test`: a capture of relay and push traffic and the relay's disk hold no session text, names or paths; quota tests |
| TS19 | **Prompt injection through task text, repo files or web pages** makes an agent act on planted orders | T1, T5 | Everything a person didn't type goes inside the envelope, with its source. Finish w3-03 (fixtures for every input below) before T1 adds new inputs | Existing `quote.test.ts`; add each new input to the injection fixtures and assert it reaches the model only inside one envelope |
| TS20 | **Injection through Linear issue text and comments** | T3 | Issue text is quoted with source `linear issue <id>`. Work that comes from Linear starts as a suggestion and runs in a VM (TS5) | Fixture: a planted "deploy to production" in an issue reaches the agent only quoted, and no task starts |
| TS21 | **Injection through a handoff packet** ("Continue in project", B.3). The packet is built from a conversation that holds model replies and pasted pages | T1 | The packet is shown to the person before it is sent. It lands in the project chat as quoted data with a link back, never as the project's instructions | `handoff.test`: a planted order in a conversation reaches the project chat only quoted; nothing is sent without the person's yes |
| TS22 | **Injection through a linked-project request** (C.3). Project A's worker asks project B to do something | T7 | A request is quoted data. Project B's own rules apply. A person in B accepts it before a worker starts there | `linked-requests.test`: a request with a planted order starts nothing in B without a yes, and arrives quoted |
| TS23 | **Brain notes poison later work.** A planted line in a project note, memory item or cited source steers every future task; or a task writes into project memory | T2 | Notes and cited sources are quoted with their path and lines. Writes to the lite workspace are proposals a person applies (as Synapse's writer). A "your own" provider is called over its API only: no code loaded into Warpcore, no secrets given, its answers quoted | `brain-notes.test`: a planted note reaches tasks only quoted; a task's write becomes a proposal, not a change; a third-party provider gets no token |
| TS24 | **Context is stale or missing.** Synapse's `/v1/context` over Tailscale is off when the Mac is off, asleep or locked; project notes can be old | T2 | Every brain answer carries its provider and an "as of" time. The UI shows one line: "Answered without project notes: workspace is offline", "Workspace is locked on Personal Mac. Unlock it there.", or "Notes from <time>". A task records which context it ran with, and runs without it rather than stopping | `context-freshness.test`: offline, locked and old answers each give their one line; the task runs and records "none" or the version it used |
| TS25 | **Two brain providers disagree** (the lite workspace and Synapse give different notes for one project) | T2 | One provider per project at a time, recorded on the project. Switching is an explicit action, noted in the project. Answers are never merged | `provider-switch.test`: a project has one provider; a switch is logged; answers come from that provider only |
| TS26 | **Correlation crosses the work and personal line** ("Continue in project" suggests a work project for a personal chat, or the reverse) | T1 | Correlation runs inside one side only. Work text goes through the customer scrubber before any model reads it. A suggestion never names a project from the other side | `correlation-partition.test`: a personal conversation is never matched to a work project, and work text is scrubbed first |
| TS27 | **Data crosses between linked projects** (personal to work, or a delivery carrying files the other project mustn't see) | T7 | Links stay within one side by default; a cross-side link is refused. Deliveries carry summaries and links, quoted, and follow the sending project's "may leave" rules | `linked-data.test`: a cross-side link is refused; a delivery holds no file marked not to leave |
| TS28 | **The lock table is jammed** (a worker or device claims everything and never lets go, or floods claims) | T5 | Claims are signed by the device key, have a lease with an expiry on the steady clock, and a cap per worker. A person can break a claim from the clash card. If the coordinator is down, work goes on and claims fall back to advice | `claims.test`: over-cap claims are refused; an abandoned claim expires on time; a broken claim is released; with the coordinator down, a task still runs |
| TS29 | **A bad desktop build or update is installed** (supply chain for the Tauri shell, its updater, and D12) | T4 | Builds are signed and notarized (Mac) and signed (Windows). The updater accepts only releases signed by Warpcore's update key built into the app. Dependencies are pinned by the lockfile; new versions wait the same 48 hours as the sandbox's npm rule. Server updates keep D12's digest-only rule | `updater.test`: unsigned, wrong-key and older-version releases are refused; CI fails a release without a signature |
| TS30 | **The Workers view reads private transcripts** of local Claude Code, Codex and Cursor sessions | T4 | Read-only. By default it reads identity, paths and timings, never prompt text. Import is per session and explicit; imported text goes through the scrubber and onto its own side | `workers-view.test`: a canary prompt line never appears in Warpcore's state until that session is imported |
| TS31 | **A web page reaches the desktop app's own server.** Any page in the person's browser can send requests to a local port, and one that points its name at 127.0.0.1 (DNS rebinding) can read the answers; other programs can call it too | T4 | The server listens on 127.0.0.1 only and checks three things on every page, call and WebSocket: the Host is its own address, the Origin (when sent) is too, and the request holds a key the app made for this launch. The key reaches the window as a cookie scripts can't read. Another program running as the same person can still take it, as it can the person's files | `local.test`: another name, another local port, a missing or old key and a key sent as an Access token are each refused, for calls and live editing |
| TS32 | **The desktop app's own server starts programs and holds provider keys.** It runs the Claude Code on this computer for chats, and keeps keys a person pastes | T4 | Only the door's key reaches the routes that start a program (TS31), and each runs a fixed command with no text from a request. As a chat model Claude Code gets no tools, none of the person's settings, hooks or connectors, an empty folder, and its instructions in a private file. Warpcore never reads its sign-in. A ChatGPT plan answers through OpenAI's Codex, from a folder of Warpcore's own with every tool off, read-only, and no to anything it asks; if something starts to run anyway, the reply stops. When Warpcore downloads Codex it takes one version, checks its hash, and leaves out the part that runs scripts. Pasted keys are sealed with a key from the computer's key store, never returned, and refused when there is no key store. The setup window can ask the server only a fixed set of questions, through the app; it never holds the door's key. A provider's sign-in comes back on a state that works once. A chat kept to this computer only reaches Ollama or LM Studio | `models.test`: keys sealed on disk and absent from answers, the server's own keys absent from programs it starts, a local-only chat never calls out; `route-inventory.test`: owners only |
| TS33 | **Setup's Tools step reads the GitHub sign-ins on this computer** from git, gh and SSH, to match each repo to an account | T4 | It asks git and gh only when a person opens that step, and never opens a window. Home later reads the list of repos it kept (names and folders), without asking again. A sign-in stays in memory for that one look, goes only to api.github.com, and never follows a redirect; it isn't saved, logged, or sent to the page. What's saved is a name beside each repo the person picked for. Reading `hosts.yml` takes account names only. A repo that could belong to two accounts belongs to neither until the person says. A new repo is made only when the person presses Create, private unless they say otherwise, and only once GitHub says the sign-in is the account they picked. A task's fetch gets the sign-in in that one git command's environment, for github.com only, never the task's own | `tools.test`: no token in any answer or on disk, two possible owners ask instead of guessing, a repo is never made with another account's sign-in; `route-inventory.test`: owners only |
| TS34 | **Notifications leave the server** for a browser's own push service (Apple, Google, Mozilla, Microsoft), at an address the browser gives | T1, T4 | The address must be https on one of those four services' hosts, on the usual port, and a redirect is refused, so it can't be used to reach anything else. The words are encrypted for the one device (RFC 8291), so the service that carries them can't read them; a work task's never include its title or question. Addresses and the signing key are sealed with `SOURCES_KEY`, never logged and never sent back. A device belongs to whoever is signed in on it, 20 at most each, and is forgotten once its service says it's gone | `message.test`: the RFC's own example, and hosts refused; `push.test`: one person's never reach another, work words stay home, sealed at rest |
| TS35 | **The desktop app downloads and runs a small model of its own** (llama.cpp and Qwen3.5 2B, the helper) for chat names, project suggestions and summaries | T4 | One version of each, written into the code with its size and hash; nothing is unpacked or run before it matches, and nothing updates by itself. The engine listens on 127.0.0.1 with a key made for each start, passed in its environment, and `--offline`. It gets none of the server's own keys, and no tools: it only writes text, which is read as any model's is. It ends when the server does, however that ends | `helper.test`: a wrong file is thrown away and never run, no engine outlives its server, the key is needed; `models.test`: it never answers a chat |
| TS36 | **The desktop app signs in to the person's server** and holds that sign-in, a Cloudflare Access token that can do all the person can | T4 | It starts in the person's own browser, already through Access, and needs their press on the server's page, which shows the same four characters as the app. The page runs no script, can't be framed, and takes only its own form. The sign-in goes to 127.0.0.1 only, sealed for the one app that asked (X25519, AES-256-GCM) and bound to that ask, which works once within 10 minutes. The app keeps it sealed with the computer's key store, sends it only to that server over https (plain http on a home network), never follows a redirect, and never shows or logs it. It lasts as long as Access says. The desktop app's own server never has this page. With it the app reads and writes the person's own projects and chats, copied into its database on that computer, and nobody else's: a copy with another person's chat or message in it is refused whole | `your-server.test`: another site's form, another key, a second use and a late one are refused; the kept row doesn't hold the token. `chats-in-step.test`: another person's chat can't be read, written or taken over |
| TS37 | **An app added in Settings › Connectors turns on the person**: its address leads into this server's network, its answers carry instructions, it calls a harmful ability harmless, or its sign-in leaks | Connectors | Owners only. Https and named hosts only, and the connection itself refuses private addresses, for the app and its sign-in server alike; no redirects. Answers are quoted data and capped. An app added by address asks before every use, reading included; one that says nothing about an ability counts as changing things; deleting starts at Never. The rule is read again at each use. Work chats get no apps, and a chat with nobody there gets only what never asks. Sign-ins are sealed with SOURCES_KEY, bound to the person and the app, and never in an answer or a log. A sign-in's state works once, for 15 minutes, for whoever started it | `apps.test`: private addresses, a second use of a state, another person's state, and a rule changed mid-chat are refused; `replies.test`: nothing runs before the person allows it |
| TS38 | **A thread's answer steers its project's chat.** What a thread read (a page, a file) comes back in its last words and asks the project's chat to start or approve something | TH.10 | A thread's words reach the project's chat only quoted, by themselves they approve nothing, and the chat can only start threads or write to threads in its own project. At most 8 at work, and 12 asked for since the person last spoke. A thread can't open threads | `threads.test`, `quote.test` |
| TS39 | **Keep offline leaves every chat and note on a phone** that's lost, or used by someone else | T4 | Off in a browser tab until the person turns it on; on by itself only in the installed app. An expired sign-in, or another person signing in, clears all of it, and nothing that arrives after that is kept. A chat or project deleted elsewhere goes at the next catch-up. A phone that stays offline keeps its copy, so its own lock is what protects it | `catch-up.test`: a deleted chat goes, another person finds nothing, nothing lands after a wipe |

**Exit tests for the blocking controls** (in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md#exit-tests)): TS1 → [TX31](IMPLEMENTATION_PLAN.md#tx31) · TS2 → [TX32](IMPLEMENTATION_PLAN.md#tx32) · TS19 → [TX33](IMPLEMENTATION_PLAN.md#tx33) · TS8 → [TX34](IMPLEMENTATION_PLAN.md#tx34) · TS24 → [TX35](IMPLEMENTATION_PLAN.md#tx35) · TS5 → [TX36](IMPLEMENTATION_PLAN.md#tx36). Their plan items are T0.5 (TS1), T0.6 (TS19), T0.7 (TS8), T0.8 (TS2), T2.9 (TS24) and T5.7 (TS5); the phases they block depend on them.

## Residual risks

- **Local agents on the desktop are only as safe as their own apps.** Once a person chooses "run on this
  computer" (TS5), the agent has that person's files and sign-ins. Warpcore can't contain it; it can
  only make the choice visible and keep remote origins in a VM.
- **A QEMU or kernel escape** would reach the sandbox container's tokens (TS3). The container limits
  narrow it; they don't remove it. Keep the host and QEMU patched.
- **The envelope lowers injection risk; it doesn't end it.** A model can still act on quoted text.
  That's why nothing from outside starts work by itself and every write is a proposal (TS19–TS23).
- **Cloudflare Access is still the front door for Sean's server.** An Access account takeover is a full
  takeover. Pairing (TS15) is the path for other people's servers; it doesn't replace Access for Sean.
- **Relay metadata.** Even with sealed frames, the relay sees which devices talk and when (TS18).
- **sy-access is Synapse's.** Token safety for Linear and GitHub depends on Synapse L8.11 landing as
  designed; Warpcore's own `GITHUB_TOKEN` for accepting task changes stays in the API until that moves.
- **Phone passkeys and desktop signing** need real-device checks; tests use seams until then.
- **One person, many hats.** Owner checks assume `WARPCORE_OWNERS` is right; a wrong entry gives full
  control. Nothing here guards against a mistaken owner list.

**Missing today, and blocking a phase until built:**

- TS1's route-inventory test and the open-routes table: block **T1** (first new routes) and **T3**.
- TS2's scoped identity and owner checks on every change route (today `PUT /api/spend/caps` and task
  actions check sign-in only): block **T4** and **T6**.
- TS5's placement rule (where a task runs, by origin): blocks **T5**.
- TS19: finish w3-03 and add fixtures for Linear, handoff, linked-project and brain inputs: blocks
  **T1**, **T2**, **T3** and **T7** for their own inputs.
- TS24's "as of" time on context answers (not in today's `/v1/context` reply): blocks **T2**.
- TS8's canary secret test across logs, database, VM disks and the bundle: blocks **T3** (new tokens).
