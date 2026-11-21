# Warpcore's interface and the Warpcore / Synapse split (2026-11-21)

> **Status: Sean's direction, 2026-11-21, pending his confirmation of the details.**
> Sean: "This could change if Warpcore acts as the true coordinator instead of synapse. Synapse then acts solely as the brain, memory, and modular tool surface that any and all chat surfaces can use but is BEST to be integrated using warpcore. This rule was made in isolation." He means plan 18 §2, the rule that Synapse coordinates but never launches or hosts agents.
> Everything below assumes that split. The piece-by-piece moves in §4 are my proposal; none of them is decided.

Read-only analysis. Nothing in any repo was changed. Sources: Warpcore `main` at `757bd8a`, the inventory `warpcore-today.md` beside this file, Synapse at `/Users/snds/Projects/synapse`, and the vault folders `32-warpcore/` and `26-synapse/`.

## The answer first

- **Recommendation: option F, "Warpcore owns coordination; Synapse becomes a headless brain".**
  - **Warpcore** is the coordinator. It ships a desktop app (a Tauri shell around today's web app) and a background coordinator on each Mac and the Windows PC. It also keeps the server, and the PWA (installable web app) for the iPhone and iPad.
  - **Synapse** becomes a headless service: memory, context, batons, rules, the MCP tool surface and sy-access. Any chat surface can use it, and Warpcore uses it most deeply.
- **Move the code, don't rewrite it.** The coordination code is Rust crates in Synapse (`sy-hub`). Warpcore's desktop shell is Tauri, so it is Rust too. It can depend on those crates through a git dependency, the way Synapse already depends on `snds-app-updates`. Ownership moves first; files move later, or never.
- **Why F beats merging into Synapse.app (E):** E no longer clashes with a rule, since the rule is gone. But it ties the brain to one app's window, and the brain must stay usable by Claude Code, Codex, Cursor and Zed without any Warpcore installed. F keeps that line clean.
- **Same UI stack everywhere, so reuse is high.** Warpcore's web app and Synapse.app are both React 19, Vite, Tailwind 4 and Unicron. Synapse.app's coordination screens can move into Warpcore as they are.
- **The server stays a product feature,** not just plumbing. Self-hosted agents (task sandboxes) and models run on a box with a GPU or a CPU-only box, each with a capability profile (§6). That part is unchanged from the first draft.
- **Decision D1 flips.** Warpcore's README says "Synapse is the product; Warpcore is its first client" (Warpcore D1). Under F, Warpcore is the product people open, and Synapse is the brain it and others use. Both projects' READMEs and plan 18 need that rewritten once Sean confirms.

## 1. What's true today (the facts this rests on)

| Fact | Evidence |
|---|---|
| Warpcore's interface: React 19 + Vite + Tailwind 4 + Unicron UI 1.1.0 | `apps/web/package.json` |
| Synapse.app: Tauri 2 around React 19 + Vite + Tailwind 4 + Unicron UI 1.1.1-pre.1, Mac and Windows | `synapse/app/package.json`, `app/src-tauri/Cargo.toml`, `tauri.conf.json` (`targets: all`) |
| Synapse's phone app: React + Unicron PWA for pairing, sessions, approvals, alerts, devices | `synapse/pwa/package.json` |
| Coordination is the `sy-hub` crate (about 20,000 lines): registry, leases, scoring, handoffs, family tree, logwatch, stream, pairing, roster, phone, git fallback | `crates/sy-hub/src/*` |
| The hub sees local Claude Code, Codex and Cursor sessions from their files on disk | `sy-hub/src/logwatch.rs` (`SURFACES = claude-code, codex, cursor`) |
| Other agent apps report to the hub through hooks that `sy setup` installs (`sy sessions hook …`, `sy prime … --hook`) | `crates/sy-surface/src/connect_tests.rs` |
| Coordination is reached through `sy-service`'s API (`coord_sessions`, `coord_claims`, `coord_collision`, `coord_handoffs`, `coord_family`) | `crates/sy-service/src/coordination.rs` |
| Warpcore's server never sees local sessions; it calls Synapse only for task context, over Tailscale | `apps/api/src/workspace/sy-remote.ts` |
| Warpcore already launches and hosts agents: Claude Code in per-task VMs. Codex, OpenHands and nanocoder adapters exist but aren't wired | `apps/api/src/engines/*`, `apps/sandbox/*` |
| The Unraid box runs no model. Models run on the Windows PC's RTX 5090 through `desktop-proxy` (3 s connect limit) and `ollama-repair` | `deploy/gateway/compose.yaml` |

Two of these matter most:
- **The coordination code already exists and is Rust.** Moving its owner is cheap. Rewriting it in TypeScript would not be.
- **Warpcore already launches agents.** Under the new split it does so on purpose, and also on the desktops.

## 2. The split (Sean's direction)

| | Warpcore: the coordinator | Synapse: the brain |
|---|---|---|
| Job | Launches and hosts agents, locally and on servers. Runs multi-agent sessions | Knows the workspace: memory, rules, skills, batons |
| Owns | Session board, handoffs, claims and locks between sessions, the task model, the Linear mirror | Context serving (`/v1/context`, router, summaries), baton writer, rules, MCP tools, sy-access token gateway |
| Who uses it | People, directly | Any chat surface (Claude, Codex, Cursor, Zed via ACP…), best through Warpcore |
| Runs as | Desktop app + background coordinator + server + PWA | A headless service on each machine (today's tray `sy-service`), optionally on the server |

## 3. The options, re-scored for the split

- **A. Self-hosted web app (PWA) only.** Today's setup. The server alone would be the coordinator.
- **B. Desktop-only Warpcore.** No phone or web surface.
- **C. A new desktop app** as the main interface, plus a thin phone companion.
- **D. One UI, two shells** (the first draft's pick): the Warpcore web app inside a Tauri shell plus the PWA, with Synapse's hub still the coordinator.
- **E. Merge Warpcore into Synapse.app.** One desktop app holds both brain and coordinator.
- **F. Warpcore owns coordination; Synapse stays headless (recommended).** D's two shells, plus a Warpcore coordinator daemon on each desktop that embeds the `sy-hub` crates. Synapse keeps only the brain, with no window of its own needed.

| Criterion | A. PWA only | B. Desktop only | C. New desktop + companion | D. Two shells, Synapse coordinates | E. Merge into Synapse.app | **F. Warpcore coordinates, Synapse headless** |
|---|---|---|---|---|---|---|
| Matches the new split | Partly: server can't see desktops | Yes, minus phone | Yes | **No**: coordination stays in Synapse | Blurs it: one app is both | **Yes, cleanly** |
| See local Claude Code / Codex / Cursor sessions | No | Yes | Yes | Yes (via Synapse) | Yes | **Yes (own coordinator)** |
| Launch local and server agents from one board | Server only | Yes | Yes | Split across two apps | Yes | **Yes** |
| Sandbox tasks and local sessions on one board | No | Yes | Yes | Two registries | Yes | **Yes, one registry** |
| Brain usable without Warpcore | Yes | Yes | Yes | Yes | **At risk**: brain tied to an app | **Yes, headless** |
| Rebuild effort | None, but can't meet the goal | High | High | Low | High: two back ends (Rust service, Hono API), two route trees | **Medium**: shell + daemon around existing crates, moved screens |
| 2 Macs + Windows | Browser | Tauri per OS | Tauri per OS | Tauri per OS | Ships today | **Tauri per OS** |
| iPhone / iPad | PWA today | **Lost** | Companion only | PWA | Synapse PWA only | **PWA, plus Synapse's approval screens moved in** |
| Offline | Recent 20 chats | Good | Good on desktop | Good on desktop | Good on desktop | **Good on desktop; git fallback for claims** |
| Updates | Server only | Per device | Both | Both | Synapse's path | **Both, via `snds-app-updates`** |
| Secrets | Gateway only | Drift risk | Hold the line | Same rule | Mixes gateway keys and sy-access | **Gateway keys on server; sy-access stays in Synapse** |
| Unicron reuse | Full | Full | Duplicated | Full | Full, version skew | **Full; Synapse screens move as-is** |
| Server as product | Yes | Yes | Yes | Yes | Weak | **Yes, server hosts the cross-device coordinator** |
| P1 newcomer | Must self-host first | Install and go | Install and go | Two apps to install | One app | **One app; brain installs with it** |
| Migration risk | None | High | High | Low | High | **Medium: ownership change across two repos** |

**Results:**
- **F wins** under the split.
- **E** is closer than before, but loses on keeping the brain independent and on merging two back ends.
- **D** was right for the old rule and is now the first stage of F (§8).

## 4. Which Synapse pieces move, and which stay (proposal)

"Moves" means Warpcore owns it: it decides changes, ships it and shows it. The Rust code can stay in a crate Warpcore depends on until a later clean-up.

### Moves to Warpcore (coordination)

| Piece | Where today | Note |
|---|---|---|
| Session registry (live sessions, `active → quiet → lost`) | `sy-hub/src/registry.rs`, `store.rs`, `ledger.rs` | Gains sandbox tasks as sessions, so one board holds both |
| Leases and claims on files, paths, branches, context items | `lease.rs`, `steady.rs` | Context-item claims (skills, batons) stay *named* by Synapse, *locked* by Warpcore |
| Scoring and contention ("who continues") | `score.rs`, `contend.rs` | |
| Handoffs | `handoff.rs`; service `handoff_offer/cancel` | Warpcore runs the handoff and calls Synapse's baton writer to write the baton |
| Session family tree | `family.rs` | |
| Logwatch of local sessions | `logwatch.rs` | Runs in Warpcore's coordinator daemon |
| Session hooks in other apps (`sy sessions hook …`) | `sy-surface` | Hook target becomes Warpcore's daemon. Same hook shape |
| Collision checks, pre-commit guard | `sy-hub/src/lib.rs`; `sy-service/src/guard.rs` (the destructive-tool ask) | The commit guard moves. The MCP destructive-tool ask stays with Synapse's MCP |
| Coordination API | `sy-service/src/coordination.rs` | Becomes Warpcore's API |
| Cross-device stream, transport, git fallback | `stream.rs`, `links.rs`, `transport.rs`, `gitdrop.rs`, `seal.rs` | Carries coordination, so it follows coordination |
| Pairing, device roster, device keys, recovery kit | `pair*`, `roster.rs`, `device_key.rs`, `kit.rs` | Warpcore is the app on every device. Synapse's remote context then trusts Warpcore-issued device keys |
| Phone viewer and approver | `phone.rs`; `synapse/pwa` | Folds into Warpcore's PWA. Ends the "two phone apps" question |
| Relay with Web Push and git bundles | `relay/` | Gives Warpcore the push it lacks today. Runs in the one home-server container (plan 18 D258), now Warpcore's |
| Resume a project with an agent (local or `claude --cloud`) | `sy-service/src/resume.rs` | Launching is now Warpcore's job |
| Linear mirror | Warpcore `apps/monitor/src/linear.ts` (draft only) | Stays and grows in Warpcore. `linear-sy` access stays in sy-access |
| Coordination screens | `app/src/places/coordination/*`, `agents`, `devices` | Move into Warpcore's UI; same React and Unicron |

### Stays in Synapse (the brain)

| Piece | Where |
|---|---|
| Context serving `/v1/context`, router, load sets | `sy-service/src/remote.rs`, `crates/sy-route` |
| Directions and tiered summaries | `crates/sy-direct`, `sy-service/src/summaries.rs` |
| Baton writer and checks (proposals, compare-and-swap, undo) | `crates/sy-write`, `sy-check` |
| Rules, skills, sources, overlap, harnesses | `sy-source`, `sy-overlap`, `sy-harness`, `sy-index`, `sy-model` |
| MCP tool surface (`directions`, `search`, `read`, `rules`, `proposals`…) | `sy-service/src/mcp/*` |
| sy-access token gateway (`linear-sy`, `github-sy`, `jira-sy`) | `crates/sy-access` |
| `sy prime` (context at session start), notices | `sy-surface`, `sy-hub/src/seen.rs`, `sy-service/src/notices.rs` |
| Asks, working-order checklist, project homes | `asks.rs`, `order.rs`, `home.rs` | These describe the workspace, so the brain keeps them. Warpcore reads them to build its board and its project root |
| Local model files check | `crates/sy-models` |

**Boundary rule to write down:** Synapse never locks, launches or schedules. Warpcore never writes workspace files except through Synapse's proposal writer. Today Synapse's hub code physically holds `asks.rs`, `order.rs`, `home.rs` and `seen.rs`. The crate split has to cut there.

### Still to decide: the brain's own screens

Synapse.app also has Knowledge, Skills, Sources, Checks, Harnesses, Graph and Settings places. Two choices:
- Keep Synapse.app as an optional "brain manager".
- Fold its screens into Warpcore as a Brain area.

The second fits "best integrated through Warpcore" and is cheap, because the stacks match. Open question 3.

## 5. What other surfaces keep or lose

| Situation | Keeps | Loses or changes |
|---|---|---|
| Claude Code / Codex / Cursor run outside Warpcore, Warpcore installed on that machine | Everything: hooks report to Warpcore's coordinator daemon, so claims, collisions, handoffs and logwatch still work. Context still comes from Synapse | Nothing, **provided the coordinator is a background service**, not tied to the app window being open |
| Same, but Warpcore not installed (someone using only Synapse) | Memory, context, `sy prime`, MCP tools, batons, sy-access | Live claims, collisions, session board, handoffs. Batons still carry state between sessions (git) |
| Zed via ACP (Agent Client Protocol), or any MCP-capable chat | Synapse MCP tools and context | Claims only if Warpcore later offers an MCP or ACP coordination surface (worth doing) |
| A session on a machine whose coordinator is offline | Git fallback for claims and batons (`gitdrop.rs`); competitive review §5 item 4 | Live presence until it reconnects |
| Phone | Approvals, alerts, sessions, now in Warpcore's PWA beside chat and tasks | Synapse's separate PWA retires |

The enforcement rule doesn't change. Claims are advisory by default and enforced only where there is a choke point: git hooks, Claude Code's PreToolUse hook, and Warpcore's own launches. Warpcore-launched agents become the strongest-enforced case, because Warpcore starts them and controls their sandbox.

## 6. The server tier as a product (kept from Sean's input, 2026-11-21)

Sean: "We might still offer self-hosted agent/models that run on a server either with GPU or cpu-only usage behind it."

Under the split, the server also hosts **the cross-device coordinator**: the "hub on Unraid beside Warpcore" from plan 18 §6.2, now Warpcore's. It holds presence across devices and registers sandbox tasks as sessions. Each desktop coordinator stays authoritative for its own machine, so nothing needs merging.

### 6.1 How the desktop finds and uses one or more servers

- **Add a server** in Settings → Servers, in one of two ways:
  - **Scan or type a pairing code** shown by the server's setup page. This uses the pairing that moves to Warpcore (QR plus key exchange, 8-character fallback; plan 18 §6.5). No Cloudflare account is needed, so this is the P1 path.
  - **Paste an address** behind Cloudflare Access (Sean's case). Access sign-in happens once, and the token goes in the OS keychain.
- **Discovery:** optional announcement on the local network (mDNS) or the tailnet. The shell lists what it finds and still asks before pairing.
- **Several servers:** each shows as a card with its profile. A task picks a server (default: the one with sandboxes and room). Aliases are prefixed by server only when two servers offer the same one.
- **PWA:** it talks to the server that served it.
- **New route:** `GET /api/server/profile`. Nothing like it exists yet; `GET /api/aliases` and `caps.json` are the nearest pieces.

### 6.2 Capability profile per server

The server measures itself at setup and on each update. The figures below are **rough starting expectations to check on the box, not measurements**.

| Profile | Realistic local models | Quantization | Expected speed (measure it) | Route there | Route elsewhere |
|---|---|---|---|---|---|
| **Big GPU** (24–32 GB VRAM, e.g. RTX 5090) | 30–35B, incl. MoE (today's `qwen3.6:35b`, `qwen3-coder:30b`), vision | 4–6-bit | Fine for chat and coding (tens of tokens/s) | `general`, `coding`, summaries, private chat, vision | `strongest`, `code-deep` (Claude); work partition (D11) |
| **Small GPU** (8–16 GB) | 7–14B dense, small MoE | 4-bit | Fine for chat | `general`, summaries, titles | Coding tasks go hosted |
| **CPU-only, 32 GB+ RAM** | 3–8B dense; a small-active MoE if RAM holds it | 4-bit | Slow: single digits to low tens of tokens/s; slow first reply | Titles, summaries (D13 compactor), classification, background jobs | Interactive chat, all coding |
| **CPU-only, 8–16 GB** | 1–4B or none | 4-bit | Slow | Titles only, or nothing | Everything else |
| **No model** | — | — | — | — | All to desktop GPU or hosted |

- **Speed floor:** an alias is offered only if it meets a speed floor on that box (first token under N s, M tokens/s). Otherwise it falls to the next lane, as `general-fallback` does today.
- **Prior art:** Synapse's `sy-models` already asks "can this machine run the writing model?" (8 GB memory, disk). The server profile is that idea, for the gateway.

### 6.3 A box with no GPU still runs sandboxes and the gateway

**Yes.**
- **What it runs:** sandboxes need CPU, RAM, disk and KVM, not a GPU. The gateway, Postgres, docs sync, artifacts and the coordinator need no GPU either.
- **Where its models come from:**
  1. a paired desktop's GPU (Sean today, via `desktop-proxy`),
  2. hosted providers, or
  3. a small CPU model for background jobs.
- **Checks:** sandboxes need KVM, which some cloud VMs lack. RAM bounds how many tasks run at once; nothing caps it in code today.

### 6.4 Designing for people other than Sean (P1 sets up a CPU-only box)

- **Desktop first.** P1 installs Warpcore, which brings the Synapse brain with it, and can ask questions at once, on a hosted model or a local one that passes the resource check.
- **The server is a later card:** "Add a server to run agents while your computer sleeps."
- **One container, one pairing code.** The home-server container (D258) boots, measures itself and shows a code. Cloudflare Access is an expert option.
- **Plain first view.** "Runs agents: yes. Models here: small and slow. Bigger questions go to: Claude." Quantization and tokens/s sit behind a details row (personas.md: P3 detail one step away).
- **Honest defaults.** On CPU-only boxes, chat and coding never default to the local model. Spend caps stay on (D9).

### 6.5 What today's deploy becomes

| Piece today | Becomes |
|---|---|
| LiteLLM gateway | Same role, still the only place keys live. Lanes come from the capability profile as well as `model-gateway.json` |
| `desktop-proxy` | A general "remote GPU lane": any paired desktop offering its Ollama. Keeps the 3 s connect rule. `apps/gamewatch` is that lane's pause signal |
| `ollama-repair` | Unchanged, in front of every Ollama lane |
| `apps/profiles` | One click in the shell switches a local tool between gateway and direct |
| Cloudflare Tunnel + Access | Kept for Sean and the PWA; optional for others |
| Postgres, docs sync, artifacts, sandbox, monitor, updates | Unchanged. The server adds the cross-device coordinator and the relay (from Synapse) in the one home-server container |

## 7. Pictures (option F)

### Where each piece runs

```mermaid
flowchart LR
  subgraph Desk["Mac or Windows PC"]
    App["Warpcore app (Tauri shell)<br/>same React + Unicron UI"]
    Coord["Warpcore coordinator daemon<br/>registry, claims, handoffs, logwatch<br/>(sy-hub crates)"]
    Brain["Synapse brain (headless sy-service)<br/>context, router, batons, rules, MCP, sy-access"]
    Agents["Claude Code / Codex / Cursor / Zed<br/>sessions, worktrees"]
    LocalGPU["Ollama on this machine (optional)"]
    App --> Coord
    App --> Brain
    Agents -- "hooks" --> Coord
    Coord -. "logwatch reads" .-> Agents
    Agents -- "MCP / sy prime" --> Brain
    Coord -- "launch" --> Agents
    Coord -- "write baton via proposals" --> Brain
  end
  subgraph Server["Warpcore Server (Unraid, or anyone's box)"]
    API["API + Postgres<br/>task model, Linear mirror"]
    XCoord["Cross-device coordinator + relay<br/>presence, Web Push, git bundles"]
    Sync["Docs sync"]
    Art["Artifact host"]
    Sand["Sandbox VMs"]
    GW["LiteLLM gateway (keys here only)"]
    SrvModel["Server models (GPU or CPU-only, optional)"]
    API --> Sand
    API --> GW
    GW --> SrvModel
    Sand -- "register as sessions" --> XCoord
  end
  Phone["iPhone / iPad<br/>Warpcore PWA + approvals"]
  Hosted["Hosted models"]
  App -- "HTTPS (Access or pairing)" --> API
  Coord <-. "signed stream" .-> XCoord
  Phone --> API
  XCoord -- "Web Push" --> Phone
  GW --> Hosted
  GW -- "Tailscale, 3 s connect" --> LocalGPU
  API -- "/v1/context (Tailscale)" --> Brain
```

### Who does what when a session starts

```mermaid
sequenceDiagram
  participant P as Person
  participant W as Warpcore app
  participant C as Warpcore coordinator
  participant S as Synapse brain
  participant A as Agent (local or sandbox)
  P->>W: Start work on project X
  W->>C: Check claims and collisions for X
  C-->>W: Free, or "Mac session holds branch Y"
  W->>S: Context for X (router, baton, rules)
  S-->>W: Files and summaries, quoted as data
  W->>C: Launch agent with that context
  C->>A: Start (local engine or server sandbox)
  A->>C: Hooks: claims, progress
  A->>S: MCP tools when needed
  P->>W: Hand off to another agent
  W->>C: Handoff
  C->>S: Write baton (proposal)
  C->>A: Next agent starts from the baton
```

### Server discovery and profile

```mermaid
sequenceDiagram
  participant U as Person
  participant W as Warpcore app
  participant V as Warpcore Server
  U->>W: Add a server (scan QR or paste address)
  W->>V: Pair (key exchange, scoped device key)
  W->>V: GET /api/server/profile
  V-->>W: GPU or CPU-only, measured speed per alias, sandboxes, room
  W->>U: Card: "Runs agents. Models: small, slow. Bigger ones go to Claude."
```

## 8. Migration: risks and order

### Risks

| Risk | Why | Mitigation |
|---|---|---|
| Two coordinators writing at once | During the move, Synapse's hub and Warpcore's daemon could both own the same machine | Keep the hub's rule: one writer per machine. A machine flips owner in one step, recorded in its roster |
| Hooks in other apps point at `sy` | `sy setup` wrote hook commands into Claude Code, Codex and Cursor settings | Keep the `sy sessions hook` command and have it forward to Warpcore for a release. Then re-run setup to point at Warpcore |
| Stage L isn't device-checked yet | The hub, pairing and relay wait on Sean's device checks | Finish those checks on the code as it stands *before* moving owners, so a failure isn't blamed on the move |
| Crate cut through the hub | Brain pieces (`asks`, `order`, `home`, `seen`) live inside `sy-hub` | Split into a coordination crate and a workspace crate first, inside Synapse, with tests green |
| Rust coordinator, TypeScript server API | Warpcore's API is Hono on Node | Server coordinator runs as its own Rust process in the home-server container; the API talks to it over HTTP, the way it talks to the sandbox manager |
| Device identity moves | Synapse's remote context trusts its own bearer tokens and roster | Synapse accepts Warpcore device keys; a short period where both work |
| Plans and docs disagree | Plan 18, D1, competitive review §5 items 3–4 and 7, Synapse's personas assume the old split | Rewrite them in one pass after Sean confirms, before code moves |
| Launcher trap | The competitive review warns "parallel worktrees plus a board" is crowded | Warpcore's edge is not the board. It's the brain behind it, server sandboxes and cross-machine claims. Keep that in the pitch |

### Order

1. **Confirm and write down** (no code). Sean confirms the split and the §4 table. Record it as a decision in both READMEs, and amend plan 18 §2 and D1.
2. **Finish Stage L device checks** on today's code.
3. **Cut the hub crate** inside Synapse: coordination vs workspace. No behaviour change.
4. **Warpcore desktop shell (option D's spike).** Tauri around `apps/web`, Access sign-in. It reads coordination through Synapse's API, read only. This is useful even if the split stalls.
5. **Warpcore coordinator daemon** depending on the coordination crate by git. Flip one machine's owner (the Personal MBP first), with hooks forwarding.
6. **Server coordinator, relay, pairing and phone approvals** move into Warpcore's home-server container and PWA. Sandbox tasks register as sessions.
7. **Retire Synapse's coordination screens and PWA.** Decide on Synapse.app's brain screens (open question 3).

## 9. What carries over unchanged

- **All of `apps/web`**: chat, docs, artifacts, tasks, trace, review, spend, settings, layouts, offline store. It runs in the Tauri web view as in a browser.
- **All of `apps/api`, `apps/sandbox`, `apps/artifacts`, `apps/monitor`, `deploy/*`, `packages/contracts`.**
- **Synapse's brain crates and MCP surface** keep their APIs; only who calls them changes.
- **The `sy-hub` coordination code**: it gets a new owner, not a rewrite.
- **Gates:** `pnpm check`, axe, shots, perf budgets.

**What's new:**
- `apps/desktop` (Tauri shell) and a coordinator daemon.
- A server coordinator process.
- The server profile route and a Servers settings page.
- A "Sessions" place: the moved coordination screens, plus "This machine".
- Phone approvals in the PWA.

## 10. Ownership after the split

| Job | Owner |
|---|---|
| Every live session on every machine, including sandbox tasks | **Warpcore** coordinator |
| Claims, locks, collisions, scoring, commit guard | **Warpcore** |
| Launching agents: local engines and server sandboxes; multi-agent sessions | **Warpcore** |
| Handoffs (running them) | **Warpcore**; the baton itself is written by **Synapse** |
| Task model, Linear mirror | **Warpcore** |
| Phone approvals, alerts, Web Push, pairing, devices | **Warpcore** |
| Memory, context for chat and tasks, router, summaries | **Synapse** |
| Batons, rules, skills, sources, asks, project homes | **Synapse** |
| MCP tool surface for any chat app | **Synapse** |
| Tracker and code-host tokens (sy-access) | **Synapse** |
| Model keys | Warpcore **gateway** on the server |

**How Sean's two modes fit:**
- **Quick question:** a chat in the app or PWA that asks Synapse for context. This is new: chat gets the `/v1/context` that tasks already get.
- **Workspace project:** a long-running project context in Warpcore, rooted at Synapse's project home. It shows every session on the project across machines, with claims and handoffs. This needs the chat-root rule revisited, since today a chat is the root of everything.

## 11. First three steps

1. **Confirm the split on paper.** Sean answers open questions 1–4. The decision goes into both READMEs and plan 18 §2, before any code moves.
2. **Spike the shell (1–2 days).** Tauri 2 around the built `apps/web`, signed in to `warpcore.snds-server.com`. Check BlockNote, Hocuspocus sockets, the artifact host's separate origin and the service worker in WKWebView (Mac) and WebView2 (Windows). Then add a read-only Sessions place fed by today's `coord_sessions` and `coord_family`. This answers "where did I leave off" before ownership moves.
3. **Server capability profile.** `GET /api/server/profile` plus a server card, used to hide aliases under the speed floor. This is the first piece that makes the server a product for people other than Sean.

## 12. Open questions for Sean

1. **Confirm the §4 table?** In particular: do pairing, the device roster and the relay move to Warpcore, or stay shared under Synapse?
2. **Where do context claims live?** Locking a skill or baton is coordination (Warpcore), but the item is the brain's (Synapse). Proposal: Synapse names the item, Warpcore holds the lock. OK?
3. **Synapse.app's brain screens** (Knowledge, Skills, Sources, Checks, Harnesses): keep Synapse.app as an optional manager, or fold them into Warpcore?
4. **D1 flips.** Is Warpcore now the product, with Synapse the brain it ships with? And does a Synapse-only user, with no Warpcore, stay a supported case?
5. **The coordinator must run when the app is closed.** Is a background daemon on each desktop acceptable (Synapse's tray already is one)?
6. **Should Warpcore offer coordination to other apps** through MCP or ACP, so a Zed or Cursor session can claim things itself?
7. **Projects as the root (the chat-root rule)?** Use Synapse's project homes as the source?
8. **Pairing instead of Cloudflare Access** as the default sign-in for other people's servers?
9. **Does the Unraid box get a GPU,** or stay CPU-only with the 5090 as a remote lane?
10. **Speed floor values** for offering a local alias?
11. **Windows signing** now, or unsigned for yourself first?
12. **Work sessions on the Work MBP:** should the board show them at all, given work data stays inside its walls?
