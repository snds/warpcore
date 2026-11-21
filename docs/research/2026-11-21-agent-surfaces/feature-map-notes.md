# Feature map notes (2026-11-21)

`feature-map.json` beside this file: 260 features × 39 surfaces, plus two Warpcore columns. Inputs: the 29 reports in `scratchpad/rea/`.

## Method

1. **Feature list.** I wrote 260 features across 15 categories from the reports' section structure, `warpcore-today.md`, `interface-options.md` (option F), `extensibility.md` and the copy lists in `claude-code-projects.md` and `windsurf.md`. Vendor names were merged into plain-word rows. The vendor's own name for each one goes in the cell note.
   - Seven rows came from Sean's project-hub principle: `proj-hub`, `proj-context-isolation`, `proj-links`, `proj-cross-requests`, `proj-linked-workers`, `proj-results-back` and `proj-concepts-not-mechanisms`.
   - Source of truth: `work/features.txt` (pipe-separated, includes the Warpcore fields).
2. **Cells.** Twelve parallel readers each read their reports in full, against `work/INSTRUCTIONS.md`.
   - They marked full, partial or flag only where the report supports it.
   - They marked absent only where the report covers the area and lacks the feature.
   - They omitted unknown cells; the build fills those in.
   - Per-surface files are in `work/cells/*.json`, each with its own `contradictions` list.
3. **Warpcore columns.** `warpcore_today` comes from `warpcore-today.md`. "Built-unwired" means the code exists, mostly in Synapse (leases, batons, handoffs, logwatch, MCP v2, sy-access) or as unwired engine adapters, but Warpcore doesn't use it.
   - `warpcore_target` is my recommendation under option F. It is not a decision.
4. **Differentiators.** I first flagged candidates, then checked each one against the cells.
   - Three were dropped because rivals already do them well: `sess-one-board`, `sess-external-watch` and `pm-dedupe-route`. The reasons are in each one's `differentiator_note`.
   - 14 remain.
5. **Build.** `work/build.py` merges everything, computes coverage and writes the JSON. Re-run it after editing a cell file or `features.txt`.

## Gaps

- **Thin columns.** These rest on short sections of one report, so most of their cells are unknown: Factory (15 covered), Jira (13), Devin web (20), GitHub (29), Vibe Kanban (18), Gas Town (16), Goose (22) and the other OSS tools. Low counts there mean less evidence, not fewer features.
- **No column of their own.** Mentioned in `open-source.md` / `agent-managers.md`:
  - Jan, AnythingLLM, Continue, Claude Squad, Conductor (closed after Meta bought it), Sculptor, Crystal (now Nimbalyst), Roo Code (shut down), Emdash, Orca, Kanban Code.
  - Gemini CLI (notable for named checkpoints, `/resume save <tag>`).
  - Claude Code VS Code extension (notable for user groups, a needs-input filter, and auto-archive that skips open or waiting sessions).
- **Partly verified Warpcore cells.**
  - `cal-now`: the inventory doesn't mention date or time injection, so it is "absent (not in inventory)".
  - `tools-chat-tools`: absent, though the schema is ready.
- **Flag vs full.** Cursor Projects, Copilot app Projects, Claude Desktop routines and Remote Control, and many Linear AI features are "flag" because the evidence is gated strings or a preview. They may already be rolled out to some users.

## Contradictions and how I resolved them

- **Claude Desktop vs claude.ai.**
  - Desktop strings (changelog stops 2026-06-04) describe a nightly memory summary and separate Chat, Cowork and Code. `claude-web-mobile.md` says editable memory Topics replaced the summary in Jul–Aug 2026, and the modes merged on 2026-09-16. I trusted the web report for current behaviour and kept Desktop memory notes neutral.
  - Desktop marks Remote Control, routines and the Code project overview as gated, while web documents them as shipped. Desktop is "flag" and web is "full".
  - Desktop can fork sessions, but the merged web chat can't branch.
- **Open WebUI** (I trusted `open-webui.md` over the `open-source.md` row):
  - There is no per-folder memory and no "background review".
  - The plain-language Auto policy is one admin-wide prompt.
  - "Approve from phone" is only a responsive web page, with no Web Push (service workers are unregistered).
  - Tether is a desktop companion, not notifications.
  - "GitHub issues to agent" is a `gh`-backed button, not a tracker.
  - Per-model tool toggles are not shown.
- **Claude Code CLI vs Projects.** The CLI can host project threads through Remote Control, but it has no project object. So the project rows are absent for the CLI and full for Projects.
  - Projects §17 says self-started sessions can't join a project, but §3 documents "Continue in project". I trusted §3, so `proj-rehome` is partial.
  - The recap card is gated in the binary but described as normal. I marked it full.
- **Codex.** Unified projects (instructions, sources, linked projects) sit behind `codex_unified_projects`, so they are "flag" or "partial". Cloud previews and fork are gated, though cloud is otherwise the default.
- **ChatGPT.** Pulse is being retired, so `pm-digest` is partial. Group chats are retired but code for them remains; I didn't count them.
- **Devin Desktop.**
  - Spaces are described both as session groups and as parent sessions; I trusted the newer parent-session change.
  - Boards cells rest on binary strings only, with no Desktop docs.
  - Kanban column names are inferred.
- **Copilot.** App Projects are "flag" (public preview, docs only). Inbox grouping is opt-in in source, and I counted it as full.
  - Its full `sess-cross-engine-handoff` is a handoff among its own agents, so the row stays a differentiator, with a note.
- **Cursor.** The report calls Projects a "major" feature but labels it flagged, so I used "flag". Claude Code import is read-only, so it is partial.
- **Antigravity.** The docs say agents don't remember conversations, but the backend has trajectory search and memories, so memory rows are partial.
- **Gemini.** Remote MCP is Tasks-only per the docs, so it is partial.
- **Perplexity.** Library and Cmd+K rest partly on press sources.
- **Raycast.**
  - Memory edit and delete appear in the binary but not in the docs; I trusted the binary.
  - Plan and Explore modes are internal flags.
  - The cross-project rows are inferred absent ("projects only group chats").
- **Notion Calendar.** The docs list Google only, but the binary also shows Outlook and iCloud; I trusted the binary.
- **Notion AI.** `proj-links` is partial: tasks relate to projects, but project-to-project links aren't stated. BYOK is an Enterprise private alpha, so it is absent.
- **Kiro.** Git and diff are "not documented", so they are left unknown.
- **Jules.** One source says plans may auto-approve, but the official docs say you review the plan first. I trusted the docs, so it is partial.
- **Factory.** Docs appear on both factory.com and factory.ai; I treated them as one product.
- **Vibe Kanban.** The matrix says Kanban issues, but the notes say the remote and team features were removed. Only the local board counts.
- **Cline.** The matrix row says "Cline (+ Roo)"; only Cline facts were used. Cline Kanban cells are "flag" (research preview).
- **Obsidian.** The 1.14.5 auto-updated build was used, not the 1.12.7 installer. The automated binary analysis (REA) failed, so the strings were extracted by hand.
- **Nimbalyst.** The electron package (0.84.3) was trusted over the root package.json (0.33.1). Binary evidence is string counts only.
- **Ollama.** The Tools mode, Agent mode and working-dir settings are stored but not wired, so they are absent.

## Process note

Two readers ran a shared `$TMPDIR/gen.py` that another reader overwrote. Every cell file was re-checked after the run:
- Each one parses as JSON.
- Each one uses only valid feature IDs.
- Each one's counts match its reader's hand-back.
