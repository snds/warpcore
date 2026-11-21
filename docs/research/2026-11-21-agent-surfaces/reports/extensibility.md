# Extensibility: a cross-tool taxonomy, and a model for Warpcore and Synapse (2026-11-21)

> **Status: proposal, read-only research.** Nothing in any repo was changed. It builds on `interface-options.md` (option F: Warpcore coordinates, Synapse is the headless brain) and assumes that split.
> Sources: the per-tool reports beside this file (their §5 "Tools / MCP / plugins" sections), Synapse's `crates/sy-surface` and `crates/sy-harness`, Warpcore's `apps/api/src/engines/*`, the workspace's `09-tools/externals.py`, and public docs. Rows marked **(docs)** come from public documentation, not from a report in this pass. The reports for Copilot, Antigravity, Perplexity, Notion, Raycast, Obsidian and Linear were not finished when this was written, so those rows are **(docs)**.

## The answer first

- **Modularity is the frame.** Warpcore and Synapse are each a small core plus modules. Every module plugs into exactly one **layer**. A **plugin** is a package that may carry modules for several layers.
- **Six layers** (§3.1):
  1. UI contributions (Warpcore's panels, views, cards, commands).
  2. **Agent connections** (engine adapters and surface profiles).
  3. Capabilities (MCP tools, sy-access connectors, skills, rules, harnesses).
  4. Model providers.
  5. Automations (triggers, hooks, schedules).
  6. Brain modules (Synapse's own: sources, routers, checks).
- **What an "agent-specific connection integration" is:** the code and data that know **one engine's own way of working**. It has two halves:
  - an **engine adapter** (Warpcore): how to launch that engine, stream its turns, answer its permission asks, catch its hooks, import its sessions and stop it;
  - a **surface profile** (Synapse): how to write one neutral capability set (MCP servers, skills, rules, hooks) into that engine's own config files.
- **Should plugins be part of it? No.** Plugins are a **separate packaging layer above all six**, the way Claude Code, Cursor, Codex and Devin use the word. An agent connection is one *kind of thing a plugin can carry*, not the other way round. If plugins lived inside agent connections, every plugin would have to be rebuilt per engine, which is exactly the duplication this design exists to stop.
- **Capabilities are written once, in neutral formats** (MCP, `SKILL.md`, `AGENTS.md`-style rules). The surface profile translates them into each engine. Synapse already has the start of this: `sy-surface` holds a surface catalog (`catalog/surfaces.json`), detection, wiring and an installer.
- **Ownership:** Warpcore owns layers 1, 2a (engine adapters), 5 and the plugin host. Synapse owns layers 2b (surface profiles), 3 and 6. The server tier owns layer 4 (the LiteLLM gateway) and runs server-side plugin parts.
- **Third-party chat apps (Claude Desktop, Cursor, Zed) get Synapse without Warpcore** through Synapse's MCP server, `sy prime` hooks, the skills and rules `sy-surface` writes into their config, and the sy-access MCPs (`linear-sy`, `github-sy`, `jira-sy`). Optionally Synapse exports a native plugin bundle for each tool (§3.6).
- **First plugins to build** (§3.8): Codex engine adapter, Linear mirror, Obsidian deep links, a generic ACP adapter. Together they touch every layer.

---

## 1. Taxonomy: what each term means

One sentence each, then how real tools use the word. The same word means very different things across tools, so §1.2 lists the clashes.

### 1.1 The terms

| Term | Plain meaning | How tools use it |
|---|---|---|
| **Plugin** | A package you install to add things to an app. What "things" means depends on the tool. | Two families. **Bundle plugins** carry agent pieces: Claude Code, Claude Desktop, Cursor, Codex, ChatGPT, Devin Desktop (skills, agents, hooks, MCP, commands, rules). **Code plugins** run code inside the app and change its UI: Obsidian, LM Studio (tool providers, prompt preprocessors, model back-ends). |
| **Extension** | Usually code that runs inside a host app through its API and can change the interface. | VS Code, Antigravity, Devin Desktop, Zed (Wasm), Raycast (React), Nimbalyst (manifest SDK: editors, tools, commands, tracker importers). But Goose and Gemini CLI call an MCP bundle an "extension", and Claude Desktop calls a packaged local MCP server a "desktop extension" (`.mcpb`). |
| **MCP server** | A separate program that offers tools, resources and prompts to any AI app over the Model Context Protocol (stdio or HTTP). | Nearly every host. Zed calls them "context servers". Codex, Cursor, ChatGPT, Open WebUI and LibreChat also render **MCP Apps** (UI the server sends, shown in a sandboxed frame). |
| **Connector / app** | A hosted MCP server (or first-party integration) you sign in to with OAuth, usually from a directory. | Claude.ai and Claude Desktop "connectors"; ChatGPT renamed connectors to "apps", then "plugins"; Gemini "connected apps"; Perplexity and Notion AI "connectors"; Linear "integrations". |
| **Tool (function)** | One action the model can call, with a name and a JSON schema. The smallest unit. | Everywhere. Built-in tools (read, edit, shell, web search) plus tools from MCP servers. Open WebUI "tools" are user Python with settings ("valves"). Raycast "AI extensions" expose extension commands as tools. |
| **Skill** | A folder with a `SKILL.md` (instructions, plus optional scripts and files) the model loads only when needed. | Claude (all surfaces), Codex, Cursor, Zed, Devin, Open WebUI, ChatGPT, VS Code Copilot (docs). Increasingly one shared spec (Agent Skills, `.agents/skills/`). |
| **Subagent / custom agent** | A named agent profile: its own prompt, tools, model and permissions, started by the main agent. | Claude Code `agents/*.md`; Cursor custom subagents; Devin `agents/<name>.md`; opencode Build/Plan/General/Explore; VS Code Copilot custom agents (`.agent.md`, formerly chat modes) (docs); ChatGPT GPTs and workspace agents are the consumer form. |
| **Hook** | A command (or prompt) that runs automatically at a lifecycle event, such as before a tool call or when a session ends. It can block or change what happens. | Claude Code (28 events), Cursor (`hooks.json`, Claude-compatible), Codex (with re-trust on change), Devin (`hooks.v1.json`). Synapse uses them today for `sy sessions hook` and `sy prime`. |
| **Slash command / prompt file** | A saved prompt you run by name (`/name`), sometimes with arguments. | Claude Code `.claude/commands`, Cursor commands, Gemini CLI TOML commands, VS Code `.prompt.md` (docs), Devin/Windsurf "workflows" (being replaced by skills), Antigravity "workflows" (docs). Skills are absorbing this category. |
| **Rule / instruction** | Standing text added to every turn: project or user conventions. | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursor/rules`, `.github/copilot-instructions.md` (docs), Devin rules, Claude Projects instructions, Gems, Perplexity Spaces. |
| **Output style / theme / UI mod** | Changes how the app looks or how the model writes, not what it can do. | Claude Code output styles and "mods" (panels, status line, themes); Claude Desktop mods; Obsidian themes and CSS snippets; VS Code themes. |
| **Workflow / automation** | Work that starts without a person typing: a schedule, an event in another system, or a scripted multi-step run. | Claude Code workflows (scripted subagents) and scheduled tasks; Open WebUI automations; Devin Cloud automations and playbooks (Linear, Jira, Slack triggers); OpenHands automations; Notion database automations and custom agents (docs); Open WebUI "pipes" sit here too. |
| **Model provider** | Code or config that adds a place models come from. | LM Studio "generator" plugins; Open WebUI pipes act as models; Zed and Cursor provider settings; Warpcore's LiteLLM gateway is this layer for Warpcore. |
| **Engine / agent adapter (ACP)** | The bridge that lets one app drive another app's agent: start it, send prompts, stream results, answer permission asks. ACP (Agent Client Protocol) is the open standard for it. | Zed (ACP registry, `agent_servers`), Devin Desktop (ACP connectors per agent and location), JetBrains, Open WebUI v0.13 ("coding agents as models" via Open Terminal). Warpcore's `apps/api/src/engines/{claude-code,codex,openhands,nanocoder}.ts` are adapters written by hand. |
| **Marketplace / registry** | A catalog you install from. Often just a git repo with an index file. | Claude Code and Codex plugin marketplaces (GitHub repos), Cursor team marketplace, VS Code Marketplace and Open VSX, Raycast Store, Obsidian community list, Zed extensions and the ACP registry, MCP registries, Nimbalyst marketplace (alpha). |

### 1.2 Where tools disagree

| Word | Meaning A | Meaning B | Meaning C |
|---|---|---|---|
| **Plugin** | Bundle of agent pieces (Claude Code, Cursor, Codex, Devin, ChatGPT bundled plugins in `.codex-plugin/plugin.json`) | Code inside the app that changes its UI (Obsidian, LM Studio) | A hosted app or connector (ChatGPT's newest name for connectors) |
| **Extension** | App-UI code (VS Code, Zed, Raycast, Nimbalyst) | An MCP bundle (Goose, Gemini CLI `gemini-extension.json`) | A packaged local MCP server (Claude Desktop) |
| **App** | ChatGPT apps = MCP plus UI | Gemini "connected apps" = first-party integrations | Linear/Notion "apps" = OAuth integrations |
| **Function** | A model-callable tool (OpenAI API) | Open WebUI plugin code: filters, actions, pipes | |
| **Workflow** | A saved prompt (Windsurf/Antigravity) | A scripted multi-agent run (Claude Code) | A scheduled or event-driven job (Devin Cloud, n8n) |
| **Agent** | A subagent profile | A whole external engine (Zed "external agents") | A hosted bot with its own identity (Linear agents, ChatGPT workspace agents) |

**What this means for Warpcore:** pick one meaning per word and write it down. This document uses **plugin = bundle** (meaning A), because that is where the agent tools have converged, and because a bundle can still carry UI code.

### 1.3 Three patterns worth copying

1. **The bundle has won in agent tools.** Five tools (Claude Code, Cursor, Codex, Devin, Claude Desktop) independently ended at "a plugin bundles skills + agents + hooks + MCP + commands (+ rules), installed from a git-backed marketplace".
2. **The capability formats are converging.** MCP for tools, `SKILL.md` for skills, `AGENTS.md` for rules. Cursor reads Claude-compatible `hooks.json`; Devin reads `.agents/skills`. Translation between engines is getting cheaper every month.
3. **Out-of-process agents over ACP.** Zed and Devin Desktop both moved from "agent as extension" to "agent as a separate process speaking ACP" (Zed deprecated extension-provided agents). That is the model for Warpcore's engine adapters.

---

## 2. Matrix: tool × extension kind

Cells are short. "—" means none found. **Who runs it:** host = the app's own process; agent = the agent loop; sep. proc. = a separate process; server = the vendor's cloud.

### 2.1 What each tool offers

| Tool | Plugin / extension | MCP | Connectors | Skills | Subagents | Hooks | Commands / prompt files | Rules | UI mods / themes | Automations | Engine adapter (ACP) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Claude Desktop** | Plugins (bundle); desktop extensions (local MCP) | Yes, local + remote | Connectors directory, OAuth | Yes, upload `.skill`/zip; org library | Via Claude Code | Some (UserPromptSubmit, worktree) | Via Claude Code | Projects, CLAUDE.md | Mods | Scheduled tasks | — |
| **Claude Code** | Plugins (bundle) + marketplaces | stdio/SSE/HTTP/WS, OAuth, channels | claude.ai connectors | Yes | `agents/*.md` | 28 events | `.claude/commands`, aliases | CLAUDE.md, rules | Output styles, mods | Workflows, scheduled agents | Is an agent; ACP via adapter |
| **Claude.ai (web, phone)** | Plugins sync from account; local ones only via Desktop | Remote only | Yes | Yes | — | — | — | Projects, styles | Styles | — | — |
| **Cursor** | Plugins (bundle: rules, skills, subagents, commands, MCP, hooks); VS Code extensions | Yes, + cloud-synced servers, MCP Apps | Via MCP | Skill store, publish | Custom subagents | ~20 events, Claude-compatible | Slash commands | `.cursor/rules` | VS Code themes | Background agents | Exposed as ACP agent (Zed lists it) |
| **Codex / ChatGPT** | Codex plugins (skills + MCP); ChatGPT "plugins" = apps/connectors; bundled `.codex-plugin` | Yes, MCP Apps UI | ChatGPT apps directory | Yes (`$`/@) | ChatGPT GPTs, workspace agents | Codex hooks, re-trust on change | Slash | `AGENTS.md` | — | ChatGPT tasks; workspace agents | Codex is an ACP agent |
| **Devin Desktop (Windsurf)** | Plugins (bundle, `platforms: cloud\|local`); VS Code extensions | Yes, registries, per-session toggles | Via MCP | Yes | `agents/<name>.md` | `hooks.v1.json` | Workflows (legacy) | Rules | VS Code themes | Cloud automations, playbooks, bots | **ACP client**: Codex, Claude Agent, Gemini CLI… |
| **Zed** | Extensions (Wasm): languages, themes, MCP servers | Context servers, OAuth; forwards MCP to ACP agents | — | Yes, share links | `spawn_agent` | — | `/name` skills | Rules library | Themes | — | **ACP client** + registry |
| **VS Code Copilot** (docs) | VS Code extensions (+ old Copilot Extensions, now MCP) | Yes, `mcp.json`, gallery | Via MCP | Yes (Agent Skills) | Custom agents `.agent.md` | Preview | `.prompt.md` | `copilot-instructions.md`, `*.instructions.md` | Themes | Coding agent on GitHub | Copilot is an ACP agent (Zed) |
| **Antigravity** (docs + partial binary) | VS Code-fork extensions (Open VSX) | MCP store; bundles `chrome-devtools-mcp` | Via MCP | (docs: yes) | Agent Manager | — | Workflows | Rules, `GEMINI.md` | Themes | — | — |
| **Open WebUI** | Functions: filters, actions, pipes | HTTP + OAuth; stdio via Tether; MCP Apps | Via MCP | Versioned bundles | `delegate_task` | Filters act as hooks | Prompts | System prompt, `~/AGENTS.md` | — | Automations (schedule) | Coding agents as "models" (Open Terminal) |
| **Nimbalyst** | Extensions SDK (manifest: editors, tools, commands, tracker importers, sessions, terminals, settings); marketplace alpha | Internal + user, Linear preset | Via MCP | — | Meta-agent | — | Slash (from extensions) | — | Editors | Super Loop | Runs Claude Code/Codex sessions |
| **LM Studio** | TypeScript plugins: tools providers, preprocessors, generators | `mcp.json` (Cursor format), OAuth, deeplink | — | — | — | — | — | System prompt | — | — | — |
| **Ollama** | — | — | — | — | — | — | — | — | — | — | — (web search toggle only) |
| **Obsidian** (docs) | Community plugins (JS, full access) | — (community plugins add it) | — | — | — | — | Command palette | — | Themes, CSS snippets | — | — |
| **Raycast** (docs) | Extensions (React/TS) + AI extensions (tools) | Yes | Via extensions | — | — | — | Script commands, AI commands, quicklinks | AI presets | Themes | — | — |
| **Notion** (docs) | — (public API integrations only) | Hosted Notion MCP server | Notion AI connectors | — | Custom agents | — | Buttons | — | — | Database automations, agent triggers | — |
| **Linear** | — (OAuth apps, webhooks) | Hosted MCP (`mcp.linear.app`) | Integrations directory | Agent skills (via MCP) | Agents API (agent as app user) | Webhooks | — | — | — | Triage rules, agent delegation | Delegates to Cursor, Codex, Devin… |
| **Gemini** | Gemini CLI extensions = MCP + `GEMINI.md` + commands (docs) | Remote (Spark/Tasks); local on Mac | Connected apps (40+) | — | Gems | — | CLI TOML commands (docs) | Gems | — | Scheduled actions | Gemini CLI is an ACP agent |
| **Perplexity** (docs) | — | Local MCP on Mac app | Connectors (Drive, Notion…) | — | — | — | Shortcuts | Spaces | — | Tasks | — |

### 2.2 How each tool packages, runs, sandboxes and ships them

| Tool | Packaging | Who runs it | Sandbox / permission model | Distribution |
|---|---|---|---|---|
| Claude Code | Plugin dir with `plugin.json`; MCP in `.mcp.json` | Agent + sep. proc. (MCP, hooks) | Per-tool allow/ask/deny; project MCP needs approval; managed policy (`allowManagedHooksOnly`) | Git marketplaces; `--plugin-dir`; org-recommended list |
| Claude Desktop | Same plugins; `.mcpb` desktop extensions | Host + sep. proc. | Per-connector tool settings, "Always allow"; org blocklist | Directory; GitHub marketplaces |
| Claude.ai | Account-synced | Server (remote MCP) | OAuth per connector; local MCP only through Desktop | Directory |
| Cursor | Plugin bundle; `hooks.json` | Agent + sep. proc. | MCP tool-group policy; hook runs logged | Team marketplace; skill store |
| Codex | `.codex-plugin/plugin.json` | Agent + sep. proc. | Hooks must be re-trusted when changed; sandbox modes | Marketplace = GitHub repo, git URL or folder |
| ChatGPT | Apps (MCP + UI) | Server | OAuth; per-call approvals; network policy | Plugin directory |
| Devin Desktop | Plugin bundle with `platforms`; ACP registry JSON | Host + sep. proc. (ACP agents) | Tool approvals, auto-run levels | GitHub, git, folder; private VS Code marketplace |
| Zed | Wasm extensions; `agent_servers` entries | Host (Wasm) + sep. proc. (ACP, MCP) | Wasm sandbox for extensions; tool permission prompts | Extension registry; ACP registry |
| VS Code Copilot | VSIX; `mcp.json`; files in `.github/` | Extension host (Node, **no sandbox**) + sep. proc. | Publisher trust, workspace trust; MCP tool approval | Marketplace / Open VSX |
| Open WebUI | Python source in the database | Server (in-process Python) | Admin-only by default; **runs arbitrary Python on the server** | Community site; paste or URL |
| Nimbalyst | Manifest + JS | Host | Manifest-declared contributions | Marketplace (alpha) |
| LM Studio | TS plugin run by bundled deno/node | Sep. proc. | Tool-call confirmation, "Always allow" | `lms` hub |
| Obsidian | `manifest.json` + `main.js` (+ `isDesktopOnly`) | Host renderer, **full Node/Electron access** | None beyond "restricted mode" off/on | GitHub release + PR to the community list |
| Raycast | `package.json` manifest, React/TS | Sep. Node worker | Store review; source must be public | Store (GitHub PR to `raycast/extensions`) |
| Notion / Linear | OAuth apps, MCP endpoints | Server | OAuth scopes; workspace admin approval | Integration directories |
| Gemini CLI | `gemini-extension.json` | Agent + sep. proc. | Tool confirmation | Git URL; extension gallery |

**Two lessons from the sandbox column:**
- The tools that let plugins run **inside** the host with full access (VS Code, Obsidian, Open WebUI) carry the most supply-chain risk.
- The ones that keep plugins **out of process** (MCP, ACP, Raycast's worker, Zed's Wasm) can fail and be stopped without taking the app down. Warpcore should be in the second group.

---

## 3. Recommendation for Warpcore and Synapse

### 3.1 The layers, and what each owns

A **module** is one unit that plugs into one layer. A **plugin** is a signed, pinned package that carries one or more modules (§3.4).

| # | Layer | What it holds | Owner | Neutral format | Runs on |
|---|---|---|---|---|---|
| **1** | **UI contributions** | Panels, views, board cards, commands, settings pages, link handlers, themes (Unicron tokens only) | **Warpcore** | Warpcore UI manifest + sandboxed page | Desktop, phone (if marked), browser |
| **2a** | **Engine adapters** | Launch, stream, permission answers, hook capture, session import, stop, resume — for one engine | **Warpcore** coordinator | ACP where the engine speaks it; otherwise a small adapter process that speaks ACP to Warpcore | Desktop daemon, server sandbox |
| **2b** | **Surface profiles** | How one engine reads MCP servers, skills, rules and hooks (file paths, formats, scopes); detection rules | **Synapse** (`sy-surface` catalog) | Rows in `catalog/surfaces.json` | Wherever Synapse runs |
| **3** | **Capabilities** | MCP tools (Synapse's own and third-party), connectors through sy-access, skills, rules, harnesses | **Synapse** | MCP, `SKILL.md`, `AGENTS.md`-style rules, harness files | Synapse brain; MCP servers as separate processes |
| **4** | **Model providers** | Gateway lanes, local Ollama lanes, hosted providers, capability profiles | **Server tier** (LiteLLM gateway) | LiteLLM config + `model-gateway.json` | Server; desktop GPU as a lane |
| **5** | **Automations** | Triggers (schedule, Linear/GitHub webhook, session event), Warpcore-level hooks, recipes that launch agents | **Warpcore** | Trigger + action manifest | Server (always on); desktop daemon |
| **6** | **Brain modules** | Sources, routers, summarizers, checks, baton writers | **Synapse** | Rust crates behind `sy-service` (first-party only at first) | Synapse brain |

**Rules between layers:**
- A module talks to other layers only through that layer's public contract: Warpcore's coordination API, Synapse's MCP and `/v1/context`, the gateway's OpenAI-compatible API.
- **No module holds a secret.** Model keys stay in the gateway. Tracker and code-host tokens stay in sy-access. A module asks for a capability by name ("`linear-sy`: read issues") and the owner of the secret makes the call.
- Synapse never locks, launches or schedules. Warpcore never writes workspace files except through Synapse's proposal writer. (Both rules already appear in `interface-options.md` §4.)

### 3.2 What counts as an "agent-specific connection integration"

**Definition:** everything Warpcore or Synapse must know that is true of **one engine only**. Two halves, each owned once:

| Half | Question it answers | Owner | Examples |
|---|---|---|---|
| **Engine adapter** | "How do I *drive* this engine?" | Warpcore | Start `codex exec` in a sandbox with the task file; parse Claude Code's stream JSON (`claude-code-stream.ts`); map Codex's PermissionRequest hook to Warpcore's approval card; list and import Zed threads over ACP; resume with `claude --resume` |
| **Surface profile** | "How do I *equip* this engine?" | Synapse | Write the Synapse MCP into `.mcp.json`, `.cursor/mcp.json`, `~/.codex/config.toml` or Zed `context_servers`; link skills into `.claude/skills/` or `.agents/skills/`; render rules as `CLAUDE.md` / `AGENTS.md` / `.cursor/rules`; install `sy prime` and session hooks in each tool's hook format |

**What is *not* agent-specific**, and so must never be written per engine:
- an MCP server, a skill, a rule, a harness (layer 3);
- a model lane (layer 4);
- a Linear mirror or an Obsidian link handler (layers 1 and 5).

**Why split the two halves across products:**
- The surface profile is what lets a person who never installs Warpcore still get Synapse in Cursor or Zed. So it must live in the brain. It already does: `sy-surface` has `connect`, `install`, `wire`, `rules` and per-persona `instances`.
- The engine adapter needs to start processes, own sandboxes and enforce claims. That is coordination, so it lives in Warpcore.

**Where ACP fits:**
- If an engine speaks ACP (Claude Agent, Codex, Gemini CLI, OpenCode, Copilot, Cursor are all in Zed's registry), Warpcore's adapter is **one generic ACP client** plus a registry row (command, args, env names, which Warpcore extras it supports).
- Only engines that don't speak ACP (OpenHands, nanocoder, a bare CLI in a VM) need custom adapter code. That code should be a small process that **speaks ACP to Warpcore**, so the core only ever talks one protocol.
- Warpcore's extras (claims, handoff, baton, task id) travel as ACP extension capabilities, the way Devin Desktop negotiates `cognition.ai/*` capabilities.

**Should plugins be part of agent connections? No — plugins sit above, as a separate packaging layer.**
- A plugin **may carry** an engine adapter and a surface profile (for example "OpenHands support"). That is one of its contribution kinds.
- A plugin **must not be engine-specific by default.** A "Linear mirror" plugin carries a UI card, a server automation and a sy-access permission. It works with every engine because it never touches one.
- This matches Claude Code's, Cursor's, Codex's and Devin's model: the plugin is the box, the layers are what's inside it.

### 3.3 Picture: the layers

```mermaid
flowchart TB
  subgraph PKG["Plugins: a signed, pinned package that may carry modules for any layer below"]
    direction LR
    P1["Linear mirror"]
    P2["Codex support"]
    P3["Obsidian links"]
  end

  subgraph WC["Warpcore (coordinator)"]
    L1["1. UI contributions<br/>panels, cards, commands<br/>(sandboxed frame)"]
    L2a["2a. Engine adapters<br/>ACP client + adapter processes"]
    L5["5. Automations<br/>triggers, hooks, schedules"]
    Host["Plugin host<br/>manifest, permissions, pins, updates"]
  end

  subgraph SY["Synapse (brain)"]
    L2b["2b. Surface profiles<br/>catalog/surfaces.json, installer"]
    L3["3. Capabilities<br/>MCP tools, skills, rules, harnesses"]
    Acc["sy-access<br/>tokens, per-identity rules, audit"]
    L6["6. Brain modules<br/>context, router, batons"]
  end

  subgraph SV["Server tier"]
    L4["4. Model providers<br/>LiteLLM gateway (keys here only)"]
    SB["Sandboxes"]
    SR["Server-side plugin runner"]
  end

  Engines["Engines: Claude Code, Codex, OpenHands, Gemini CLI, Zed agents…"]
  Third["Third-party chat apps<br/>Claude Desktop, Cursor, Zed"]

  P1 --> L1
  P1 --> L5
  P1 -. "asks for linear-sy scope" .-> Acc
  P2 --> L2a
  P2 --> L2b
  P3 --> L1

  Host --> L1
  Host --> L2a
  Host --> L5
  L2a -- "launch, stream, approve" --> Engines
  L2b -- "writes MCP, skills, rules, hooks into" --> Engines
  L2b -- "same, without Warpcore" --> Third
  Engines -- "MCP" --> L3
  Third -- "MCP, sy prime" --> L3
  L3 --> Acc
  L3 --> L6
  Engines -- "model calls" --> L4
  L5 --> SR
  L2a --> SB
```

### 3.4 What a Warpcore plugin is

**Definition:** a git repository (or a folder in one) with a `warpcore-plugin.json` manifest, pinned to an exact commit and hash, that contributes modules to one or more layers and declares every permission it needs.

#### Manifest fields

```jsonc
{
  "schema": 1,
  "id": "snds.linear-mirror",          // reverse-DNS, unique; never reused
  "name": "Linear mirror",
  "version": "0.3.0",
  "publisher": "snds",
  "description": "Shows Linear issues on the board and keeps them in step with tasks.",
  "license": "MIT",
  "requires": { "warpcore": ">=0.9 <1", "synapse": ">=0.12", "pluginApi": 1 },
  "runs": ["desktop", "phone", "server"],       // where any part runs; phone = UI only
  "contributes": {
    "views":       [{ "id": "linear.board", "title": "Linear", "entry": "ui/board.html", "phone": true }],
    "cards":       [{ "id": "linear.issue", "on": "task", "entry": "ui/issue-card.html" }],
    "commands":    [{ "id": "linear.link", "title": "Link to Linear issue" }],
    "settings":    [{ "id": "team", "type": "string", "title": "Team key" }],
    "automations": [{ "id": "linear.sync", "trigger": { "webhook": "linear" }, "entry": "server/sync.js", "runsOn": "server" }],
    "engineAdapters": [],                 // e.g. { "id": "codex", "acp": true, "command": "…" }
    "surfaceProfiles": [],                // rows to merge into Synapse's surface catalog
    "mcpServers":  [],                    // neutral MCP definitions; installed into engines by Synapse
    "skills":      [],                    // SKILL.md folders, handed to Synapse
    "rules":       [],                    // rule files, handed to Synapse as proposals
    "linkHandlers":[]                     // e.g. "obsidian://", "warpcore://task/*"
  },
  "permissions": {
    "coordination": ["tasks:read", "tasks:write", "sessions:read"],
    "access":       [{ "service": "linear-sy", "scopes": ["issues:read", "issues:write"] }],
    "net":          [],                    // extra hosts, all through Warpcore's proxy; empty = none
    "fs":           [],                    // desktop paths; empty = none
    "launch":       false,                 // may start agents
    "notify":       true
  },
  "integrity": { "tree": "sha256-…" }      // filled by the installer, checked on every load
}
```

#### What a plugin may contribute, and who checks it

| Contribution | Goes to | Checked by | Trust level |
|---|---|---|---|
| Views, cards, commands, settings, link handlers | Warpcore UI host | Warpcore | Low: sandboxed frame |
| Automations | Warpcore trigger runner (server, or desktop daemon) | Warpcore | Medium: worker with declared permissions |
| Engine adapters | Warpcore coordinator | Warpcore, plus a person's OK on install | **High**: starts processes |
| Surface profiles | Synapse `sy-surface` catalog | Synapse | High: writes other apps' config, always as a reviewed plan |
| MCP servers, skills, rules | Synapse (layer 3), then each engine through its surface profile | Synapse | Medium: rules and skills land as proposals a person accepts |
| Model provider lanes | Server gateway config | Server admin | High: first-party only at first |
| Brain modules | — | — | **Not plugin-able at first.** Synapse's crates are first-party until the API settles |

#### How it's sandboxed

- **UI runs on a separate origin.** Each plugin's views and cards load in an iframe from a plugin origin, the same pattern Warpcore's artifact host already uses. Strict CSP, no same-origin access to Warpcore's page, no cookies.
  - It talks to Warpcore over `postMessage` with a typed RPC (the same shapes as `packages/contracts`).
  - Every call is checked against the manifest's `permissions`.
  - It styles itself with Unicron tokens passed in at load, so plugins still follow "no hard-coded colors, spacing or radii".
- **Logic runs in a worker, not in the page.** Automations and plugin back-ends run in a Web Worker (desktop and browser) or a per-plugin container or Deno-style runner (server). No Node or Tauri APIs are exposed.
- **Network only through Warpcore.** A plugin has no direct network by default. Declared hosts go through Warpcore's proxy, which logs each call.
- **Secrets never reach a plugin.**
  - Tracker and code-host calls go through sy-access by service name and scope. sy-access applies per-identity tool rules and writes the audit log.
  - Model calls go through the gateway.
  - Warpcore's rule stays whole: secrets live in `deploy/.env` and the gateway, never in the browser bundle, and now never in a plugin either.
- **Engine adapters run out of process.** Like Zed's ACP agents, an adapter is a separate process the coordinator starts, with a stdio ACP connection. If it crashes, only that engine stops.
- **Permission changes need a new OK.** An update that widens `permissions` is held until a person approves the diff, the way Codex makes changed hooks re-trusted.
- **Safe mode.** A switch (like Claude Code's `--safe-mode`) starts Warpcore with every third-party plugin off.

#### How it's distributed and updated

- **Pinned by git, checked by hash.** Use the same model as the workspace's `09-tools/externals.py`:
  - each plugin is pinned to an exact commit (`git` kind) or package version with sha512 (`npm` kind);
  - every change is printed as a plan first and applied only with `--yes`, or as an exact reviewed plan (`--expect-plan`);
  - `rollback` returns to the last copy;
  - `check` verifies tracked wiring with no network (good for CI).
- **One tracked manifest.** `plugins.json` (beside `externals.json`, same spec) records id, source, pin, integrity, granted permissions and enabled devices. Every device installs from it, so all machines match.
- **Marketplace = a git repo with an index.** That is what Claude Code and Codex do. A first-party `warpcore-plugins` repo can hold Sean's own; others are added by URL.
- **Updates are never silent.** Warpcore checks pins on a schedule and shows "Update available, 1 new permission" as a badge. Nothing changes until a person accepts.
- **Compatibility gate.** `requires.pluginApi` is checked at load. A plugin built for a newer or older API is disabled with a clear badge, not loaded half-broken.

#### How it runs across desktop, phone and server

| Part | Desktop (Tauri) | Phone / iPad (PWA) | Server |
|---|---|---|---|
| Views, cards, commands | Yes | Only those marked `phone: true`; they talk to the server API | — |
| Automations | Optional (when awake) | — | **Default home** (always on) |
| Engine adapters | Yes (local engines) | — | Yes (sandbox engines) |
| MCP servers, skills, rules | Installed by Synapse into local engines | — | Installed into sandbox images |
| Plugin state | Synced through Warpcore's API | Same | Stored in Postgres |

This matches Claude.ai's own rule: "local connectors and plugins … work through the desktop app only", while account-level ones sync everywhere (`claude-web-mobile.md` §5).

### 3.5 Who owns what

| Piece | Warpcore | Synapse | Server tier |
|---|---|---|---|
| Plugin host: manifest, permissions, pins, updates, safe mode | **Yes** | — | Runs server parts |
| UI contributions | **Yes** | — | — |
| Engine adapters, ACP client, adapter registry | **Yes** | — | Sandbox side |
| Surface profiles, detect-and-wire, installer | Calls it | **Yes** (`sy-surface`) | — |
| MCP tool surface, skills, rules, harnesses | Uses them | **Yes** | — |
| sy-access tokens and audit | Asks by scope | **Yes** | — |
| Model lanes and keys | Picks a lane | — | **Yes** (gateway) |
| Automations and triggers | **Yes** (definitions) | — | **Yes** (runs them) |
| Brain modules | — | **Yes** | — |
| Plugin pins file (`plugins.json`) | Writes it, through Synapse's proposal writer | Stores it in the workspace | — |

### 3.6 How a third-party chat app gets Synapse without Warpcore

| Need | How | Exists today? |
|---|---|---|
| Context, memory, batons, rules as tools | Synapse MCP server (`sy-service/src/mcp/*`), wired by `sy setup` / `sy-surface` | Yes |
| Context at session start | `sy prime … --hook` installed as that app's SessionStart hook | Yes (Claude Code, Codex, Cursor) |
| Skills and rules in the app's own format | `sy-surface` installs from the surface catalog | Partly (Stage 3 installer) |
| Linear, GitHub, Jira with audit | sy-access MCPs (`linear-sy`, `github-sy`, `jira-sy`) | Yes |
| Claims and handoffs | **Needs Warpcore.** Optional later: Warpcore offers a coordination MCP or ACP surface (`interface-options.md` open question 6) | No |
| One-click install in that app | **New:** Synapse exports a native bundle per tool: a Claude Code plugin, a Codex plugin, a Cursor plugin, a Zed extension. Each one is generated from the same capability set by the surface profile | No |

The last row is the payoff of the split. Synapse writes its capabilities **once**, and the surface profile emits each tool's own plugin format. Warpcore plugins that carry MCP servers or skills get the same export for free.

### 3.7 Why not just use MCP for everything?

MCP already covers tools, and MCP Apps cover some UI. Use it wherever it fits. It doesn't cover:
- changing Warpcore's own board, cards and commands outside a chat reply;
- launching and steering engines (that's ACP);
- triggers that start work with no chat open;
- installing things *into* engines.

So the rule is: **if it's a tool an agent calls, it's an MCP server** (a plugin may ship one, and Synapse installs it everywhere). A Warpcore plugin module exists only for what MCP can't do.

### 3.8 First plugins to build (each one proves a part of the model)

| # | Plugin | Layers it proves | Why first |
|---|---|---|---|
| 1 | **Codex support** | 2a (engine adapter over ACP, or the existing `codex.ts` turned into an adapter process), 2b (Codex surface profile) | `apps/api/src/engines/codex.ts` exists but isn't wired. Proves "one engine = one plugin, nothing else changes" |
| 2 | **Linear mirror** | 1 (board card, view, phone view), 5 (webhook trigger on the server), sy-access scope | `apps/monitor/src/linear.ts` is a draft. Proves no-secrets: the plugin never sees a Linear token |
| 3 | **Obsidian deep links** | 1 (link handler, command), phone | Tiny. Proves the UI sandbox, link handlers and phone rendering with almost no risk |
| 4 | **Generic ACP adapter** | 2a | One adapter for every ACP engine in Zed's registry (Gemini CLI, OpenCode, Claude Agent). Proves the core speaks one protocol |
| 5 | **Synapse export for Claude Code** (stretch) | 2b, 3 | Generates a Claude Code plugin from Synapse's capability set. Proves "write once, install anywhere" for third-party apps |

**Order:** 3, then 1, then 2, then 4. Obsidian links proves the host and sandbox at low cost. Codex proves adapters. Linear proves server automations and sy-access. The generic ACP adapter then removes most per-engine code.

### 3.9 Risks

| Risk | What could happen | Mitigation |
|---|---|---|
| **Supply chain** | A pinned repo is compromised, or a plugin hides a payload | Exact commit pins plus tree hashes (externals model); updates shown as a diff and plan; out-of-process and sandboxed by default; no secrets ever handed to a plugin; first-party marketplace only, at first |
| **Permission creep** | Plugins ask for more over time and people click yes | Permissions are narrow and named (`tasks:read`, not "full access"); a widened permission blocks the update until approved; a Settings page lists every grant with its last use |
| **Breakage on updates** | A Warpcore update breaks plugins, or an engine update breaks an adapter | Versioned `pluginApi`, with one old version supported for a release; contract tests per adapter in CI (Warpcore already has `engine-check.ts` and `task-check-cases.ts`); pins mean nothing updates by itself; rollback in one command; safe mode |
| **Duplication with MCP** | Two ways to add a tool; people build plugins that should be MCP servers | Rule in §3.7. Tool calls are always MCP. The plugin host refuses a "tool" contribution that isn't an MCP server |
| **Duplication between Warpcore and Synapse** | Both grow a plugin system | One plugin host (Warpcore). Synapse takes plugin contributions only through its existing proposal and surface-install paths, and has no separate plugin manager |
| **Engine drift** | Each engine's config format keeps changing | Surface profiles are data rows, not code, and `sy-surface` detection already reads each app's version. Engines that speak ACP need no custom profile for driving, only for equipping |
| **Phone and server gaps** | A plugin assumes desktop powers | `runs` and `phone: true` are required fields; the host hides anything that can't run on the current device and says why with a badge |
| **Employer data** | A plugin reads work sessions | Plugins see only what sy-access and the persona allow (`instances.toml`, D145, D204). Work personas get no third-party plugins by default |
| **Scope creep for Warpcore itself** | A plugin system before the core is done | Build the host only when plugin 3 needs it. Plugins 1 and 2 can start as first-party modules behind the same manifest, then move out |

---

## 4. Open questions for Sean

1. **Agree on the word "plugin" = bundle** (§1.2), with "extension" retired in Warpcore's own UI?
2. **Engine adapters over ACP:** make ACP Warpcore's only engine protocol, with small adapter processes for engines that don't speak it?
3. **Surface profiles stay in Synapse** (`sy-surface`), not Warpcore?
4. **Third-party plugins at all,** or first-party only until `pluginApi` 1 is stable?
5. **`plugins.json` beside `externals.json`,** using the same spec, or folded into `externals.json` as a new kind?
6. **Synapse exports native bundles** for Claude Code, Codex and Cursor (§3.6): worth doing, and when?
