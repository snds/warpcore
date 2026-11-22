# Zed — Agent Panel feature inventory

## Version and date checked

- **Checked on:** 2026-11-21.
- **Source:** github.com/zed-industries/zed, shallow sparse clone of `main` at commit `2f808b3c` (Nov 21, 2026). I read the crates `agent`, `agent_ui`, `agent_servers`, `acp_thread`, `agent_settings`, `prompt_store`, `action_log` and `context_server`, plus `docs/src/ai/*.md`. The workspace pins `agent-client-protocol = 5.4.0` with the `unstable` and `unstable_protocol_v2` features (`Cargo.toml`).
- **Shipped app:** `Zed.app` 1.29.3, build 20261120.153417 (`Info.plist`). It is native Rust and was never launched. I confirmed features with `strings` on `Contents/MacOS/zed` (74k strings, saved to `scratchpad/rea/zed/zed-strings.txt`). Found in the binary: `agent::NewThread`, `agent::ArchiveSelectedThread`, `agents_sidebar::ToggleThreadSwitcher`, `agents_sidebar::ToggleThreadHistory`, `agent::RenameSelectedThread`, `agent::ManageSkills`, `agent::CreateSkillFromUrl`, `zed::AcpRegistry`, `dev::OpenAcpLogs`, `workspace::UseAgenticLayout`, the tools `create_thread`, `spawn_agent`, `ask_user` and `list_agents_and_models`, and the strings "Context Compacted", "Regenerate Thread Title", "Import Threads", `sandbox_permissions`, `prevent_idle_sleep`, `terminal_init_command`, `auto_compact`, `subagent_model` and "Steer". **Not found:** "Restore Checkpoint" or a rules library key, which fits their removal.
- **Changed since earlier research:**
  - Text threads are removed (`docs/src/ai/text-threads.md`).
  - The Rules Library was replaced by **Skills + AGENTS.md instructions** in v1.4.0 (`docs/src/ai/rules.md`).
  - The old git-snapshot "Restore Checkpoint" is gone. It is replaced by **rewind**: `acp_thread::AcpThread::rewind` truncates the thread and rejects the action-log edits made after that point.
  - A Threads Sidebar with projects, worktree isolation and terminal threads has landed.
- **Confidence labels:** *from source* = read in the repo; *from docs* = zed.dev docs (mirrored in the repo as `docs/src/ai/`); *announced only* = blog or marketing only. A "+ binary" note means the string is confirmed in the 1.29.3 binary.

Paths are relative to the repo root. Docs pages map to `https://zed.dev/docs/ai/<page>`.

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Threads | Each conversation is a thread with its own agent, context window and history. It is stored in SQLite (`agent/src/db.rs`, `thread_store.rs`). | `docs/src/ai/agent-panel.md`; `crates/agent/src/db.rs` | from source + docs |
| Edit a past message | Click any sent message, change it, and resubmit. | agent-panel.md#editing-messages | from docs |
| Rewind (replaces checkpoints) | Rewinding to a user message removes it and everything after it, and **rejects the file edits made from that point** (action log). It needs the agent to support `truncate`. | `crates/acp_thread/src/acp_thread.rs` (`pub fn rewind`); `crates/acp_thread/src/connection.rs` (`fn truncate`) | from source |
| Queue and steer | Messages sent while the agent works are queued. You can edit or remove them, and "Send Now" (double-Enter) sends one immediately. "Steer" sends a queued message at the next step boundary (Zed Agent only). | agent-panel.md#queueing-messages; "Steer" in binary | from docs + binary |
| Titles | Auto-generated, editable inline, and "Regenerate Thread Title". `agent.auto_generate_thread_titles=false` uses the first line instead. A separate `title_override` is stored in sidebar metadata. ACP `set_title` is supported. | agent-panel.md#thread-titles; `crates/agent_ui/src/thread_metadata_store.rs` (`title_override`); `connection.rs` (`AgentSessionSetTitle`) | from source + docs + binary |
| History, archive, delete | The Threads Sidebar archives threads. Thread History holds all threads across projects, grouped by Today, Yesterday, This Week and so on. Restore or delete permanently. Fuzzy title search. | parallel-agents.md#threads-history; `crates/agent_ui/src/threads_archive_view.rs` (labels "Archive Thread", "Show Only Archived Threads", "Today", "Past Week") | from source + docs |
| Draft persistence | Unsent prompt drafts are saved per thread and shown as a sidebar label. | `crates/agent_ui/src/draft_prompt_store.rs` | from source |
| Compaction | Automatic summary of earlier messages at 90% of the context window (configurable as %, tokens or tokens-left). Manual `/compact`. A "Context Compacted" entry you can expand. "New From Summary" starts a fresh thread seeded with a summary. | agent-settings.md#automatic-compaction; `crates/acp_thread/src/compaction.rs` | from source + docs + binary |
| Export and copy | Open the thread as Markdown. Copy or paste a whole thread through the clipboard as base64 `SharedThread` JSON (title, messages, model). | agent-panel.md#context-menu; `crates/agent/src/db.rs` (`SharedThread`); `crates/agent_ui/src/agent_panel.rs` (`copy_thread_to_clipboard`) | from source |
| Navigation | Jump between prompts, scroll to top or bottom, and keyboard paging. | agent-panel.md#navigating-the-thread | from docs |

## 2. Projects / workspaces (rules, project context)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Threads grouped by project | The sidebar groups threads by project (the set of workspace folder paths). Linked worktrees group under their main repo. | parallel-agents.md#threads-sidebar; `crates/agent/src/db.rs` ("workspace folder paths… used for grouping threads by project") | from source + docs |
| Multiple and multi-root projects | Several projects in one sidebar (local or remote). A multi-root project lets one thread work across several folders. | parallel-agents.md#multiple-projects | from docs |
| Instructions | Personal `~/.config/zed/AGENTS.md`, file-watched (`user_agents_md.rs`). The project file is the first match of `.rules`, `.cursorrules`, `.windsurfrules`, `.clinerules`, `.github/copilot-instructions.md`, `AGENT.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`. | `docs/src/ai/instructions.md`; `crates/agent_settings/src/user_agents_md.rs` | from source + docs |
| Rules Library (removed) | On-demand rules were migrated to Skills, and default rules to the global AGENTS.md. | `docs/src/ai/rules.md`; `crates/prompt_store/src/rules_to_skills_migration.rs` | from source + docs |
| Worktree trust | Project-local skills only load in trusted worktrees. | skills.md#project-local-trust | from docs |
| Remote projects | SSH, WSL and dev containers. Skills and credentials come from the remote side. | skills.md#remote-projects; external-agents.md#remote-projects | from docs |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| No automatic memory | Zed has **no built-in long-term memory store**. Durable context comes from AGENTS.md instructions, Skills, @-mentioning past threads, and compaction summaries. | instructions.md; skills.md; agent-panel.md#adding-context (absence of a memory feature) | from docs |
| @-mention a previous thread | Pulls an old thread in as context. `MentionUri::Thread`. | `crates/acp_thread/src/mention.rs` | from source |
| New From Summary | Carries a summary into a fresh thread. | agent-panel.md#new-thread | from docs |
| External agents' own memory | Claude Agent and others keep their own memory and `CLAUDE.md`. Zed does not manage it. | external-agents.md#configuration-boundaries | from docs |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker and favourites | Pick provider plus model. Star favourites and cycle them (`agent::CycleFavoriteModels`). A "No tools" label shows for models without tool support. | agent-panel.md#changing-models; `crates/agent_ui/src/model_selector.rs` | from source + docs |
| Access paths | Zed-hosted models, API keys (BYOK: Anthropic, OpenAI, Google, OpenRouter, Bedrock, Anthropic- or OpenAI-compatible…), existing subscriptions (Copilot, ChatGPT, Claude), and gateways. | `docs/src/ai/llm-providers.md`, `use-api-access.md`, `use-an-existing-subscription.md`, `use-a-gateway.md` | from docs |
| Local models | llama.cpp, Ollama, LM Studio, and local OpenAI-compatible servers. | `docs/src/ai/use-a-local-model.md` | from docs |
| Per-feature models | Separate model settings for inline assist, commit messages, thread summary, compaction and subagents (with thinking, effort and speed). | agent-settings.md#feature-specific-settings, #subagent-models | from docs + binary |
| Profiles set a default model | See section 13. | agent-profiles.md | from docs |
| Edit predictions | Zeta (Zed's open model) is the default. Alternatives are Copilot, Mercury, Codestral and local models. This is separate from the agent. | `docs/src/ai/edit-prediction.md` | from docs |

## 5. Tools: MCP, extensions, external agents (ACP), workflows

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Built-in tools | read_file, grep, find_path, list_directory, diagnostics, fetch, search_web (Pro), edit_file, write_file, move/copy/delete/create, terminal, skill, `spawn_agent`, `create_thread`, `ask_user`, `list_agents_and_models`, LSP tools (go_to_definition, find_references, rename, code actions). | `docs/src/ai/tools.md`; `crates/agent/src/tools/*.rs` | from source + docs + binary |
| MCP context servers | Tools and Prompts are supported, with live `tools/list_changed`. Local (stdio) or remote servers with OAuth (`context_server/src/oauth.rs`). Install from extensions or as custom servers. Zed forwards its MCP servers to ACP agents. | `docs/src/ai/mcp.md`; `crates/context_server/src/` | from source + docs |
| **ACP external agents** | Agents such as Claude Agent, Codex, Gemini CLI, OpenCode, Copilot, Cursor, Pi and Poolside run as separate processes speaking ACP over stdio. Install from the **ACP Registry** (`zed::AcpRegistry`) or add `agent_servers.<id>` as a custom command. The extension-provided agents are deprecated. | `docs/src/ai/external-agents.md`; `crates/agent_servers/src/{acp.rs,custom.rs}` | from source + docs + binary |
| Terminal threads | Run any CLI or TUI (claude, codex, amp…) in a terminal-backed thread in the sidebar. `agent.terminal_init_command` auto-runs a command. | `docs/src/ai/terminal-threads.md`; `crates/agent_ui/src/terminal_thread_metadata_store.rs` | from source + docs + binary |
| Skills (workflows) | `SKILL.md` folders in `~/.agents/skills/` or `<project>/.agents/skills/` (Agent Skills spec). The model loads them or you run `/name`. A Skills Manager, `/create-skill`, import from a GitHub URL, and `zed://skill?data=` share links. A 50 KB catalog budget. | `docs/src/ai/skills.md`; `crates/agent/src/global_skills.rs`, `tools/skill_tool.rs` | from source + docs + binary |
| Extensions | MCP servers can ship as Zed extensions. | mcp.md#as-extensions | from docs |

### ACP in detail (relevant to Synapse)

From `crates/acp_thread/src/connection.rs` (the `AgentConnection` trait), `crates/agent_servers/src/acp/{v1,v2}.rs` and `crates/acp_thread/src/*`:

- **Two protocol versions** are spoken: ACP v1 and v2 (`acp/v1.rs`, `acp/v2.rs`). The native Zed Agent also implements the same trait (`crates/agent/src/native_agent_server.rs`), so first-party and external agents share one UI.
- **Session lifecycle capabilities**, each advertised by the agent:
  - `new_session`;
  - `load_session` (with history replay);
  - `resume_session` (without replay);
  - `close_session`;
  - `list_sessions` / `delete_session(s)` (`AgentSessionList`);
  - `supports_session_history`;
  - additional working directories;
  - `truncate` (rewind);
  - `set_title`;
  - `retry`;
  - `cancel`, `cancel_tool_call`, `cancel_terminal`.
- **Config surfaces:** session modes, `session_config_options` (model, effort, fast mode and so on, shown in the composer), and a model selector.
- **Auth:** `auth_methods`, `authenticate`, `logout`, terminal-based login.
- **Rich content:** tool calls with diffs (`diff.rs`), terminals (`terminal.rs`), plans (`Plan`, `PlanEntry` in `acp_thread.rs`), elicitation forms (`elicitation.rs`), notices, slash commands (`commands.rs`), and prompt capabilities (images, embedded context).
- **Subagents RFD:** subagents announced by a parent session are tracked with label, working directory and cancellability, and are never loaded or resumed directly (`subagents.rs`, `announces_subagents`).
- **Client-generated message IDs** and "receipt submissions", for agents that acknowledge acceptance separately from completion.
- **Thread import:** Zed lists an external agent's sessions over ACP and imports them into Thread History (`crates/agent_ui/src/thread_import.rs`; external-agents.md#importing-threads). Re-import is safe.
- **MCP forwarding:** Zed passes its configured MCP servers to the agent in `session/new`.
- **Debugging:** `dev::OpenAcpLogs` shows the raw ACP traffic.

**Why it matters for Synapse:** if Synapse or Warpcore exposes an ACP agent, it gets Zed's thread UI for free: sidebar, history, import, rewind, titles, modes, plans and permissions. If Warpcore acts as an ACP *client*, the same trait shows the full set of session operations to support.

## 6. Agent sessions (deep section)

### 6a. Inventory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Threads Sidebar | All threads and terminal threads, grouped by project. Each row shows title, status indicator and agent. Filter or search, set position and width, auto-open. The "Agentic" panel layout puts the agent and sidebar on the left. | `docs/src/ai/parallel-agents.md`; `workspace::UseAgenticLayout` in binary | from docs + binary |
| Parallel threads | Any number of threads at once, each with a different agent if you like (Zed Agent, Claude, Codex…). | parallel-agents.md#running-multiple-threads | from docs |
| Thread switcher | A Ctrl+Tab-style cycle through recent threads. | parallel-agents.md#switching-threads; `agents_sidebar::ToggleThreadSwitcher` in binary | from docs + binary |
| Session status | Status comes from `AcpThreadEvent` (StatusChanged, Stopped, ToolAuthorizationRequested, ActivityConfirmedIdle, ConnectionLost, Error, TitleUpdated, TokenUsageUpdated…), shown as sidebar indicators. | `crates/acp_thread/src/acp_thread.rs` (`AcpThreadEvent::*`) | from source |
| Worktree isolation | A title-bar worktree picker creates a linked git worktree (detached HEAD). The `create_worktree` task hook runs setup. **Archiving a thread saves the worktree's git state (staged, unstaged and original commits) and removes it from disk. Restoring the thread restores the worktree.** | parallel-agents.md#worktree-isolation; `crates/agent_ui/src/thread_worktree_archive.rs`; `thread_metadata_store.rs` (`staged_commit_hash`, `unstaged_commit_hash`, `original_commit_hash`, `branch_name`) | from source + docs |
| Agent-spawned sibling threads | The `create_thread` tool starts a *separate* sidebar thread (optionally in a new worktree, `base_ref`, `worktree_name`) after you approve. The parent gets back only title, agent and model. | `crates/agent/src/tools/create_thread_tool.rs` | from source + binary |
| Subagents | `spawn_agent` runs a subagent with its own context window. Results come back to the parent. The model can be set separately (`agent.subagent_model`). | tools.md#spawn_agent; `crates/agent/src/tools/spawn_agent_tool.rs` | from source + docs + binary |
| Resume and restore | Restore from history reopens the thread, and its worktree if needed. External agents use ACP `load_session` / `resume_session`. Imported threads can be continued. | parallel-agents.md; `connection.rs` | from source + docs |
| Handoff / summary | "New From Summary" moves a thread into a fresh one. `@thread` mentions. Copy/paste thread as JSON. | agent-panel.md | from docs + source |
| Keep system awake | Zed holds back idle sleep while a thread generates (`agent.prevent_idle_sleep`). | agent-panel.md#prevent-idle-sleep | from docs + binary |
| Background / cloud | **None.** Threads run in the local Zed process (or on the remote host for remote projects). There is no cloud agent runner. | absence in docs and source | from docs (absence) |
| Naming | Auto titles, manual rename (`agent::RenameSelectedThread`), regenerate. Terminal threads take their title from the terminal process (Codex `/title`, Amp…). | agent-panel.md#thread-titles; terminal-threads.md#terminal-thread-titles | from docs + binary |

### 6b. Session continuity: fit to "too many sessions, odd names, where did I leave off"

- **Strong:**
  - one sidebar for every agent type, grouped by project;
  - archive, then restore with the worktree brought back;
  - fuzzy title search;
  - draft persistence;
  - importing Claude and Codex sessions into one history;
  - title regeneration.
- **Missing:**
  - status-based triage (no Kanban or "needs you" inbox beyond per-row indicators and OS notifications);
  - project-level memory;
  - per-project long-running context (each thread is independent; `create_thread` siblings cannot be watched or controlled by the parent);
  - multi-device sync of threads (they are local SQLite).
- **Naming help:** auto title plus manual override plus regenerate. No automatic re-titling.

## 7. Artifacts / previews / deploys

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Review multibuffer | All agent edits are shown in one multi-file diff tab. | agent-panel.md#reviewing-changes; `crates/agent_ui/src/agent_diff.rs` | from source + docs |
| Thread as Markdown | Export the transcript. | agent-panel.md | from docs |
| Previews / deploys | **None.** There is no web preview or deploy feature in the agent. | absence | from docs (absence) |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| @-mentions | Files, directories, symbols, selections, terminal selections, past threads, rules, skills, diagnostics, git (branch) diffs, merge conflicts, fetched URLs, pasted images. | `crates/acp_thread/src/mention.rs` (`MentionUri` variants); agent-panel.md#adding-context | from source + docs |
| Smart paste | Multi-line code copied from a buffer becomes a mention with file context. `agent::PasteRaw` pastes plain text. | agent-panel.md#adding-context | from docs |
| Images | Drag, paste or @-mention, for vision models. | agent-panel.md#images-as-context | from docs |
| Slash commands | `/compact`, `/skill-name`, `/create-skill`, and agent-provided ACP commands (`acp_thread/src/commands.rs`, e.g. Claude's `/login`). | agent-panel.md; skills.md; external-agents.md | from source + docs |
| Ask-user forms | The agent can ask a question with options or free text, rendered as a form (`ask_user` tool, ACP elicitation). | `crates/agent/src/tools/ask_user_tool.rs`; `crates/acp_thread/src/elicitation.rs` | from source + binary |
| Unicode confusables guard | Flags look-alike characters. | `crates/agent_ui/src/unicode_confusables.rs` | from source |
| Voice | **None** found for the agent. Voice exists only as call audio in collaboration. | no microphone, dictation or speech strings in the agent crates | from source (absence) |

## 9. Permissions, tool approvals, auto-run, sandbox

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Tool permissions | `agent.tool_permissions` with a `default` of confirm, allow or deny, and per-tool regex `always_allow`, `always_deny` and `always_confirm`. Precedence: built-in rules > deny > confirm > allow > tool default > global default. MCP tools are keyed `mcp:<server>:<tool>`. | `docs/src/ai/tool-permissions.md`; `crates/agent/src/tool_permissions.rs` | from source + docs |
| Approval card | Allow once / Deny once / Always for tool / Always for pattern. A safe pattern is extracted from the shell command (`pattern_extraction.rs`, with chained-command parsing for 15+ shells). | tool-permissions.md#permission-request-in-the-ui; `crates/agent/src/pattern_extraction.rs` | from source + docs |
| Hard-coded guards | Recursive deletion of `/`, `~`, `$HOME`, `.` and `..` is always blocked. Edits to `.zed/`, `.agents/skills/` and symlinks pointing out of the project always prompt. | tool-permissions.md#built-in-security-rules | from docs |
| OS sandbox | The terminal and fetch tools run in Seatbelt (macOS), Bubblewrap (Linux) or WSL+bwrap (Windows). Project writes are allowed, `.git` is read-only, network is blocked unless approved, and Unix sockets are blocked. Grants last for one call, the thread (persisted per thread), or always (`agent.sandbox_permissions`). The padlock icon shows sandbox state. | `docs/src/ai/sandboxing.md`; `crates/agent/src/sandboxing.rs`; `db.rs` (per-thread grants) | from source + docs + binary |
| Profiles limit tools | Write / Ask / Minimal, plus custom profiles. | agent-profiles.md | from docs |
| Scope limit | Sandbox and permissions apply to the Zed Agent only, not to ACP agents or terminal threads (those use the agent's own rules plus ACP permission requests). | sandboxing.md; external-agents.md#configuration-boundaries | from docs |

## 10. Git / diff / PR / code review

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Accept or reject hunks | Per-hunk or all, in the review multibuffer or inline (`agent.single_file_review`). | agent-panel.md#reviewing-changes; `crates/action_log/src/action_log.rs` | from source + docs |
| Branch-diff mention | `@` a branch diff as context. | `mention.rs` (`GitDiff`) | from source |
| Commit message generation | A dedicated model and instructions (`agent.commit_message_model`, `commit_message_instructions`). | agent-settings.md#feature-specific-settings | from docs |
| Worktrees and branches | Worktree and branch pickers in the title bar. Merge through normal git. | parallel-agents.md#worktree-isolation | from docs |
| PR / code review agent | **None** built in. Use an MCP server (for example GitHub) or an external agent. | absence | from docs (absence) |

## 11. Project management / task tracking (deep section)

### 11a. Inventory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Agent plans (todo list) | Agents can stream a **plan** of entries with status, and the UI shows progress and the in-progress entry. This is the ACP `session/update` plan. | `crates/acp_thread/src/acp_thread.rs` (`pub struct Plan`, `PlanEntry`, `in_progress_entry`) | from source |
| Profiles as modes | "Ask" profile for read-only planning. External agents may expose a Plan mode as an ACP session mode. | agent-profiles.md; `connection.rs` (`AgentSessionModes`) | from docs + source |
| Linear / Jira / GitHub | **No native integration.** Possible through MCP servers or an external agent. | mcp.md; absence | from docs (absence) |
| Tasks | Zed "tasks" are run configurations (with the `create_worktree` hook), not to-dos. | parallel-agents.md | from docs |

### 11b. Notes for Warpcore

Zed treats project management as out of scope. A plan exists only inside a single thread. Projects are just folder groups in the sidebar. The useful pieces to copy are protocol-level:

- the ACP plan entries;
- session list and import;
- worktree archive and restore tied to thread lifecycle.

## 12. Notifications, multi-device, collaboration, sync

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Notifications | An OS notification and/or sound when the agent finishes or waits for you while Zed is in the background (`agent.notify_when_agent_waiting`, `agent.play_sound_when_agent_done`). A terminal-thread bell (BEL) triggers the same, with setup notes for Claude Code, Amp, OpenCode and Pi. | agent-panel.md#get-notified; terminal-threads.md#notifications | from docs |
| Follow the agent | The crosshair button makes the editor jump to every file the agent reads or edits. Cmd/Ctrl-submit auto-follows. | agent-panel.md#following-the-agent | from docs |
| Multiplayer collaboration | Channels, shared projects, real-time co-editing with cursors, voice calls, and contacts. **Agent threads are not shared** through collaboration. The Inline Assistant works in channel notes. | https://zed.dev/docs/collaboration/overview; inline-assistant.md | from docs |
| Thread sharing | Only by copy/paste of base64 thread JSON, or by rating a response (which sends it to Zed). | `crates/agent_ui/src/agent_panel.rs`; agent-panel.md#feedback | from source + docs |
| Multi-device sync | **None** for threads (local SQLite). Settings sync is not covered here. | `crates/agent/src/db.rs` | from source |
| Cross-channel DB read | Sidebar metadata can be read from another release channel's database (Preview / Stable) for import. | `crates/agent_ui/src/thread_metadata_store.rs` | from source |

## 13. Settings and customization

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Agent profiles | Built-in Write, Ask and Minimal profiles. Custom or forked profiles choose built-in and MCP tools plus a default model (`agent.profiles`). | `docs/src/ai/agent-profiles.md`; `crates/agent_settings/src/agent_profile.rs` | from source + docs |
| Agent settings | Auto compact, per-feature models, temperature, threads-sidebar position, width and auto-open, notifications, prevent idle sleep, single-file review, auto titles, terminal init command, favourite models. | `docs/src/ai/agent-settings.md`; `crates/agent_settings/src/agent_settings.rs` | from source + docs |
| Per-agent settings | `agent_servers.<id>` (command, args, env) for ACP agents. "Agent Options" shows an agent's other config options. | external-agents.md#custom-agents, #agent-auth-config | from docs |
| Settings UI and keymaps | The Settings Editor has AI pages. Every action can be bound to a key. | docs | from docs |
| Privacy | Rating a response sends the thread to Zed. Nothing is collected without a rating. | agent-panel.md#feedback; privacy-and-security.md | from docs |

---

### Evidence artifacts

- Source clone: `scratchpad/src/zed/` (sparse: agent crates + `docs/src/ai`).
- Binary strings: `scratchpad/rea/zed/zed-strings.txt`.
