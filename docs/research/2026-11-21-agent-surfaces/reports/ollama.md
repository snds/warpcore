# Ollama desktop app: feature inventory

Static analysis only. The app was not launched. No Application Support or database files were read.

## Version and build

| Item | Value | Evidence |
|---|---|---|
| App version | 0.40.16 | `Info.plist` CFBundleShortVersionString; Go build info `mod github.com/ollama/ollama v0.40.16+dirty` |
| Main binary | `Contents/MacOS/Ollama`, a universal (x86_64 + arm64) Go 1.26.10 binary, main package `github.com/ollama/ollama/app/cmd/app` | REA `inspect-go-binary` on the arm64 slice (thinned with `lipo` into `scratchpad/rea/codex-ollama/ollama-bin/`) |
| UI | React + Vite bundle embedded in the Go binary (`assets/index-CqT3F8js.js`). It is shown in a native **webview** (`app/webview` cgo bindings), not Electron. | strings; symbols `webview.(*webview).Navigate/Bind/Eval` |
| Storage | SQLite (`mattn/go-sqlite3`), schema version 19 (migrations `migrateV1ToV2` through `migrateV18ToV19`) | symbols `store.(*database).migrate*` |
| Bundled engine | `Resources/ollama` (CLI and server), `llama-server`, `llama-quantize`, ggml CPU variants, MLX Metal | `Contents/Resources` listing |
| Updater | Squirrel framework, `app/updater` package | `Frameworks/Squirrel.framework`, symbols |

**Evidence keys:**
- **sym** is a Go symbol from the binary. The full list is in `scratchpad/rea/codex-ollama/ollama-app-symbols.txt`.
- **sql** is the embedded SQLite schema.
- **ui** is UI text pulled from the embedded bundle, saved in `scratchpad/rea/codex-ollama/ollama-ui-text.txt` and `ollama-ui-js.txt`.
- **src** is public source on github.com/ollama/ollama, under `app/`.
- **cli** is `Resources/ollama --help`.

**Local API (UI ↔ Go backend):** `GET /api/v1/chats`, `GET|POST /api/v1/chat/{id}`, `PUT /api/v1/chat/{id}/rename`, `DELETE` chat, `/api/v1/create-chat`, `/api/v1/settings`, `/api/v1/cloud`, `/api/v1/models/cloud`, `/api/v1/model/upstream`, `/api/v1/inference-compute`, `/api/v1/integrations`, `/api/v1/integrations/{integration}/models`. Anything else is proxied to the Ollama server (`ui.(*Server).ollamaProxy`), for example `/api/tags`, `/api/show`, `/api/ps`, `/api/me`, `/api/signout`, `/api/web_search`, `/api/web_fetch`, `/api/experimental/model-recommendations`.

**Data model (sql):** `settings` (one row), `chats` (`id`, `title`, `created_at`, `browser_state`), `messages` (`role`, `content`, `thinking`, `model_name`, thinking times, `tool_result`), `tool_calls`, `attachments`, `users`. There are **no tables for projects, folders, memory, tags or pins.**

---

## 1. Conversations

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Chat list | One flat list, sorted by last update and grouped as Today / This week / Older. | src `ChatSidebar.tsx` (`groupedChats`, `isToday`, `isThisWeek`); sym `ui.(*Server).listChats` | from public docs + seen in code |
| Titles | There is **no AI auto-title**. The sidebar shows `title`, then falls back to the first user message excerpt, then the creation date. The title is set only by a manual rename. | src `ui.go` `renameChat`, `chatInfoFromChat` (`UserExcerpt`); `ChatSidebar.tsx` fallback chain | from public docs |
| Rename / delete | Right-click menu: Rename (inline) and Delete (with confirmation). | ui "Rename", "Delete", "Failed to rename chat"; sym `ui.(*Server).renameChat`, `deleteChat` | seen in code |
| Edit a past user message | Edit a user message. The chat is cut at that index and generation runs again from there. | src `Message.tsx` `onEditMessage(content, messageIndex)`; `ui.go` `chat` truncates at `req.Index`; ui "Press ESC to cancel editing"; JSON tag `index,omitempty` | seen in code |
| Regenerate / branch | No separate regenerate button and no branching. `forceUpdate` re-runs generation internally. | src `Message.tsx` (not present); JSON tag `forceUpdate,omitempty` | from public docs |
| Search, pin, archive | Not present. | src `ChatSidebar.tsx`; no matching sql columns | from public docs + inferred |
| Copy answer | Copy button on assistant messages. | ui "Copy", "Copied!" | seen in code |

## 2. Projects / workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Projects | **None.** There are no projects, folders, per-project instructions or AGENTS.md support. | sql (no tables); no UI text | seen in code (absence) |
| `working_dir` setting | A stored working directory. Nothing in the chat handler uses it. It is probably left over from an older agent mode. | sql `settings.working_dir`; src `ui.go` (Agent and Tools flags only returned by `getSettings`) | inferred |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Long-term memory | **None.** Each chat keeps only its own history. | sql (no memory table) | seen in code (absence) |
| Context length | A slider in settings sets how much conversation local models "remember". | ui "Context length determines how much of your conversation local LLMs can remember…"; sql `context_length` | seen in code |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Pick from local and cloud models, with search ("Find model..."). The last selection is remembered. | ui "Select model", "Find model...", "No models found"; sql `selected_model`; src `ModelPicker.tsx` | seen in code |
| Auto-pull | Choosing a model you do not have downloads it while you chat, with a progress display. | src `ui.go` `chat` → `c.Show` then `c.Pull`, streamed `download` events; ui "Downloading model"; `ui/responses.DownloadEvent` | seen in code |
| Delete / copy models | **Not in the UI.** Use the CLI `ollama rm`, `ollama cp`. (The bundled ollama-js client has `delete()`, but no UI calls it.) | cli; ui-js `async delete(t)` in the client library | inferred |
| Model location | Choose the folder where models are stored. | ui "Model location", "Location where models are stored."; sql `models` | seen in code |
| Cloud models | Run larger hosted models through an ollama.com account. They can be turned off, and there is an "airplane mode". | ui "Cloud models require an Ollama account", "Cloud models are off"; sql `turbo_enabled`, `airplane_mode`; `/api/v1/cloud`, `/api/v1/models/cloud` | seen in code |
| Think toggle + level | Turn reasoning on or off and pick a level. Shows the thinking text and how long it took. | ui "Enable think mode", "Disable think mode"; sql `think_enabled`, `think_level`; src `ThinkButton.tsx`, `Thinking.tsx` | seen in code |
| Upstream update check | Checks whether a newer version of the selected model exists. | sym `ui.(*Server).checkModelUpstream`; `/api/v1/model/upstream`; src `DisplayStale.tsx` | seen in code |
| Recommendations | Suggests models that fit this device. | `/api/experimental/model-recommendations`; ui "Choose models available to your account and device." | seen in code |
| Compute info | Shows the inference device (GPU/CPU). | `/api/v1/inference-compute`; sym `server.GetInferenceInfo` | seen in code |

## 5. Tools: MCP, plugins, skills, web search

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Web search + fetch | A toggle that gives the model `web_search` and `web_fetch` tools. Needs an Ollama account. | ui "Enable web search", "Web search requires an Ollama account"; sym `tools.(*WebSearch)`, `tools.(*WebFetch)`; sql `websearch_enabled` | seen in code |
| Browser tools (gpt-oss) | For gpt-oss models: `browser.search`, `browser.open` and `browser.find`. Browser state is saved per chat. | sym `tools.(*BrowserSearch|BrowserOpen|BrowserFind)`, `store.UpdateChatBrowserState`; sql `chats.browser_state`; src `ui.go` `supportsBrowserTools` | seen in code |
| Tool loop | Runs several rounds of tool calls through a tool registry. Tools are off when the last message has attachments. | sym `tools.(*Registry).Execute`; src `ui.go` | seen in code |
| "Tools mode" / "Agent mode" | Leftover switches ("Use single-turn / multi-turn tools…"). Saved but not wired into the chat handler. | ui "Enable Tools Mode", "Enable Agent Mode"; sql `tools`, `agent` | inferred |
| MCP, plugins, skills | **None** in the app. | no strings | seen in code (absence) |

## 6. Agent sessions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Built-in coding agent | **None.** There are no local or cloud tasks, worktrees, sessions or subagents. | absence | seen in code (absence) |
| "Apps" / integrations hub | Instead of its own agent, Ollama **feeds models to other agents**. It can connect Claude Desktop (map each Claude model option to an Ollama model, auto mode, restart Claude) and ChatGPT/Codex desktop (add Ollama models to the Codex model picker). | ui "Power your existing coding apps with open models", "Choose which Ollama model Claude uses for each model option.", "Ollama models alongside OpenAI models in the ChatGPT Codex model picker"; sql `claude_desktop_used`, `codex_desktop_used`; `/api/v1/integrations/{integration}/models`; src `ClaudeDesktopModelsSettings.tsx`, `CodexDesktopModelsSettings.tsx` | seen in code |
| `ollama launch` | The CLI starts or configures agent tools on Ollama models: Claude Code, Codex, ChatGPT app, OpenCode, Droid, Copilot CLI, Cline, VS Code, Hermes, OpenClaw, Kimi, Qwen Code, Pi and more. It supports `--model` and `--restore`. | cli `ollama launch --help` | seen in code |
| Menu-bar entry | Menu bar items Open Ollama, Settings..., Quit and Restart to update. Can show connected apps at the top. | strings "Open Ollama", "Quit Ollama", "Settings...", "Restart to update"; ui "Show apps in menu" | seen in code |
| Automations / scheduling | None. | absence | seen in code (absence) |

## 7. Artifacts / previews / file outputs

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Rich markdown | Code blocks with syntax highlighting (Shiki grammars), tables you can download, and Mermaid diagrams. | ui "Download table", "Mermaid chart", "Loading diagram...", "Show Code"; ui-js shiki language bundles | seen in code |
| Image download | Download generated or attached images. | ui "Download image", "Download file" | seen in code |
| Artifacts / canvas | None. | absence | seen in code (absence) |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Attachments | Drag and drop, paste or pick files, several at once. Images go to vision models. Other files, including PDF text, are inlined into the prompt. | ui "Drop files here or paste from clipboard…", "Upload multiple files", "This model does not support images", "File too large"; sym `ui.extractPDFText`, `ui.convertBytesToText`, `ui.isImageAttachment` | seen in code |
| Voice, slash commands, @mentions | None. | absence | seen in code (absence) |

## 9. Permissions, sandbox, approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Network exposure | "Expose Ollama to the network" lets other devices or services reach the server. | ui "Expose Ollama to the network", "Allow other devices or services to access Ollama."; sql `expose` | seen in code |
| URL allowlist for fetch | Web fetch only opens URLs that came from search results or the user. | sym `tools.WithAllowedDirectURLs`, `tools.allowedDirectURL`; ui "Blocked URL: " | seen in code |
| Claude auto mode | For the Claude Desktop integration only: "Let Claude decide when to ask before making changes." | ui | seen in code |
| Command approvals / sandbox | None. The app does not run commands. | absence | seen in code (absence) |

## 10. Git / diff / PR / code review

None. | absence | seen in code (absence)

## 11. Project management / task tracking

None. | absence | seen in code (absence)

## 12. Notifications, multi-device, sync

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Account sign-in | Sign in to ollama.com for cloud models and web search. | ui "Sign In", "Sign out", "Ollama account"; sym `auth.BuildConnectURL`, `store.SetUser` | seen in code |
| Chat sync across devices | None. Chats live in local SQLite only. | sql | seen in code (absence) |
| Auto-update | Downloads updates automatically. You can turn it off. | ui "Auto-download updates"; sql `auto_update_enabled`; Squirrel | seen in code |
| Notifications | None found. | absence | inferred |

## 13. Settings and customization

All settings live in one `settings` row. The controls are:
- expose to network
- model location
- context length
- cloud on/off or airplane mode
- web search
- think and think level
- auto-update
- sidebar open/closed
- window size
- the last home view (chat or apps)

Evidence: sql `settings` columns; ui "Settings"; src `Settings.tsx`. Confidence: seen in code.

## What matters most for Warpcore

- Ollama's app is a **minimal local chat**. It keeps a flat, date-grouped history with manual titles and edit-and-rerun. It has no projects, memory, search or pins, and no agent sessions.
- Its strategic move is to be a **model provider for other agents**: Claude Desktop, the Codex desktop picker, and `ollama launch` for about 18 coding CLIs. It is not trying to manage sessions itself.
- The useful patterns for Warpcore are small:
  - title → first-message excerpt → date as a fallback chain, so there is never a blank title
  - auto-pull with inline progress
  - a per-chat saved browser state for tool continuity
