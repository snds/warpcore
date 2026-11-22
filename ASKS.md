# Asks

Questions waiting on a person. Each open ask has a decide-by date, a recommendation and its
tradeoffs. When one is answered, it is ticked here, and the answer becomes a row in
[DECISIONS.md](DECISIONS.md) that names the options not taken.

These four come from the 2026-11-21 agent-surfaces teardown
([design-and-journeys.md §K](docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#k-open-decisions-for-sean),
[interface-options.md](docs/research/2026-11-21-agent-surfaces/reports/interface-options.md),
[synapse-integration.md](docs/research/2026-11-21-agent-surfaces/synapse-integration.md)). Warpcore owns
K1–K3. K4 is about Synapse.app's own screens, so Synapse owns it, and the line below points there.

## Answered 2026-11-21

All three answered in session; the decision rows are [D14](DECISIONS.md#d14), [D15](DECISIONS.md#d15) and [D16](DECISIONS.md#d16).

- [x] **K1 · Confirm the split: Warpcore is the coordinator, and Synapse is the brain.** Warpcore starts and hosts agents, runs multi-agent work, and owns the session board, handoffs, locks, tasks, the Linear mirror, pairing and phone approvals. Synapse runs with no window and serves memory, context, notes, rules, skills, MCP tools and tokens to any chat app. -- decide by: 2026-11-28 <a name="k1"></a>
  <!-- ask id=k1 kind=decide who=sean since=2026-11-21 answered=2026-11-21 answer="split, and Synapse keeps a management UI and tray service (D14)" by=sean via=session options="split as proposed (option F) | keep coordination in Synapse, with Warpcore as a client (option D, today's D1) | merge both into one app (option E)" rec="split as proposed (option F)" -->
  - **Recommendation: split as proposed (option F).** One app is where the user starts their day. One background coordinator per computer sees every local session, whichever app started it. Synapse's brain stays usable by Claude, Cursor, Zed and the others.
  - **Cost of the recommendation:** ownership of about 20,000 lines of Synapse's Rust coordination code (`sy-hub`: registry, leases, scoring, handoffs, event stream, pairing, relay) moves to Warpcore. It moves as a package dependency, not a rewrite. Synapse's Stage L phase L5 was built as Synapse's own work, so its open device checks run before ownership moves. During the move, two coordinators must never write at once, so each computer switches owner in one step.
  - **Option D (keep coordination in Synapse):** no migration. But the user lives in two apps, phone approvals are split between Synapse's phone app and Warpcore's, and Warpcore can't start an agent on the Mac without asking Synapse.
  - **Option E (merge into Synapse.app):** one app, but it ties the brain to one window. It also means merging Synapse's Rust service with Warpcore's TypeScript API and two update paths.
  - **Synapse points here:** its K4 ask and its new Stage L phase (L8) depend on this answer.

- [x] **K2 · Flip D1: Warpcore is the product, and Synapse is the brain it ships with. Are Synapse-only users still supported?** Today [D1](https://github.com/snds/workspace/blob/main/07-projects/32-warpcore/README.md#L37) says "Synapse is the product; Warpcore is its first client". -- decide by: 2026-11-28 <a name="k2"></a>
  <!-- ask id=k2 kind=decide who=sean since=2026-11-21 answered=2026-11-21 answer="two products, each works alone; Warpcore gets a lightweight workspace system (D15)" by=sean via=session options="flip, and keep Synapse-only use supported | flip, and support Synapse only inside Warpcore | keep D1 as it is" rec="flip, and keep Synapse-only use supported" -->
  - **Recommendation: flip, and keep Synapse-only use supported.** People who never install Warpcore keep Synapse's MCP tools, session-start hooks, batons and surface profiles in Claude, Cursor, Codex and Zed. They lose live locks and the session board, which need Warpcore's coordinator.
  - **Cost of the recommendation:** Synapse keeps a stable API that two kinds of caller use: Warpcore and third-party chat apps. Synapse's brain API (M2 in the integration spec) must be versioned from day one.
  - **Flip, Warpcore only:** a smaller surface to test, but it breaks the teardown's finding that Synapse's value is being usable from any chat app, and it strands today's Claude Code and Cursor wiring.
  - **Keep D1:** contradicts K1's split, so it only makes sense if K1 is option D.
  - Depends on K1.

- [x] **K3 · Context claims: Synapse names the item, and Warpcore holds the lock.** A "claim" stops two workers changing the same part of the workspace (a skill, a baton, a decision) at once. -- decide by: 2026-11-28 <a name="k3"></a>
  <!-- ask id=k3 kind=decide who=sean since=2026-11-21 answered=2026-11-21 answer="Synapse names, Warpcore locks (D16)" by=sean via=session options="Synapse names, Warpcore locks | Synapse names and locks context items | Warpcore names and locks everything" rec="Synapse names, Warpcore locks" -->
  - **Recommendation: Synapse names the item, and Warpcore holds the lock.** Synapse is the only thing that understands the workspace's structure, so it gives each item a stable id. Warpcore already holds the locks on files and branches, so one lock table covers everything, and a single scoring rule decides who waits.
  - **Cost of the recommendation:** Synapse needs a "name this context item" call in its brain API (S1 in the integration spec), and Warpcore's lock table gains a third target kind.
  - **Synapse names and locks:** two lock holders. A worker could hold a file lock in Warpcore and be refused a context lock by Synapse, with no single place to see why.
  - **Warpcore names and locks:** Warpcore would have to parse the workspace itself, which breaks the rule that only Synapse reads and writes it.
  - Depends on K1.

## Answered 2026-11-22

- [x] **K5 · Where does Warpcore's lightweight workspace keep its files?** Answered 2026-11-22 as [D19](DECISIONS.md#d19). Found at T2's phase start ([T2-start.md](docs/plan/T2-start.md)). D18 makes it Synapse's blank workspace, which is files; D17 puts each project in a folder on each computer; but today only the server runs Warpcore, and it can't read a Mac's folders until the desktop shell and coordinator exist (T4, T5). T2.3 waits on this. -- decide by: 2026-12-05 <a name="k5"></a>
  <!-- ask id=k5 kind=decide who=sean since=2026-11-21 answered=2026-11-22 answer="each project folder, synced through a server copy, plus a workspace project beside the projects for the baseline workspace (D19)" by=sean via=session options="in each project folder, synced through a copy on the server | in each project folder only, read by the computer's coordinator | in the server's database, shown as files when exported" rec="in each project folder, synced through a copy on the server" decide_by=2026-12-05 -->
  - **Recommendation: in each project folder (`~/Projects/<project>/`), synced through a copy on the server.** It's how your workspace works today: files on every computer, a copy on GitHub. Each computer reads its own folder, so it works offline; the phone and the web read the server's copy, so they work while the Mac sleeps. Adding Synapse later finds the same files and ids (D18).
  - **Cost:** a sync step (git, or the coordinator's own), and its conflicts, which T5's claims already have to handle for repos.
  - **Each folder only, read by the coordinator:** simplest and private, but the phone and the web see nothing while that computer sleeps, and nothing works until T4 and T5 ship.
  - **The server's database:** works everywhere at once and needs no sync, but the notes aren't files on your computers, so Obsidian, editors and agents can't read them, and moving to Synapse means an export.

## Owned elsewhere

- **K4 · Synapse.app's screens: fold the brain screens into Warpcore, keep Synapse.app until they match, and retire its Coordination and Devices places.** Synapse owns this ask: [asks.md#a-k4-synapse-app-screens](https://github.com/snds/workspace/blob/main/07-projects/26-synapse/asks.md#a-k4-synapse-app-screens). Decide by 2026-11-28. It depends on K1.
