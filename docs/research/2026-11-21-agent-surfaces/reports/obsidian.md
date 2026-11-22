# Obsidian as an agent surface and as the workspace front end

_Inventory date: 2026-11-21. Static reads only. Obsidian was never launched and the `obsidian` CLI was never run._

## Short answer

- Obsidian has **no first-party AI** in the installed builds. The app gives agents a door instead: an official **CLI** that drives the running app (117 commands, JSON output), and a separate **headless Sync/Publish client** (`ob`, open beta).
- The AI lives in plugins. Sean's **Copilot 4.0.14** now has **Agent Mode**: it runs Claude Code, Codex and OpenCode inside the vault over ACP (Agent Client Protocol), with permission modes and kepano's Obsidian skills. Agent Mode overlaps directly with what Warpcore wants to coordinate.
- For Warpcore, Obsidian is best treated as **the human's reading and editing view of the brain**. Warpcore should not rebuild tables, notes, canvas or search. It should link into Obsidian, and leave every vault write to Synapse.

## Versions

| Item | Version | Evidence | Confidence |
|---|---|---|---|
| Installer (app bundle) | 1.12.7 | `/Applications/Obsidian.app/Contents/Info.plist`; `obsidian.asar` package.json `"version": "1.12.7"` | High |
| **Running app code (auto-updated)** | **1.14.5** | `~/Library/Application Support/obsidian/obsidian-1.14.5.asar` (Oct 24). Obsidian loads the newer asar from user data, so the app that actually runs is 1.14.5 | High |
| Latest public release | 1.15.1 (Nov 12 2026) | obsidian.md/changelog | High |
| Electron (1.14.5) | 43.8.3 | changelog 1.14.5 "Electron security update" | Medium |
| Obsidian CLI shim | bundled | `/Applications/Obsidian.app/Contents/MacOS/obsidian-cli` (universal Mach-O), symlinked from `/opt/homebrew/bin/obsidian`; `obsidian.json` has `"cli": true` | High |
| Copilot for Obsidian | 4.0.14 | `.obsidian/plugins/copilot/manifest.json` | High |
| Smart Connections | 4.7.2 | manifest | High |
| Tasks | 8.5.0 | manifest | High |
| Dataview | 0.5.68 | manifest | High |
| Templater | 2.20.6 | manifest | High |
| obsidian-git | 2.40.0 | manifest | High |
| Omnisearch | 1.29.3 | manifest | High |
| QuickAdd | 2.13.1 (manifest only, **no main.js**, so it does not load) | plugin folder listing | High |
| Periodic Notes | 0.0.17 (manifest only, **no main.js**) | plugin folder listing | High |
| Meta Bind | 1.4.15 (manifest only, **no main.js**) | plugin folder listing | High |
| Advanced Canvas | 6.4.0 | manifest | High |

Core plugins on: Bases, Canvas, Properties, Sync, Search, Daily notes, Templates, Bookmarks, File recovery. Off: Publish, Web viewer, Slides, Workspaces, Audio recorder (`.obsidian/core-plugins.json`).

REA note: `rea analyze-javascript-application` on `obsidian.asar` failed at file 23 of 36 (`openjpeg_nowasm_fallback.js`) with error `cleanup_incomplete` (not retryable). It reported temporary resources `rea-javascript-analysis-0583c948-…` and `/tmp/claude-501/rea-javascript-analysis-NgnvWw` that may need cleaning up. The error report is `scratchpad/rea/obsidian/rea-obsidian.md`. As the brief allowed for that error, all bundle evidence below comes from grepping files I pulled out of the asar with a small reader (`scratchpad/rea/obsidian/extract/` for 1.12.7 and `extract-1145/` for 1.14.5). The full CLI command list is in `scratchpad/rea/obsidian/cli-commands.txt`.

---

## A. Obsidian core (1.12.7 to 1.15.1)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| No built-in AI | The core app has no model calls, chat or agent. The strings `claude`, `openai`, `anthropic` and `mcp` appear 0 times in either app.js. | grep of `extract/app.js` and `extract-1145/app.js` | High |
| AI stance | Obsidian prefers to give agents access over adding "AI buttons". CEO Steph Ango (kepano) publishes `kepano/obsidian-skills` (Markdown, Bases, JSON Canvas, CLI, Defuddle) for Claude Code, Codex and OpenCode. The CLI page pitches "Give agentic tools the ability to interact with your vault." | obsidian.md/cli; github.com/kepano/obsidian-skills; Copilot bundle embeds these skills under kepano's MIT licence | Medium (secondhand for stance), High (skills exist) |
| **Obsidian CLI** | Controls the **running** app from a terminal. It talks over a local socket `~/.obsidian-cli.sock` (a named pipe on Windows). It must be turned on in Settings, General, "Command line interface". | `main.js`: `.obsidian-cli.sock`, "Command line interface is not enabled"; `obsidian-cli` strings "unable to find Obsidian. Please make sure Obsidian is running" | High |
| CLI commands (117) | Files: `read create append prepend move rename delete diff files folders`. Index: `search search:context tags tasks task properties property:set/read/remove backlinks links unresolved orphans deadends aliases outline`. Bases: `bases base:views base:query base:create`. Daily notes: `daily daily:read/append/prepend`. History: `history:*` (file recovery). Sync: `sync sync:status/history/read/restore/deleted`. Publish: `publish:*`. Workspace: `tabs tab:open workspace recents workspaces workspace:save/load`. Admin: `plugin:install/enable/disable/uninstall theme:* snippet:*`. Power: `command` (run any command), `eval` (run JavaScript in the app), `dev:cdp dev:screenshot dev:dom dev:console`. | `registerHandler("…")` / `registerCliHandler("…")` in app.js; same 117 in 1.12.7 and 1.14.5 | High |
| CLI output | `format=json` for agents. Running bare `obsidian` opens a text UI with autocomplete. | obsidian.md/cli | High |
| CLI additions after 1.14.5 | Append or prepend under a heading. `eval` accepts top-level `await`. | changelog 1.15.0 | High |
| **Obsidian Headless (`ob`)** | A separate npm client (`obsidian-headless`, Node 22+) that runs Sync and Publish **without the app**: `ob login`, `ob sync-setup`, `ob sync`, `ob sync --continuous`. It needs a Sync subscription. Pitched for servers and for "agentic tools access to a vault without access to your full computer". Open beta since 2026-02-27. | obsidian.md/help/headless; obsidian.md/changelog/2026-02-27-sync | High |
| Headless risks | Forum reports of stalled syncs and "Another sync instance is already running". One integration's docs say remote wins on two-sided edits. | forum.obsidian.md (Mar–May 2026); third-party docs | Low–Medium |
| Bases | Database views over notes, saved as `.base` YAML files: filters, formulas, table, cards and list views; Kanban view since 1.14.4; grouping and reorderable filters since 1.15. Agents can query them with `base:query format=json`. | app.js `registerCliHandler("base:query","Query a base and return results"…)`; changelog 1.14.4/1.15.0 | High |
| Bases in Sean's vault | **No `.base` files are tracked** (0) and none are visible in the vault. | `git ls-files \| grep -c '\.base$'` → 0 | High |
| Canvas | Infinite board of notes, cards and links, saved as open JSON Canvas (`.canvas`). Advanced Canvas adds presentations and flowcharts. **0 canvases are tracked.** | core-plugins.json; `git ls-files` → 0 `.canvas` | High |
| Properties | Typed YAML frontmatter (text, list, date, checkbox, number), shared across the vault; `.obsidian/types.json` holds the types. | `.obsidian/types.json` tracked; CLI `property:set type=` | High |
| Search | Core search with operators and properties; 1.15.1 adds relevance sort. Omnisearch adds a fuzzy full-text index. | changelog 1.15.1; omnisearch manifest | High |
| Sync (paid) | End-to-end-encrypted sync across devices, with version history. **The core Sync plugin is turned on in this vault**, while git is the declared sync layer. | core-plugins.json `"sync": true`; 00-obsidian baton "git is the sync layer" | High (on), Unknown (whether a remote vault is connected) |
| Publish (paid) | Hosts notes as a website; CLI and headless can publish. Off in this vault. | core-plugins.json `"publish": false` | High |
| Web viewer | In-app browser for links (core plugin in 1.15.1). Off here. | changelog 1.15.1 | High |
| Mobile apps | iOS and Android open the same vault. Plugins mostly run there; the CLI, desktop shell and Copilot Agent Mode do not. Mobile PDF export arrived in 1.15. | changelog; Copilot "Agent Mode requires a FileSystemAdapter (desktop)" | High |
| URI scheme | `obsidian://open?vault=&file=`, `new`, `search`, `daily`, `unique`, `hook-get-address`, `sync-setup`, `vault-setup`, `publish-sites`, `show-plugin`, `show-theme`. x-callback-url works when "URI callbacks" is on. The CLI also accepts an `obsidian://…` argument. | app.js `registerObsidianProtocolHandler(...)`; `getObsidianUrl` = `"obsidian://open?vault="+…+"&file="+…`; main.js "Processed URI" | High |

## B. Sean's installed AI and task plugins

### Copilot for Obsidian 4.0.14 (logancyang)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Agent Mode** | Runs **Claude Code, Codex or OpenCode** inside the vault, using the vault folder as the working directory. The active backend here is **opencode**. | manifest "Run AI agents such as Claude Code, Codex, and OpenCode inside your vault"; `bre=["claude","codex","opencode"]`; data.json `agentMode.activeBackend = opencode` | High |
| ACP client | Speaks ACP (Agent Client Protocol) JSON-RPC: `session/new`, `session/load`, `session/prompt`, `session/set_mode`, `session/request_permission`, `fs/read_text_file`, `fs/write_text_file`, `terminal/create`. Uses a `codex-acp` adapter. Logs frames to `acp-frames.ndjson`. | bundle strings | High |
| Permission modes | Modes `default`, `plan`, `auto`; edit modes `acceptEdits`, `auto`, `bypassPermissions`. `autoAcceptEdits` is false here. | `z0n=["default","plan","auto"]`, `U0n=["acceptEdits","auto","bypassPermissions"]`; data.json | High |
| Built-in agent skills | Writes SKILL.md packs into the vault: `obsidian-markdown`, `obsidian-bases`, `json-canvas`, `obsidian-cli` (kepano's), plus `copilot-web-search/fetch`, `read-pdf`, `youtube-transcript` and `openartifacts-publish`. It passes the CLI path in `COPILOT_OBSIDIAN_CLI`. | `/Users/snds/Projects/Workspace/copilot/skills/*`; bundle | High |
| MCP | Agent Mode hands MCP to the agent's own config. Copilot strips `agentMode.mcpServers` from its own settings. | bundle: `delete n.mcpServers` | Medium |
| Chat (classic) | Chat with a model, vault Q&A (local lexical plus semantic search, `maxSourceChunks 30`, inline citations), and an autonomous tool agent (`localSearch readNote webSearch writeFile editFile updateMemory`, up to 4 steps). | data.json `enableAutonomousAgent`, `autonomousAgentEnabledToolIds` | High |
| Memory | Two vault notes: `copilot/memory/Recent Conversations.md` and `Saved Memories.md`. Both are on. | bundle `UserMemoryManager`; data.json `enableSavedMemory`, `enableRecentConversations`, `memoryFolderName` | High |
| Projects | Project contexts saved as vault files in `copilot/projects`. | bundle "Migrating legacy projects to vault files"; data.json `projectsFolder` | High |
| Conversations | Autosaved as notes in `copilot/copilot-conversations` (`autosaveChat: true`). | data.json | High |
| Models | Bring-your-own-key for OpenAI, Anthropic, Google, OpenRouter, xAI, Groq, Mistral, DeepSeek, SiliconFlow, Cohere, plus local Ollama (`localhost:11434`) and LM Studio. Default model: `google/gemini-2.5-flash` through OpenRouter. 9 of 25 models are enabled, including claude-sonnet-4-6 and gpt-5.5. | data.json `activeModels`, `defaultModelKey`; bundle provider table | High |
| Keys | Every `*ApiKey` field in data.json is empty. `_keychainVaultId` is set, so keys are probably held in the OS keychain. Values were not read. | key-name scan only | Medium |
| Paid tier | Copilot Plus and Miyo (a local search server) are both off. Not a paid user. | data.json `isPlusUser false`, `enableMiyo false` | High |

### Others

| Plugin | What it does | Evidence | Confidence |
|---|---|---|---|
| Smart Connections 4.7.2 | Local embeddings (`TaylorAI/bge-micro-v2`, 384 dimensions, run through transformers.js) power "related notes" and semantic lookup. Chat is now a separate Smart Chat product; here its threads point at Ollama. The index is **541 MB in `.smart-env/`** and is git-ignored. No MCP. | bundle strings; `.smart-env/smart_env.json` keys; `du` | High |
| Tasks 8.5.0 | Indexes `- [ ]` lines, with due, recurring and done dates and query blocks. Here the **global filter is `#task`**, so only lines tagged `#task` count. It exposes a small API (`apiV1`, create-task modal, toggle-done). | `obsidian-tasks-plugin/data.json` globalFilter; bundle | High |
| Dataview 0.5.68 | Live queries over frontmatter (`TABLE`, `LIST`, `TASK`, `dataviewjs`). It powers the hub notes (`_HOME`, `_MOC`, `_PROJECTS`, `_CONTEXT`). It overlaps with Bases. | git grep of dataview blocks; plugins-manifest.json "Powers the MOCs" | High |
| Templater 2.20.6 | Templates with JavaScript. Template folder is `00-bootstrap/templates`, with 2 folder templates. **System commands are off.** | data.json | High |
| obsidian-git 2.40.0 | In-app git (simple-git on desktop, isomorphic-git on mobile). **All auto intervals are 0**, so it is manual only: merge strategy, pull before push. Its config is tracked in git. | `obsidian-git/data.json` (tracked) | High |
| Omnisearch 1.29.3 | Fuzzy full-text search. It has an **optional local HTTP API on port 51361 that sends `Access-Control-Allow-Origin: *`**. Off here. | data.json `httpApiEnabled: false`; bundle `createServer` | High |
| QuickAdd, Periodic Notes, Meta Bind | Listed as enabled but **missing main.js**, so they are not working on this Mac. | folder listing | High |

### Notable AI plugins Sean doesn't have

| Plugin | What it does | Evidence | Confidence |
|---|---|---|---|
| Claudian (YishenTu, MIT, ~2.6M downloads) | Sidebar that embeds Claude Code (through a Claude Agent SDK adaptor), Codex, OpenCode, Grok, Pi and others. The vault is the working folder. Inline edit with diff, `/` commands and skills, multi-tab and session manager, projects with shared memory, cross-session messages. Desktop only; needs Obsidian 1.13+. | raw README YishenTu/claudian | Medium–High |
| Local REST API (coddingtonbear) | HTTPS API on 27124 (HTTP 27123 optional) with a bearer key: `/vault/`, `/active/`, `/search/` (JsonLogic), `/commands/`, `/open/`. It now has a **built-in MCP endpoint `/mcp/`** (Streamable HTTP, about 20 tools). Many wrappers exist: mcp-obsidian, cyanheads/obsidian-mcp-server 3.2.4, MCP REST. | github README; mcpservers.org | Medium–High |
| Text Generator | An older "prompt to text in a note" plugin with many providers. Copilot covers this ground. | general knowledge, not re-checked | Low |

## C. Agents using the vault today

| Path | How it works | Evidence | Confidence |
|---|---|---|---|
| Plain files | Claude Code, Codex, Cursor, Gemini, OpenCode and Windsurf all work on the folder directly: `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.codex/`, `.opencode/`. | vault root listing | High |
| Vault MCP | `.mcp.json` lists only `rea`. Vault access goes through the workspace-mcp / Synapse tools, not an Obsidian MCP. | `/Users/snds/Projects/Workspace/.mcp.json` | High |
| **Synapse write path** | Treats Obsidian as a live co-writer. Every change is a proposal with a diff. Before writing, Synapse re-reads and hash-checks the file (compare-and-swap), waits a **3-second quiet period** ("unsaved typing in Obsidian lands about two seconds after it stops"), writes atomically (temp file, then rename), and writes all files or none. | `synapse/crates/sy-write/src/proposal.rs` (`QUIET = 3s`) | High |
| Linter parity | Synapse output already passes the vault's Obsidian Linter rules, so Obsidian has nothing to rewrite on the next save. It reads `.obsidian/plugins/obsidian-linter/data.json`. | `sy-write/src/linter.rs` | High |
| Vault layout | Synapse detects the `obsidian-vault` layout from `.obsidian/` and skips `.obsidian` in its indexing and checks. | `sy-plan/src/dialect.rs`, `sy-route/src/hubs.rs` | High |
| Checklists | Synapse work items are `- [ ]` lines with `<!-- sy:item … -->` comments, "so the file reads the same in Obsidian and on GitHub". The Tasks plugin ignores them (no `#task` tag). The core CLI `tasks` command still indexes them. | `sy-hub/src/work.rs` | High |
| Date form | Keeps Obsidian's bare date form in frontmatter. | `sy-write/src/frontmatter.rs` | High |

---

## Feature inventory by category

| # | Category | Obsidian (core + Sean's plugins) | Evidence | Confidence |
|---|---|---|---|---|
| 1 | Conversations | Copilot chat, autosaved as notes; Agent Mode sessions (ACP, can be resumed with `session/load`). There is no core chat. | Copilot data.json and bundle | High |
| 2 | Projects/workspaces | One vault equals one workspace. Copilot projects live in `copilot/projects`. The core has saved layouts (Workspaces plugin is off) and CLI `workspace:*`. Sean's real projects are `07-projects/*` folders with batons. | core-plugins.json; vault | High |
| 3 | Memory/knowledge | The notes are the knowledge. Links, backlinks, the graph and properties give it structure. Copilot memory is two notes. Smart Connections adds local embeddings. | as above | High |
| 4 | Models | None in core. Copilot: 12 or more providers plus Ollama and LM Studio. Smart Connections: local bge-micro plus OpenRouter or Ollama. | data.json | High |
| 5 | Tools/MCP/plugins | Community plugin API. CLI with 117 commands. Local REST API with `/mcp/` (not installed). Omnisearch HTTP (off). Copilot skills. | bundle, README | High |
| 6 | Agent sessions | Copilot Agent Mode (Claude Code, Codex, OpenCode over ACP), or Claudian (not installed). Desktop only. | bundle | High |
| 7 | Artifacts/canvas/notes | Markdown, Canvas (JSON Canvas), Bases, Excalidraw, Mermaid, Charts, PDF++. Publish is off. Copilot's `openartifacts-publish` skill can publish notes as standalone HTML pages. | plugin list; skill folder | High |
| 8 | Input | Editor with Vim mode, slash commands (off), templates, Templater, core audio recorder (off), mobile share sheet, `obsidian://new`, CLI `create`, `append` and `daily:append`. QuickAdd is broken here. | core-plugins.json; CLI list | High |
| 9 | Permissions | Restricted mode for plugins (CLI `plugins:restrict`). Plugins run with full Node access on desktop. CLI `eval` and `command` give whoever can reach the socket full app control. Copilot has plan, acceptEdits, auto and bypass modes. Templater system commands are off. | bundle | High |
| 10 | Git | obsidian-git (manual here) plus the user's git. Sync has its own version history (CLI `sync:history`, `sync:restore`). Git is the agreed sync layer. | data.json; baton | High |
| 11 | Project management / tasks | Tasks plugin (`#task` only), Dataview hub tables, **Bases with a Kanban view (core, 1.14.4+), unused so far**. No Kanban community plugin is installed. Calendar plugin; Periodic Notes is broken. | as above | High |
| 12 | Multi-device/sync/mobile | Obsidian Sync (enabled), git, mobile apps, headless `ob` for servers. Copilot Agent Mode and the CLI are desktop only. | as above | High |
| 13 | Settings | `.obsidian/*.json` per vault. Some files are tracked in git (app, appearance, hotkeys, types, community-plugins, the git plugin's data). Device-local files are ignored (workspace.json, core-plugins.json, plugin data.json and main.js). Global settings live in `~/Library/Application Support/obsidian/obsidian.json` (`cli: true`). | `.gitignore` lines 342–357 | High |

---

## Obsidian and Warpcore

### What Warpcore should read or write (always through Synapse)

| Read | Why |
|---|---|
| Batons (`07-projects/*/SESSION-STATE.md`), Synapse checklists, `06-context/memory/` | Session state and what's next. Synapse already parses these files. |
| Frontmatter properties (status, project, dates) | So the same fields drive Obsidian Bases and Warpcore lists. |
| Optional, desktop only: `obsidian … tabs ids format=json` | Shows which notes Sean has open, so an agent can be handed "the note I'm looking at". Only through Synapse, which checks that the app is running first. |

| Write | Rule |
|---|---|
| Session summaries, baton updates, memory entries | Only as Synapse proposals (compare-and-swap, 3-second quiet period, atomic, Linter-clean). Never write directly from Warpcore. |
| New items or tasks | Synapse checklist syntax. Add `#task` only if Sean wants them in Tasks queries. |
| Agent transcripts | Keep them out of the vault, or under one git-ignored folder. They are noise for search and embeddings. |

### Views Warpcore should not duplicate

- **Project tables and boards:** use Bases (table, cards, Kanban; core since 1.14.4) over baton and checklist properties. Warpcore shows live agent state and links to the `.base` file.
- **Note reading and editing, backlinks, graph, canvas:** keep these in Obsidian. Warpcore shows a short preview and an "Open in Obsidian" link.
- **Vault search and semantic "related notes":** Obsidian (Omnisearch, Smart Connections) for people; Synapse's index for agents. Warpcore should not add a third index.
- **Task queries:** Tasks and Dataview stay in notes. Warpcore shows only items that need an agent or a decision from Sean.

### Deep links

| Direction | Form | Evidence |
|---|---|---|
| Warpcore → note | `obsidian://open?vault=Workspace&file=<url-encoded path without .md>` | `getObsidianUrl` in app.js |
| Warpcore → search | `obsidian://search?vault=Workspace&query=…` | URI handler list |
| Warpcore → new capture | `obsidian://new?vault=…&file=…&content=…` (never put private text in the URL) | URI handler list |
| Note → Warpcore | Register a `warpcore://session/<id>` (desktop) plus an https link for the phone, written into batons by Synapse as plain markdown links. Obsidian opens custom schemes from links. | Assumed; confirm on iOS |
| Fallback for iPhone and Windows | A GitHub anchor link to the same line, per the linked-references rule | workspace rule |

### Conflicts to avoid

1. **Two sync engines.** Obsidian Sync is turned on (`core-plugins.json`) while git is the declared sync layer. If a remote Sync vault is connected, Sync and git will both move files and fight over `.obsidian/`. Pick one: keep git and turn off Sync on every device, or limit Sync to mobile and exclude git-tracked config. Headless `ob` on a server adds a third writer. Remote-wins behaviour has been reported.
2. **Two agent runners.** Copilot Agent Mode can start Claude Code, Codex or OpenCode in the same folder that Warpcore coordinates. Those sessions are invisible to Warpcore, and they write through ACP `fs/write_text_file`, not through Synapse proposals. Either retire Agent Mode, or point it at Synapse's MCP and treat it as one more chat surface.
3. **Two memory stores.** Copilot `copilot/memory/*.md` and Smart Connections' Smart Chat sit beside Synapse memory (`06-context/memory/`). Turn off Copilot saved memory, or have Synapse import it.
4. **A public repo.** `.gitignore` un-ignores all of `copilot/**`, and the workspace repo is recorded as public. Copilot autosaves conversations and memory to `copilot/copilot-conversations` and `copilot/memory`. If those folders get used, they would be committed and pushed publicly. Ignore those two subfolders.
5. **Editor versus agent race.** Synapse already handles this (quiet period, hash check, Linter-clean output). Warpcore must not bypass it, for example with the CLI's `append`, `property:set` or `eval`, which write instantly.
6. **CLI power.** `eval`, `command`, `plugin:install` and `dev:cdp` give anything that reaches `~/.obsidian-cli.sock` full control of the app. Expose only an allow-listed, read-mostly subset through Synapse.
7. **Embedding cost.** Smart Connections (541 MB) and Synapse both index the vault. Leave agent-churn folders out of Smart Connections.
8. **Broken plugins.** QuickAdd, Periodic Notes and Meta Bind are enabled but missing main.js on this Mac. They need a reinstall or removal, otherwise views that depend on them (daily and weekly notes, inline buttons) will mislead.

## Sources

- https://obsidian.md/changelog/
- https://obsidian.md/cli
- https://obsidian.md/help/headless and https://obsidian.md/changelog/2026-02-27-sync
- https://github.com/kepano/obsidian-skills
- https://raw.githubusercontent.com/YishenTu/claudian/main/README.md
- https://github.com/coddingtonbear/obsidian-local-rest-api
- https://mcpservers.org/servers/cyanheads/obsidian-mcp-server
- Local: `/Applications/Obsidian.app`, `~/Library/Application Support/obsidian/obsidian-1.14.5.asar`, `/Users/snds/Projects/Workspace/.obsidian/`, `/Users/snds/Projects/synapse/crates/sy-write/`, `/Users/snds/Projects/synapse/crates/sy-hub/src/work.rs`
