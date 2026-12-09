# Project context digest

<!-- Step zero (gate C0). `design-harness.py context <project>` fills "Sources found" and leaves
the rest for the agent. Every claim below ends with its source in brackets, such as
[README.md#L12] or [workspace 07-projects/foo/SESSION-STATE.md]. A claim with no source fails
C0-DIGEST. Write "none found" rather than guess. -->

## Purpose

- Warpcore is Synapse's web surface: one place to chat with local and frontier models, edit live documents, and run coding tasks, on a phone, an iPad, a Mac, or the Windows desktop [README.md#warpcore].
- Since D15 it is a product of its own: it works without Synapse through a lightweight built-in workspace, and works best with it [DECISIONS.md#d15].
- Warpcore is the coordinator: it starts and hosts agents, runs multi-agent work, and owns the session board, handoffs, locks, tasks, the Linear mirror, pairing, and phone approvals [DECISIONS.md#d14].
- The project, not the conversation, is the root, and each project is a folder in the person's Projects folder [DECISIONS.md#d17].

## Users and roles

- P2 Practitioner is Sean: about 15 sessions on 3 machines, who needs to find his place in a minute on Monday [docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#j3-monday-morning-where-did-i-leave-off].
- P1 Newcomer and P3 Expert are the other two personas; every journey is written for all three [docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#i1-journey-summary].
- The interface must be designed for people other than Sean, too [AGENTS.md#ux-always-on].
- A shared computer gives each person their own account and their own Warpcore [DECISIONS.md#d20].
- Roles in the model: ROLE-newcomer, ROLE-practitioner, ROLE-expert [design/model/roles.yaml].

## Jobs

- Eleven journeys, J1 to J11: quick question with memory, start a project, Monday morning, phone triage, several workers without clashes, issue to PR with Linear in step, add a computer, plugins, capture, clean up sprawl, linked projects [docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#i1-journey-summary].
- The worst pains today are Monday morning and cleaning up sprawl for the practitioner, and adding a computer for the newcomer, each scored 5 of 5 [docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#i1-journey-summary].
- The phone is a remote with five verbs: start, watch, decide, steer, check [docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#h-phone-and-ipad].
- Adopted as JOB-01 to JOB-11 [design/model/jobs.yaml].

## Constraints

- Use Unicron components and tokens; never hard-code colors, spacing, or radii in app code [AGENTS.md].
- Design-system gaps go through Unicron's promotion process, never a fork [DECISIONS.md#d3].
- Every app looks the same and only the accent differs: Warpcore's theme is 10 accent slots, 5 per ground [apps/web/src/warpcore-theme.css].
- Say it in the fewest words; show state, not prose; context-heavy detail goes to logs and help [AGENTS.md#ux-always-on].
- A screen shows a state and an action, never a paragraph of reasons [APP_FLOW.md#app-flow].
- Four layouts: phone under 600 px, tablet 600 to 1023, desktop 1024 up, wide 1280 up [APP_FLOW.md#devices].
- `pnpm check` runs typecheck, token lint, word lint, contrast, tests, build, bundle budgets, the DSA ratchet, and axe; CI runs the same [package.json].
- Browser tests and screenshots never run on Windows [AGENTS.md].
- Performance budgets only tighten; raising one needs a reason in the commit [README.md#performance-budgets].
- Secrets never reach the browser bundle [AGENTS.md].
- A work conversation is never suggested into a personal project, and the reverse [docs/research/2026-11-21-agent-surfaces/design-and-journeys.md#b3-conversations-and-moving-one-into-a-project].

## Decisions

- D1 to D20 are in the repo; every row from D14 records what was rejected [DECISIONS.md].
- The editor is BlockNote's MPL-2.0 core with its own agent-editing layer [DECISIONS.md#d4].
- D10 (phone offline is read-only) was retired 2026-11-28: the phone queues sends offline [DECISIONS.md#d10].
- "Your own" brain is a small web service answering eight calls [DECISIONS.md#d20].
- Threads sit in the content area like Claude Projects; the sidebar lists projects only; notes became the project panel's Knowledge tab [workspace 07-projects/32-warpcore/SESSION-STATE.md].
- No decision is open [DECISIONS.md].

## In flight

- The newest work on `main` (2026-11-30): the Tauri 2.13 desktop shell, security audit fixes, phone top bar naming, and Synapse tray items G3, G4, G9, G13 [git log a16be87].
- Blocked on Yjs 14 stable: w2-05, w3-01, w3-02, w3-04, w5-03, and the doc half of w7-02 [workspace 07-projects/32-warpcore/SESSION-STATE.md].
- Approved but not built: the chat compactor, task outcome rule, and status block [DECISIONS.md#d13].
- Known gaps: no ESLint gate, no APCA contrast gate, no end-to-end flows in the gate set; ResizablePanes untested on a real iPad and a real screen reader [workspace 07-projects/32-warpcore/SESSION-STATE.md].

## Conflicts

- The README still says "Status: W0 skeleton", but main has merged pull requests up to #142 [README.md#warpcore].
- The workspace baton's last action is 2026-11-24, while main moved through PR #142 on 2026-11-30 [workspace 07-projects/32-warpcore/SESSION-STATE.md].
- The vault checklist is stale (snapshot 2026-11-05); the implementation plan wins [IMPLEMENTATION_PLAN.md].
- APP_FLOW and a comment in route.ts say `/` opens the newest chat, but the sidebar labels `/` as Home and the app renders Home there [apps/web/src/shell/sidebar.tsx].
- The design core makes Board a top-level place, but no `/board` route exists; the Board lives inside Home's task section [apps/web/src/chat/route.ts].
- The design core makes Library a tab inside each project, but the sidebar has a global Library at `/docs` [apps/web/src/shell/sidebar.tsx].
- The design core's state words "Waiting on you" and "Ready to check" became "Needs you" and "To review" in the built Home; the vocabulary follows the build [apps/web/src/home/home-board.tsx].
- Home ignores a failed task load: with no tasks it shows only the greeting, no error [design/screens/SCR-home/brief.md].
- All persona evidence for P1 and P3 is written by the team, not observed; only Sean's needs come from his own words [design/assumptions.yaml].

## Sources found

### Repo docs

- `APP_FLOW.md`: App flow
- `DECISIONS.md`: Decisions
- `IMPLEMENTATION_PLAN.md`: Implementation plan — Warpcore
- `README.md`: Warpcore
- `docs/a2ui-catalog.md`: A2UI catalog: which Unicron parts an agent may use
- `docs/brain/your-own.md`: Your own brain
- `docs/chat/tools.md`: Chat tools
- `docs/help/about.md`: About
- `docs/help/chat-workspace.md`: The chat workspace
- `docs/help/download-sources.md`: Download sources
- `docs/help/providers.md`: Providers
- `docs/help/tasks.md`: Tasks
- `docs/linear/mirror.md`: Linear mirror: the route Synapse answers
- `docs/plan/T1-start.md`: T1 phase start: projects as the root
- `docs/plan/T2-start.md`: T2 phase start: one brain, three providers
- `docs/plan/T3-start.md`: T3 phase start: the Linear mirror
- `docs/plan/TH-start.md`: TH phase start: Home, the project panel and Automations
- `docs/plan/TRD.md`: > Exported 2026-11-21 from the [engineering and design plan](https://claude.ai/artifact/EUazbYMSiEq6
- `docs/research/2026-11-21-agent-surfaces/README.md`: Agent surfaces teardown (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/design-and-journeys.md`: Warpcore: product design core (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/feature-map-notes.md`: Feature map notes (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/reports/agent-managers.md`: Agent managers in 2026: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/antigravity.md`: Google Antigravity: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/apple-notes-reminders-calendar.md`: Apple Notes, Reminders and Calendar as AI, capture and task surfaces (macOS 27)
- `docs/research/2026-11-21-agent-surfaces/reports/chatgpt.md`: ChatGPT for macOS: chat-side feature inventory (Codex excluded)
- `docs/research/2026-11-21-agent-surfaces/reports/claude-code-cli.md`: Claude Code CLI: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/claude-code-projects.md`: Claude Code Projects: teardown (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/reports/claude-desktop.md`: Claude Desktop: feature inventory (static analysis)
- `docs/research/2026-11-21-agent-surfaces/reports/claude-web-mobile.md`: Claude.ai on web, iOS and Android: feature inventory (delta from Desktop)
- `docs/research/2026-11-21-agent-surfaces/reports/codex.md`: OpenAI Codex: feature inventory (desktop app + CLI)
- `docs/research/2026-11-21-agent-surfaces/reports/copilot.md`: GitHub Copilot agent surfaces: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/cursor.md`: Cursor: AI agent and chat feature inventory (static analysis)
- `docs/research/2026-11-21-agent-surfaces/reports/extensibility.md`: Extensibility: a cross-tool taxonomy, and a model for Warpcore and Synapse (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/reports/gemini.md`: Google Gemini app: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/interface-options.md`: Warpcore's interface and the Warpcore / Synapse split (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/reports/linear-app.md`: Linear desktop app: feature inventory as an agent and work surface
- `docs/research/2026-11-21-agent-surfaces/reports/lmstudio.md`: LM Studio inventory for Warpcore
- `docs/research/2026-11-21-agent-surfaces/reports/nimbalyst.md`: Nimbalyst: feature inventory for Warpcore
- `docs/research/2026-11-21-agent-surfaces/reports/notion-ai.md`: Notion AI — feature inventory (for the Warpcore comparison)
- `docs/research/2026-11-21-agent-surfaces/reports/notion-calendar.md`: Notion Calendar (formerly Cron) — feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/obsidian.md`: Obsidian as an agent surface and as the workspace front end
- `docs/research/2026-11-21-agent-surfaces/reports/ollama.md`: Ollama desktop app: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/open-source.md`: Open-source agent chat surfaces and agent-session managers: feature survey
- `docs/research/2026-11-21-agent-surfaces/reports/open-webui.md`: Open WebUI: feature inventory for Warpcore
- `docs/research/2026-11-21-agent-surfaces/reports/perplexity.md`: Perplexity: feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/pm-surfaces.md`: Project-management surfaces for agent work
- `docs/research/2026-11-21-agent-surfaces/reports/raycast.md`: Raycast AI — feature inventory (for the Warpcore comparison)
- `docs/research/2026-11-21-agent-surfaces/reports/warpcore-today.md`: Warpcore today, and what Synapse offers it (2026-11-21)
- `docs/research/2026-11-21-agent-surfaces/reports/windsurf.md`: Windsurf / Devin Desktop — agent and chat feature inventory
- `docs/research/2026-11-21-agent-surfaces/reports/zed.md`: Zed — Agent Panel feature inventory
- `docs/research/2026-11-21-agent-surfaces/synapse-integration.md`: Synapse ↔ Warpcore: integration spec (2026-11-21)
- `docs/research/2026-11-22-cp-f.md`: CP-f: does a summary keep the details? (2026-11-22)
- `docs/research/2026-11-22-visual-review/README.md`: Warpcore visual, UI, interaction and UX review (2026-11-22)
- `docs/research/2026-11-22-visual-review/design-system-proposal.md`: Warpcore visual direction and design system proposal (2026-11-22)
- `docs/scorecard.md`: Model scorecard

### Agent-stored context

- `AGENTS.md`: AGENTS.md — Warpcore
- `CLAUDE.md`: @AGENTS.md

### Design sources

- claude.ai/artifact/8VqJkK2kqY6xQkntkwF4tJ (named in `IMPLEMENTATION_PLAN.md`)
- claude.ai/artifact/1WceFzYJgeibDy5mUxVvzd (named in `IMPLEMENTATION_PLAN.md`)
- claude.ai/artifact/EUazbYMSiEq6GbQdEanowR (named in `docs/plan/TRD.md`)
- claude.ai/artifact/VGE9EkpEN8a6i3mAzBnqWg (named in `docs/plan/TRD.md`)
- claude.ai/artifact/BMizX9h9tcCQcbPJmkDhHF (named in `docs/research/2026-11-21-agent-surfaces/README.md`)
- Figma file nmLJwY8cugquuZqs8xyZr9 (named in `docs/research/2026-11-22-visual-review/figma-ledger.json`)

### Existing gate runners

- G2: ds:ratchet, lint:tokens, lint:words
- G4: apps/web:shots, shots
- G5: a11y, apps/web:a11y, apps/web:contrast, contrast

### Workspace context

- `07-projects/26-synapse/SESSION-STATE.md`
- `07-projects/29-unicron/SESSION-STATE.md`
- `07-projects/32-warpcore/SESSION-STATE.md`
- `07-projects/33-session-monitor/SESSION-STATE.md`

### Code history

- Branch `claude/design-harness-pilot`, 2 uncommitted files
- `a16be87 Desktop shell: Tauri 2.13 (drops glib 0.18 and proc-macro-error) (#142)`
- `96c931e Security audit fixes: sign-in token checks, sealed secrets, CI hardening (#131)`
- `c97ef38 Phone: Settings sections and Spend are named in the top bar (Unicron 2.24) (#141)`
- `c808488 Providers shows the helper model under Built in (#140)`
- `665ad9a Home's setup list ticks itself from what the app knows, live (#139)`
- `1bb646c Put a job group's providers in the order you want them tried (#138)`
- `9acbd9b Phone: no Chat or Warpcore flash, round update mark, centred row visuals (#137)`
- `5c8db93 Show Synapse's workspace on Home and its own page (G13) (#136)`
- `9752994 Open a new chat from another app's Ask (G9) (#135)`
- `8a73e40 Search a project's Context folder for task context when Synapse isn't installed (#134)`

### Live visual state

- Rendering runs in phase 2; the project's own screenshot runner is listed under G4 above. List any screenshots or Figma links by hand until then.
