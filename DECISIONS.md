# Decisions

Newest at the bottom. Each row has a permanent anchor (its id in lower case), so a link lands on the
row. Every row from D14 on records what was **not** chosen, so the next agent doesn't re-argue it. A
decision that replaces another says "supersedes Dn"; the old row stays.

D1–D13 moved here word for word on 2026-11-21 from the vault's
[07-projects/32-warpcore/README.md](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/README.md#decisions),
which now points here. They predate the rule about recording rejected options, so they have no
Rejected column. Ids like `dec-05` refer to the tracker's decision rows from 2026-11-03.

## D1–D13 (2026-11-03 to 2026-11-12)

- **D1 (2026-11-03):** Synapse is the product; Warpcore is its first client, shipped as a separate module. **Superseded by [D15](#d15).** <a name="d1"></a>
- **D2 (2026-11-03):** own repo `snds/warpcore`, **private**. <a name="d2"></a>
- **D3 (2026-11-03):** design system is Unicron; gaps go through Unicron's promotion process (its D17), never a fork. <a name="d3"></a>
- **D4 (2026-11-03):** editor is BlockNote's MPL-2.0 core; no GPL-3.0 XL packages; own agent-editing layer (tracker `dec-09`). <a name="d4"></a>
- **D5 (2026-11-03):** API in TypeScript (Hono on Node), calling Synapse through `sy-service` (`dec-04`). <a name="d5"></a>
- **D6 (2026-11-03):** sync server is Hocuspocus, self-hosted (`dec-06`). <a name="d6"></a>
- **D7 (2026-11-03):** engine order Claude Code, then Codex, then OpenHands (`dec-05`). <a name="d7"></a>
- **D8 (2026-11-03):** job policy default is auto: Urgent jobs migrate during gaming, everything else pauses (`dec-03`). <a name="d8"></a>
- **D9 (2026-11-03):** frontier spend cap is a setting, $0–$50/day (default $10), per task $0–$10 (default $2) (`dec-02`). <a name="d9"></a>
- **D10 (2026-11-03):** phone offline is read-only (`dec-07`). <a name="d10"></a>
- **D11 (2026-11-03):** hosted open-model fallback is a bring-your-own-account setting; none connected means Claude; work sessions always Claude (`dec-08`). <a name="d11"></a>
- **D12 (2026-11-08):** one-click updates as [update-form-proposal_2026-11-08](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/notes/update-form-proposal_2026-11-08.md) lays out, with these answers and changes: <a name="d12"></a>
  1. **Private images:** a read-only ghcr.io token (packages:read), held only in the helper's Docker login on Unraid: never in git, `deploy/.env` or the browser. Revisit at v1 if Warpcore ships to others.
  2. **Three images, one update:** (a), extend the helper. A stack lists several images. One Update runs a *before* step, pulls all three, checks every digest, recreates them together, then runs an *after* step. If any pull or check fails, nothing is recreated. This goes to the Synapse updates session (snds/app-updates).
  3. **Migrations:** w7-01 has landed, so back up from the start. The *before* step is `backup.sh once`, and Update stops if it fails. Settings names the backup that goes with each version, so going back means `restore.sh` plus the older digests. No automatic rollback.
  4. **Running tasks:** refuse, and name them. Tasks that hold a VM count as running, paused ones included. Once Update starts, the API starts no new task until the stack is back.
  5. **Gateway stack:** left out; its upstream images stay pinned and updated by hand.
  - **Changes to the plan:**
    - **Publish only after CI passes on that commit**, same rule as deploys today.
    - **The server keeps its checkout.** `compose.yaml`, the backup scripts, `gateway/aliases.json`, and `provider-admin` and `ollama-repair` (Warpcore's own code, mounted from `src/`) aren't in any image. `latest.json` gains `byHand: true` when any of those changed since the running version, and Settings then shows the `git pull` + `up -d` command instead of Update.
    - **The *after* step is the sandbox self-test** (`node dist/selftest.js`). A failure shows in Settings, with the backup named.
- **D13 (2026-11-12):** a chat compactor, a task outcome rule and a status block, as [compactor-proposal_2026-11-12](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/notes/compactor-proposal_2026-11-12.md) lays out. Sean's answers ("go with your suggestions for Q1–Q4"): <a name="d13"></a>
  1. **Where it goes:** the compactor lands before real conversations matter, beside w7-01's backups. The outcome rule lands inside W4, before w4-07's exit check.
  2. **Which alias writes summaries:** the cheapest one that passes test CP-f, local first for personal conversations. Work conversations stay on Claude (D11).
  3. **Thresholds (80, 85, 95%):** fixed to start. They become settings only if CP-f shows one alias needs different numbers.
  4. **Status block:** sent only on a turn where something changed.
  - **Not checked against the code.** The proposal was written from the baton and checklist. Warpcore's own session checks it against `apps/api/src/engines/` first and keeps anything that already exists.
- **Proposed:** gaming mode instead of gaming off: CPU lane on spare cores, optional small GPU lane per game, per-game profiles measured from play (`inf-11`, `inf-12`).

## From D14 (2026-11-21 on)

| ID | Date | Decision | Why | Rejected |
|---|---|---|---|---|
| D14 <a name="d14"></a> | 2026-11-21 | **Warpcore is the coordinator; Synapse keeps its own management app and tray service for the brain.** Answers [K1](ASKS.md#k1). Warpcore starts and hosts agents, runs multi-agent work, and owns the session board, handoffs, locks, tasks, the Linear mirror, pairing and phone approvals. Synapse keeps a management UI and a system-tray service whose job is the second brain's upkeep: keeping it idempotent (the same request always reaches the same right place), offering the best path to skills, tools and context, and running the autonomous checks that keep the brain in the right shape for agents. | Sean, 2026-11-21: "Use your proposal option, however, I want synapse to retain a management UI and system tray service to help manage and facilitate second brain idempotence, offering best path to skills, tools, context, etc. The brain still needs autonomous systems to keep it in the correct shape for agents." One app runs the work; the brain still needs its own caretaker. | Keep coordination in Synapse with Warpcore as its client (option D, D1 as written). Merge both into one app (option E). Make Synapse a windowless brain with its screens folded into Warpcore (the teardown's proposal for Synapse's side). |
| D15 <a name="d15"></a> | 2026-11-21 | **Supersedes [D1](#d1). Warpcore and Synapse are two products. Each works alone, and they work best together.** Answers [K2](ASKS.md#k2). Synapse stays its own product: brain upkeep, harness and tool support and generation, and the health systems and checks, built to work with Warpcore. Warpcore ships a lightweight built-in workspace system, built on the basic workspace layout, so a Warpcore user can run without Synapse, use Synapse, or bring their own workspace system. | Sean, 2026-11-21: "Synapse can still be its own product with maintenance tooling, harness and tool support and generation that works WITH Warpcore, and the health systems/checks/etc. A lightweight version for Warpcore could be built using the basic workspace system so that Warpcore users can still run without synapse or can use their own workspace system independently." Neither product holds the other hostage. | Flip D1 so Synapse is only the brain Warpcore ships with (the teardown's proposal). Support Synapse only inside Warpcore. Keep D1 as written. |
| D16 <a name="d16"></a> | 2026-11-21 | **Context claims: the brain names the item, and Warpcore holds the lock.** Answers [K3](ASKS.md#k3). With Synapse, Synapse gives each context item (a skill, a baton, a decision) a stable id, and Warpcore's one lock table covers files, branches and those items, with one scoring rule deciding who waits. | Sean, 2026-11-21 (picked the recommendation). Only the brain understands the workspace's structure; one lock table means one place to see why a worker is waiting. | Synapse names and locks context items (two lock holders). Warpcore names and locks everything (Warpcore would parse the workspace itself). |

| D17 <a name="d17"></a> | 2026-11-21 | **A project, not a conversation, is the root, and each project is a folder in the user's Projects folder.** Answers the TRD's [projects-as-root question](docs/plan/TRD.md#open-questions) (the teardown's K7). Deleting a conversation never deletes a project's tasks or docs. A project lives at `/Users/<name>/Projects/<project>` on a Mac (`C:\Users\<name>\Projects\<project>` on Windows). Its repos are cloned inside it, the way Sean's projects already sit in `~/Projects`. Conversations can sit outside any project until "Continue in project" moves them in. | Sean, 2026-11-21: "that is how I'd like to consider it. We'll want the folder location to match how we've been using the ~/Users/[name]/Projects folder where projects can be housed and their repos cloned." People think in projects, and the folder on disk should match the project in the app. | Keep the chat-root rule (a conversation owns its docs and tasks, and deleting it deletes them). A project with no folder of its own, only a list of repos. |
| D18 <a name="d18"></a> | 2026-11-21 | **Warpcore's lightweight workspace starts from Synapse's blank workspace.** Answers the first half of the TRD's [lightweight-workspace question](docs/plan/TRD.md#open-questions). Warpcore's built-in workspace is the blank workspace Synapse offers new users ([Synapse plan 18 §7.3](https://github.com/snds/synapse/blob/main/docs/plan/18-workspace-layers.md#73-a-blank-workspace), [D263](https://github.com/snds/synapse/blob/main/docs/plan/decisions.md#d263)). It meets the baseline's skeleton and holds nothing else. Context items keep the same names in both, so a user who later adds Synapse keeps their workspace and their locks. | Sean, 2026-11-21: "My expectation is that we'd use the default empty workspace that is offered to users in Synapse." One layout means no migration from lite to Synapse. | A Warpcore-only layout. Naming items by a hash of their text. |

| D19 <a name="d19"></a> | 2026-11-22 | **The lightweight workspace lives in files: a workspace project beside the projects, and each project's own notes in its folder, synced through a copy on the server.** Answers [K5](ASKS.md#k5). The person's baseline workspace (Synapse's blank workspace, D18: their own memory, rules and skills) is a project of its own, a folder in their Projects folder next to the others (`~/Projects/workspace/`). Each project keeps its own notes in its own folder (D17). Every computer reads its folders directly, so it works offline; a copy on the server lets the phone and the web read them while the computer sleeps. | Sean, 2026-11-22: "Yes, but there needs to be a workspace directory project to house the new baseline workspace that lives alongside the projects themselves." The same files every tool can read, and nothing to export when Synapse is added. | Each folder only, with nothing on the server. Notes in the server's database. |

**Still open (decide by 2026-12-05):** how a user's own workspace system plugs in as a brain
provider. See the TRD's [open questions](docs/plan/TRD.md#open-questions).
