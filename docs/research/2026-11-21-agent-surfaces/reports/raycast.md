# Raycast AI — feature inventory (for the Warpcore comparison)

**Checked:** 2026-11-21.
**Build inspected:** Raycast **2.13.1.0** for Apple Silicon. Git commit `7695c029bb`; needs macOS 26.0 or later; bundle id `com.raycast.macos`; URL schemes `raycast://` and `raycast-x://`.
**Changelog:** the newest entry is v2.13 (2026-11-18), at https://www.raycast.com/changelog.

**Confidence labels**
- **from docs**: the manual or changelog says it.
- **from binary**: found in the app's bundled code or text.
- **announced only**, or **internal flag**: present in the code but marked `availability: internal`, so not shipped to users.

## What the app holds locally

Raycast 2 is no longer pure Swift. It has four parts:
- A thin native shell: `MacOS/Raycast`, `libraycast_host.dylib`, and helper services for Accessibility and the clipboard.
- A **web-tech frontend**: about 1,070 bundled JavaScript files, one per window or settings page. Examples: `ai-chat-window`, `notes-window`, `ai-workspace-view`, `mcp-raycast-server-settings-view`.
- A **Node backend**: `backend/index.mjs` (8 MB), `mcp-client-sdk.cjs`, and native Rust `.node` modules for data, indexing and the calculator.
- A bundled Node 26 runtime for extensions, plus `ripgrep`.

Nearly all of the AI user interface ships inside the app, so the binary evidence is strong. The same code also targets Windows (settings like "Windows taskbar"); the manual covers "Mac and Windows".

Static analysis:
- REA `inspect-artifact` succeeded (`rea/raycast/inspect-artifact.md`).
- The large JavaScript modules were searched for text instead of run through the REA JavaScript analyzer, because about 70 MB of frontend code is too much for this sandbox.
- Outputs: `rea/raycast/ui-strings-all.txt` (5,789 interface strings), `module-strings.txt`, `raycast-channel-protocol.txt`.

## Deeper section: the "quick question from anywhere" flow

| Step | What happens | Evidence | Confidence |
|---|---|---|---|
| 1. Hotkey | The global Raycast hotkey opens Root Search. You can also give the **Quick AI** command its own hotkey or alias, or set Quick AI as a **fallback command**. The docs name no dedicated Quick AI hotkey. | https://manual.raycast.com/ai/quick-ai | from docs |
| 2. Ask | Type the question in Root Search and press **Tab**, which "hands your text to Quick AI and submits it". | quick-ai page; binary `quick-ai-entry` ("Failed to admit Root Search query in Quick AI") | from docs + binary |
| 3. Add context | Type `@`, or use the Add Context menu: Focused Window, Selected Text, Selected Area, Entire Screen, files, Notes, clipboard items, browser tabs, calendar events, contacts (v2.13), recent screenshots (v2.13). `@extension` and `@mcp-server` mentions target tools. Every MCP server also gets its own **"Ask <server>"** Root Search command with the mention prefilled. Skills load automatically; Quick AI always has skill discovery on. | quick-ai ; https://manual.raycast.com/ai/ai-chat ; https://manual.raycast.com/ai/model-context-protocol ; https://manual.raycast.com/ai/skills ; changelog v2.10 and v2.13 | from docs |
| 4. Answer | The reply streams into the launcher. **↵ pastes it into the app you were in**; this can be changed to copy. ⌘R regenerates; ⇧⌘R regenerates with another model; ⌘K → Change Model; ⌃M dictates. | quick-ai | from docs |
| 5. Follow up | Keep typing to continue. ⌘N starts a new chat; ⌘[ and ⌘] move between recent Quick AI chats. A "Start New Chat" inactivity timeout resets the context. | quick-ai | from docs |
| 6. Continue in Chat | **⌘J** moves the whole conversation (history, model, attachments) into the AI Chat window. | quick-ai ; binary `ai-chat-handoff`, "Continue in AI Chat" | from docs + binary |
| 7. Memory pulled in | Global Memory (if on) and your Profile apply to Quick AI. Memory is built from both Quick AI and AI Chat conversations. | https://manual.raycast.com/ai/personalization | from docs |
| 8. History | Quick AI and AI Chat history can be shown combined or separately (Settings → AI → Chat → Conversation History). | quick-ai | from docs |

Other ways in:
- **Send Focused Window to AI**: suggested hotkey is a double tap of the right ⌘ key.
- **Send Element** and **Send Window** to AI.
- The macOS Services menu item **"Send to Raycast AI"** (Info.plist `NSServices`, which accepts text, PDFs, images and DOCX files).
- **Dictate to AI** (v2.11).

## 1 Conversations

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| AI Chat window | A separate window with Always on Top. A sidebar lists chats, searchable by title and message text. ⌘1 to ⌘0 jump to chats. Pin, mark read or unread, archive, rename (double-click, or rename before the first reply), branch chat, copy chat. | ai-chat manual ; changelog v2.5 and v2.11 | from docs |
| Branch chat | Branch from any message, optionally **into a new git worktree**. | ai-chat ; binary "Branch from Here", "Branch in New Worktree" | from docs + binary |
| Queue or steer | Follow-ups sent while a reply streams are queued by default. ⌘↵ steers the running reply instead. | ai-chat | from docs |
| Ask User Question | The AI can pause with a multiple-choice question. | ai-chat | from docs |
| Long chats | Older context is summarized in the background so a chat can run past the model's context window. | ai-chat | from docs |
| Auto-archive and Recently Deleted | Chats archive after a chosen idle time; pinned chats and chats in folders are exempt. Deleted chats are kept 60 days. | ai-chat ; binary strings | from docs + binary |
| Unread and "Needs Attention" | A filter for unread chats, and a "Needs Attention" badge on agent sessions. | binary `ai-agent-session-command-item`, "Filter by Unread", "Needs Attention" | from binary |
| Find in chat, message edit, re-run | ⌘F finds text. ↑ edits an earlier message and re-runs from there. | ai-chat | from docs |

## 2 Projects and workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Projects | Group chats under shared **instructions**, **project memory** and an optional **working directory**. Order of precedence: the working directory's `AGENTS.md`, then project instructions, then project memory. Pro only. | https://manual.raycast.com/ai/projects | from docs |
| Working directory | Raycast reads and writes there without asking. Stored on this device only, never synced. | projects ; binary "Default location for file and terminal work… follows its AGENTS.md" | from docs + binary |
| Automations in projects | Automations created in a project start their chats in that project. | changelog v2.8 | from docs |
| Workspace view | A coding workspace with tabs, a per-chat git branch and worktree, a diff viewer ("Diff scope"), "files changed" status, and a process badge in the sidebar. | binary `ai-workspace-view` (237 KB), `workspace-sidebar-process-badge`, `files-changed-status`, "Configure Workspace", "Close Tab" | from binary |

## 3 Memory and instructions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Global Memory | A summary distilled from AI Chat and Quick AI, refreshed "every few hours". Stored locally and synced when Cloud Sync is on. **Add to Memory** (⇧⌘L) on selected text, or "remember this". Generate, Regenerate or Reset; no direct edit in the docs. | https://manual.raycast.com/ai/personalization | from docs |
| Memory entries (newer) | Memory split into sections ("About them", "Current focus", "Open questions") with **Edit memory** and **Delete memory** per entry. "Ask Memory" is an AI Extension. | binary `use-memory-entries`, "Ask Memory" | from binary (newer than the docs) |
| Memory import | "Bring relevant context and data from another AI provider to Raycast": Raycast gives you a prompt to pull memory out of another account. | binary string | from binary |
| Project memory | A per-project summary covering goal, current focus, decisions, workflows and open questions. Updated **every 3 hours**, with Show Memory and "Last updated". | projects ; binary "Memory is updated automatically every 3 hours" | from docs + binary |
| Memory over MCP | Outside agents (Claude, Codex, Cursor) "remember things across chats" through the Raycast MCP server. | changelog v2.13 | from docs |
| Profile | Hand-written text about you. | personalization | from docs |
| Agents (formerly Presets) | A saved role: name and icon, model (or Inherit), instructions, allowed AI Extensions, reasoning effort; personal or shared with the team. Start from `/`, ⌘K → Change Agent, "New Chat with Agent", or a hotkey or alias. Built-in **Deep Research** agent (model `perplexity-sonar-pro`). | https://manual.raycast.com/ai/agents ; binary agent list | from docs + binary |
| Skills | `SKILL.md` folders read from `~/.claude/skills`, `~/.config/agents/skills`, `~/.config/raycast/skills` and `~/.agents/skills`. The model sees only name and description and loads a skill by tool call. `@skill` forces one. Team skills are possible ("Create Team Skill"). | https://manual.raycast.com/ai/skills ; binary | from docs + binary |
| Per-server instructions | Each MCP server and each extension's Ask tool can carry custom instructions. | MCP and AI Extensions pages | from docs |

## 4 Models (including local and BYOK)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Auto | Default; modes Lightweight, Balanced and Flagship (Flagship needs Pro+ or Max). The binary's `raycast-auto-v2` lists cost, speed and intelligence trade-offs per mode. | ai-chat ; changelog v2.6 ; binary `session-config-selectors` | from docs + binary |
| Per-chat settings | Creativity, reasoning effort and web search. Defaults are set separately for Chat, Quick AI and AI Commands. | ai-chat | from docs |
| Local models (Ollama) | Detects Ollama models and can install them. A remote Ollama host is allowed. Works in Quick AI, Chat and Commands; tool use works when the model supports it. Uses no credits. Pro only. LM Studio is not documented. | https://manual.raycast.com/ai/local-models | from docs |
| BYOK | One key each for Anthropic, Google, OpenAI and OpenRouter (OpenRouter opens its full catalog). Anthropic, Google and OpenAI requests still pass through Raycast's servers. Pro. | https://manual.raycast.com/ai/bring-your-own-key | from docs |
| Custom providers | Any OpenAI-compatible endpoint, set in `providers.yaml`. Can use Web Search, Read Page and Chart tools through Raycast, a company gateway, Tavily or Exa. | changelog v2.7 ; https://manual.raycast.com/ai/custom-providers | from docs |
| Bring Your Own Subscription | Uses your Claude or ChatGPT subscription through the locally signed-in **Claude Code** or **Codex CLI**. Prompts go straight to the provider. Works in Chat, Quick AI, Commands and Automations, with MCP and skills. `/usage` shows limits. | https://manual.raycast.com/ai/bring-your-own-subscription | from docs |
| Extension models | Extensions can supply their own models. | changelog v2.5 | from docs |
| Usage meters | Credits, an AI Usage menu-bar command, and pace indicators. | changelog v2.10, v2.11, v2.13 | from docs |

## 5 Tools, connectors, MCP, extensions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| AI Extensions | `@calendar`, `@notes`, `@terminal` and others. Built-ins include Apple Health, Applications, Browser, Calendar, Clipboard, Developer, File Search, Finder, Notes, Quicklinks, Reminders, Screen Awareness, Snippets, Store, Terminal, Weather, Memory, Automations, Focus. Store extensions add more. Several can be chained in one prompt. | https://manual.raycast.com/ai/ai-extensions ; binary "Ask Terminal", "Ask Automations", "Ask Raycast Focus" | from docs + binary |
| MCP client | stdio (command, arguments, environment) or HTTP with OAuth: dynamic with PKCE, or static. Popular-server one-click setup; status Running, Stopped or Error with logs. HTTP only on iOS. | MCP manual | from docs |
| **Raycast MCP server** | Off by default. Listens at `http://127.0.0.1:8267/mcp` with **one token per connected app**. One-click setup for Claude Code, Claude Desktop, Codex, Cursor, Gemini CLI, GitHub Copilot and VS Code. You pick which extensions to share (Notes, Snippets, Clipboard, Calendar, Memory, File Search and others; Automations is off by default). Snippets, Quicklinks and Notes are also MCP resources. Pro. | MCP manual ; changelog v2.13 ; binary `mcp-raycast-server-settings-view` | from docs + binary |
| **External Agents** | "Connect hosted agents that bring their own model, tools, and memory into AI Chat." Personal or organization agents, signed in by OAuth 2.1 with PKCE, the agent's own sign-in page, or an access token. They appear in the AI Chat sidebar under External Agents. Raycast publishes an HTTP protocol, **`raycast-channel`**: `GET /v1/status`, `/v1/me`, `POST /v1/threads/:id/messages`, an SSE stream at `GET /v1/threads/:id/events?after=N` (events `turn.started`, `message.delta`, `message.completed`, `tool.started`, `tool.finished`, `turn.failed`, `turn.cancelled`), cancel, refresh and revoke, and content-addressed file upload. | binary `ai-external-agents-settings-view` (full text in `raycast-channel-protocol.txt`) | from binary (not in the changelog or manual pages read) |
| Browser tools | History and bookmarks after one-time-code pairing; works across several browsers. | changelog v2.12 | from docs |
| Terminal and shell | Shell commands with "Show Command", "Approve Command", "Always Approve Similar Commands", and sandbox restrictions. | binary strings ; ai-extensions | from docs + binary |

## 6 Agent sessions: background, scheduled, multi-agent

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Automations | Scheduled prompts: once, hourly, daily, or cron. Results go to a new chat each run or are appended to one chat. Raycast checks every minute; a missed run fires once at the next launch. Up to 20 per device; **not synced**. Tool approvals pause the run. "Create with AI" or create manually. | https://manual.raycast.com/ai/automations ; binary `ai-automations-settings-view` | from docs + binary |
| Scheduled messages | A one-off "send later" message in a chat (`use-scheduled-messages`). | binary | from binary |
| Background tasks | Long-running shell commands shown in the composer ("Show Output", "Background tasks finished") and resumable. Background Notifications fire when a chat finishes, needs approval, or asks a question. Prevent Sleep During AI Runs. | binary `composer-background-tasks` ; changelog v2.11 ; ai-chat | from docs + binary |
| Coding agent modes | Built-in modes **General** (full coding tools), **Explore** (read-only search), **Plan** (read-only plan), **Coding Expert** and **Deep Research**. Only Deep Research is `public`; the others are marked `internal`. | binary `ai-chat-window` agent table | from binary (mostly internal flag) |
| Worktrees per chat | Each coding chat can get its own git worktree with a branch prefix and a base branch. Least-recently-used worktrees are removed and **snapshotted, and come back on the chat's next message**. Merged branches and worktrees are cleaned up. | binary `ai-coding-settings-view` ("Beyond this many chat worktrees…") ; changelog v2.13 ("Extension Development is available in Raycast AI") | from binary |
| Multi-agent | No sub-agent or delegation feature found. External agents and Raycast's own agents are separate chats. | absence in docs and strings | from binary (absence) |
| Remote AI Chat from iPhone | The Mac acts as the runner: "Allow AI Chat on your iPhone to run through Raycast on this computer", pairing by QR code, "Keep This Computer Available". | binary settings `/remote` with `availability:internal` | internal flag (not shipped) |

## 7 Artifacts, pages, notes

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Raycast Notes | A floating notes window. Images and GIFs allowed (v2.10); unlimited notes on the free plan. "Send to AI Chat" (⌘J) and Notes as attachments; Notes is an MCP resource. Pinned notes appear in Root Search. | changelog v2.9 and v2.10 ; binary `notes-window` | from docs + binary |
| Output | Markdown with KaTeX, charts (chart tool), image generation, tables. Paste-back from Quick AI. | changelog ; binary `rehype-katex` | from docs + binary |

## 8 Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Launcher hotkey and Tab-to-AI | See the deeper section. | quick-ai | from docs |
| Dictation | System-wide speech to text, Dictate to AI, styles, personalization. | https://manual.raycast.com/ai/dictation ; changelog v2.11 | from docs |
| Screen Awareness | Only on request. Captures app, window text (through Accessibility), selection, focused field, screenshot, browser tab and Finder selection. | https://manual.raycast.com/ai/screen-awareness | from docs |
| Services menu | "Send to Raycast AI" from any app. | Info.plist `NSServices` | from binary |
| Meetings | Calendar extension "join meetings". No meeting transcription found ("Cannot transcribe meeting" relates to dictation and translation). | binary strings | from binary |

## 9 Permissions and approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Tool modes | **Ask**, **Auto** (default on paid plans: safe actions run; it always asks before reading credentials or doing destructive things) and **Always Allow**. Per-call choices: Allow, Always allow, Deny. | ai-extensions | from docs |
| Auto-review rules and sandbox | User-written rules for automatic approval. One mode "runs commands without sandbox restrictions". "Completed with sandbox restrictions" status. | binary strings | from binary |
| Organization controls | Organizations can turn off Memory or the MCP server; restricted extensions. | binary "Your organization has disabled Memory", "turned off the Raycast MCP Server" | from binary |
| Fewer prompts for git | Routine Git and GitHub calls are approved automatically. | changelog v2.6 | from docs |

## 10 Code features

The coding pieces in v2.13 are worktrees, workspace tabs, diffs, background shell tasks, Claude Code and Codex as model back ends, the Extension Development agent, and the MCP server for coding agents. Sources: the rows above, changelog v2.13 and v2.6, and the binary. Confidence: mixed. The docs and changelog cover the MCP server and subscriptions; worktrees and the coding modes appear only in the binary.

## 11 Project management and task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| None built in | No task database or board. Projects group chats only. Reminders, Calendar and the Focus extension are the nearest tools. Project memory's "open questions" and "current focus" are the only status signals. | projects ; binary | from docs |

## 12 Multi-device, sync, notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Cloud Sync | AI chats, projects (not working directories), memory, notes, snippets and quicklinks sync, encrypted. Automations and working directories do not sync. Sync pauses while the Mac sleeps (v2.13). | https://manual.raycast.com/ai/projects ; automations ; changelog v2.13 | from docs |
| Raycast for iOS | AI Chat, Notes and the Raycast Keyboard; iOS 18 or later. Community AI Extensions do not run on iOS, but HTTP MCP servers can be @-mentioned. BYOK works. Projects are not listed for iOS. | https://www.raycast.com/ios ; https://manual.raycast.com/ios ; MCP manual | from docs |
| Windows | Same app family; the MCP server works on Windows too. | MCP manual ; binary | from docs |
| Notifications | Background Notifications, off by default; they skip the chat you are already viewing. | ai-chat | from docs |

## 13 Settings

The AI settings pages, by bundled module name:
- Models & Providers
- Chat
- Commands
- Agents
- Projects
- Skills
- Extensions
- External Agents
- Coding
- Automations
- Screen Awareness
- Personalization and Memory
- MCP: Servers and Raycast Server
- Usage and Credits
- Cloud Sync
- Organizations

Evidence: frontend modules `ai-*-settings-view-*.js` and `mcp-*-settings-view`, in the binary.

## Relevance to Sean's pains (short)

- **Quick mode.** Raycast's design is the reference: hotkey, then Tab, then the answer pastes back, then ⌘J promotes it to a full chat with everything carried over. Memory and skills apply even to the throwaway question.
- **Leaving off.** The project memory summary covers goal, current focus, decisions and open questions, refreshed every 3 hours. Add the "Needs Attention" and unread badges and the auto-archive timer, and this is Raycast's answer to "where was I".
- **Integration hooks for Warpcore.**
  1. Expose Warpcore's sessions as an **External Agent** using `raycast-channel`, so Raycast becomes a launcher front end for Warpcore.
  2. Connect Synapse as an MCP server in Raycast.
  3. Let Warpcore agents call Raycast's local MCP server (127.0.0.1:8267) for Notes, Clipboard, Calendar and Memory.

## Downloads

- `Raycast_2.13.1.0_7695c029bb_arm64.dmg`, 158,040,066 bytes.
- Source: `raycast.com/download`, redirected to `x.raycast-releases.com`, then to `https://x-r2.raycast-releases.com/`.
- Raycast publishes no checksum. The MD5 matched the CDN ETag (`ac471d36…3bfd`). SHA-256 is `e6277749…0c77`.
- Unpacked with `7zz` to `scratchpad/x/raycast/`. Not installed and not launched.
