# Claude Code CLI: feature inventory

- **Version:** 2.1.311 (string `// Version: 2.1.311` in every embedded chunk).
- **Binary:** `/opt/homebrew/Caskroom/claude-code/2.1.311/claude`. It is a 276 MB Mach-O arm64 file. It is a Bun single-file executable. The JS lives in a virtual filesystem (`/$bunfs/root/chunk-*.js`, `// @bun @bytecode`).
- **Method:** static analysis only. I ran `strings -n 6` (432k lines) and `claude --help` plus subcommand `--help`. I pulled context around key strings with a small Python script. I checked against the public docs at code.claude.com/docs (index: `https://code.claude.com/docs/llms.txt`). I did not start any session.
- **REA:** I did not need REA's JS extractor. The strings already held readable bundle source: command registry objects, the zod settings schema with `.describe()` text, tool-name constants, and transcript entry types.
- **Scratch evidence:** `/private/tmp/claude-501/-Users-snds-Projects-warpcore--claude-worktrees-warpcore-agent-chat-analysis-1219f8/dce064c8-f6c0-488e-93c0-43621a662aa8/scratchpad/rea/claude-code/` holds these files:
  - `strings.txt`, `help.txt`, `subhelp.txt`
  - `cmds1.txt` and `cmds2.txt`: slash commands
  - `env.txt`: 817 `CLAUDE_CODE_*` environment variables
  - `gates.txt`: 3,327 `tengu_*` telemetry and feature-gate names
  - `settings_keys.txt`: 137 described settings keys

**Confidence key:**
- **Binary:** the string or symbol is in the binary.
- **Docs:** confirmed from public docs.
- **Flag-gated:** the code exists but sits behind a GrowthBook/statsig gate (`tengu_*`), an `@internal` setting, an `EXPERIMENTAL` env var, or a plan or rollout.

Most rows are "Binary + Docs".

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Continue | Reopens the last session in this folder | `-c, --continue` | Binary + Docs |
| Resume / picker | Reopens a session by ID, name or transcript path, or opens a picker | `-r, --resume [value]`; `/resume`; docs `/en/sessions` | Binary + Docs |
| Resume from PR | Finds the session that made a PR | `--from-pr`; transcript entry `pr-link`; `tengu_session_linked_to_pr` | Binary + Docs |
| Fork on resume | Resumes as a copy with a new ID | `--fork-session` | Binary + Docs |
| /branch | Copies the conversation at this point and switches into the copy | `name:"branch"` "Create a branch of the current conversation at this point" | Binary + Docs |
| /fork | Copies the conversation into a new background session; you keep working here | `name:"fork"` "Copy this conversation into a new background session…" | Binary + Docs |
| Rewind / checkpoints | Undoes code and conversation back to an earlier turn | `name:"rewind",aliases:["checkpoint","undo"]`; setting `fileCheckpointingEnabled` "Snapshot files before edits so /rewind can restore them"; `file-history-snapshot`; docs `/en/checkpointing` | Binary + Docs |
| /compact | Summarizes history to free context | `name:"compact"`; `tengu_compact*` | Binary + Docs |
| Auto-compact window | Sets how full the context gets before it summarizes itself | `--autocompact <auto\|tokens>`; `/autocompact`; `autoCompactEnabled`, `autoCompactWindow` | Binary + Docs |
| Idle / precomputed compaction | Compacts while you are away; can prepare the summary ahead of time | `idleCompaction`, `precomputeCompactionEnabled`; `tengu_idle_compact_fired`, `tengu_precomputed_compact_*` | Binary (partly flag-gated) |
| /clear | Starts empty; the old session stays on disk | "Start a new session with empty context; previous session stays on disk" | Binary + Docs |
| Session naming | You set a name at start, mid-session, or from the picker | `-n, --name`; `/rename` (alias `name`); picker Ctrl+R; entry `custom-title` | Binary + Docs |
| Auto title | A Haiku-class model writes a title from the first prompt | `generateSessionTitle`, `saveAiGeneratedTitle`, entry `ai-title`, `tengu_session_title_generated` | Binary + Docs |
| Plan-derived title | Accepting a plan renames the session after the plan | docs `/en/sessions` "On plan accept" | Docs |
| Session recap ("while you were away") | A one-line recap shows when you come back after 5+ minutes, or on demand | `/recap` "Generate a one-line session recap now"; setting `awaySummaryEnabled` (@internal) "shown when you return after being away for 5+ minutes"; `away_summary_generate` | Binary, flag-gated |
| Search sessions | Search and filter in the picker; filter by branch, worktree or all projects; preview | `tengu_session_search_toggled`, `_branch_filter_toggled`, `_worktree_filter_toggled`, `_all_projects_toggled`, `_preview_opened`, `_group_expanded` | Binary + Docs |
| Export | Copies or saves a readable transcript | `/export` | Binary + Docs |
| /copy | Copies Claude's last (or Nth) reply | `name:"copy"` | Binary |
| /btw | Asks a side question without disturbing the main thread | `name:"btw"` | Binary + Docs |
| /goal | Sets a done-condition; Claude keeps going until a separate checker agrees | `/goal`; `ProposeGoal` tool; `tengu_goal_*`; `modelProposedGoals` (@internal); docs `/en/goal` | Binary + Docs |
| Cross-device resume | Continues the session in the desktop app or cloud | `--desktop`, `/desktop` (alias `app`), `/teleport` (alias `tp`), `--teleport` | Binary + Docs |
| Insights report | Writes a report analyzing your past sessions | `/insights` | Binary |
| Purge data | Deletes a project's transcripts, tasks and file history | `claude purge [--all] [--dry-run]` | Binary + Docs |

## 2. Projects / workspaces

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| CLAUDE.md layers | Project, user, local and managed instruction files | `CLAUDE.local.md` (29 hits); `claudeMdExcludes`; `claudeMd` (managed) | Binary + Docs |
| `.claude/rules/` | Rule files, which can apply only to certain paths | `.claude/rules` (14 hits); docs `/en/memory` | Binary + Docs |
| /init | Generates CLAUDE.md, and with a newer variant optional skills and hooks too | `name:"init"`; `CLAUDE_CODE_NEW_INIT` | Binary + Docs |
| Project settings | Settings files at user, project, local and managed levels | `--setting-sources user,project,local`; `--settings` | Binary + Docs |
| add-dir | Gives tool access to more folders | `--add-dir`; `/add-dir` | Binary + Docs |
| /cd | Moves the session to another folder and relocates its storage | `name:"cd"` "Move this session to a new working directory" | Binary + Docs |
| Workspace trust | Asks before trusting a folder's config | "Workspace not trusted"; `--trust-workspace` (ultrareview) | Binary + Docs |
| **Claude "Projects"** (cloud) | One long-running coordinator conversation starts parallel "threads" (cloud sessions). It has an Overview grouped as Ready for review / Waiting on you / Working / Landing / Idle / Resolved, plus project memory, project instructions (16k chars), repos, files and scheduled tasks | docs `/en/claude-projects` (public beta: Pro/Max/Ultra, gradual rollout); binary `tengu_projects_thread_recap`, `tengu_projects_thread_state`, `tengu_bridge_projects_mount_wait`, "nothing reached the project thread" | Docs + Binary, flag-gated (rollout) |
| Run a project thread locally | A project thread runs on your machine through Remote Control | `claude remote-control --spawn worktree` (docs); `tengu_bridge_project_thread_requeue` | Docs + Binary |
| Monorepo support | Guidance for large codebases | docs `/en/large-codebases` | Docs |
| Import other agents | Imports config from Codex, Gemini or Cursor | `claude import [codex\|gemini\|cursor]`; `/import` | Binary |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| /memory | Edits CLAUDE.md files and memory settings | `name:"memory"` | Binary + Docs |
| Auto memory | Claude writes its own notes to `~/.claude/projects/<cwd>/memory/` with a `MEMORY.md` index | `autoMemoryEnabled`, `autoMemoryDirectory` ("defaults to ~/.claude/projects/<sanitized-cwd>/memory/"); `CLAUDE_CODE_DISABLE_AUTO_MEMORY`; "MEMORY.md content exceeds the prompt-index cap" | Binary + Docs |
| Auto-dream | Tidies and merges memory in the background | `autoDreamEnabled` "Enable background memory consolidation (auto-dream)" | Binary, flag-gated (server default) |
| Pause memory | Turns memory off for this session | `/pause-memory`; `tengu_auto_memory_session_toggled` | Binary |
| Team / org memory | Shared memory stores, synced across people | `tengu_team_mem_*` (sync, conflict, push), `tengu_org_memory_*` (project selected/switch) | Binary, flag-gated |
| Memory tools | Claude reads, lists and searches memory | `memory_list memory_search`; "memory content appears to contain a credential" screening; 100 KB cap | Binary, flag-gated |
| Agent memory | Subagents keep their own memory | `tengu_agent_memory_loaded` | Binary |
| `#`-to-memory shortcut | Prefixes a line with # to save it to memory | No clear string found in 2.1.311; docs now point to `/memory` and auto memory | Not confirmed (likely removed or renamed) |
| Credential guard | Refuses to write secrets into memory | "content_screened", "memory content appears to contain a credential or API k…" | Binary |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Aliases (fable, opus, sonnet) or full IDs | `--model`; `/model` "Set model for new sessions from this window (not saved)"; `modelPicker`, `availableModelsMatch`, `enforceAvailableModels` | Binary + Docs |
| Fallback model | Switches to another model when the main one is overloaded | `--fallback-model` (comma list) | Binary + Docs |
| Effort | low / medium / high / xhigh / max | `--effort`; `/effort`; `effortLevel`, `maxEffortLevel`; `tengu_ultra_effort` | Binary + Docs |
| Fast mode | Faster output on supported models | `/fast`; `fastMode`, `fastModePerSessionOptIn`; docs `/en/fast-mode` | Binary + Docs |
| Advisor | Consults a stronger model at hard moments | `/advisor`; `advisorModel`; docs `/en/advisor` | Binary + Docs |
| Subagent models | Each agent can set its own model; agent view sets defaults | `--agents` JSON; `claude agents --model`; `subagentPromptCacheTtl` | Binary + Docs |
| Thinking | Always-on thinking and visible summaries | `alwaysThinkingEnabled`, `showThinkingSummaries` | Binary + Docs |
| Ultracode | Runs workflow orchestration standing at any effort | setting `ultracode` | Binary, flag-gated |
| 3P providers | Bedrock, Vertex, Foundry and gateways | `/setup-bedrock`, `/setup-vertex`; `claude gateway` | Binary + Docs |
| Safety model switch | Changes model when safeguards flag a message | `switchModelsOnFlag` | Binary |

## 5. Tools: MCP, plugins, marketplaces, skills, hooks, output styles, slash commands

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| MCP servers | stdio, SSE, HTTP and WebSocket; OAuth login; import from Claude Desktop; project `.mcp.json` needs approval | `claude mcp add/add-json/get/list/login/logout/add-from-claude-desktop`; `--mcp-config`, `--strict-mcp-config`; `enableAllProjectMcpServers` | Binary + Docs |
| claude.ai connectors | Uses connectors from your account in the CLI | `allowAllClaudeAiMcps`, `disableClaudeAiConnectors` | Binary + Docs |
| Channels | MCP servers push messages into a running session | `channelsEnabled` (claude/channel capability); docs `/en/channels` | Binary + Docs |
| Tool search | Loads tool schemas only when needed | `ToolSearch` tool; `tengu_tool_search_*` | Binary + Docs |
| Plugins | Installs, enables, configures and inspects plugins (with token cost); scaffolds and evaluates them | `claude plugin configure/details/disable/enable/eval/init/install…`; `/plugin` (aliases plugins, marketplace); `--plugin-dir`, `--plugin-url`; `/reload-plugins` | Binary + Docs |
| Marketplaces | Plugin catalogs, including org-recommended ones | `pluginSuggestionMarketplaces`, `strictPluginOnlyCustomization`; docs `/en/plugins/create-marketplace` | Binary + Docs |
| Mods | Plugins that change the interface itself (panels, status line, hooks as functions) | `cc-plugin-plugin-authoring`; docs `/en/plugins/mods/*`; `dev-mods` transcript entry | Binary + Docs |
| Skills | `/skill-name` prompts with files; synced from claude.ai | `/skills`, `/reload-skills`, `/skill-doctor`; `Skill` tool; `syncClaudeAiSkills`, `disableBundledSkills`, `disableSkillShellExecution`, `skillListingBudgetFraction` | Binary + Docs |
| Hooks | 28 lifecycle events (see the list after this table) | quoted event names in binary; `/hooks`; `disableAllHooks`, `allowManagedHooksOnly`; `--include-hook-events` | Binary + Docs |
| Output styles | Switches how Claude writes | `/output-style`; `outputStyle` | Binary + Docs |
| Custom slash commands | `.claude/commands` and aliases | `/alias` "Create or list command aliases"; `--disable-slash-commands` | Binary + Docs |
| Workflows | Scripted multi-subagent orchestration | `Workflow` tool; `/workflows`; `enableWorkflows`, `disableWorkflows`; docs `/en/workflows` | Binary + Docs |
| Code Mode | Runs tool calls from code | docs `/en/code-mode` | Docs |
| LSP / code intelligence | Language servers through plugins | `LSP` tool; `--bare` skips LSP | Binary + Docs |
| Safe / bare / restricted modes | Turns off customizations for debugging, scripting or locked-down runs | `--safe-mode`, `--bare`, `--restricted` | Binary + Docs |

**Hook events (28):**
- PreToolUse, PostToolUse, PostToolUseFailure
- PermissionRequest, PermissionDenied
- UserPromptSubmit, Notification
- Stop, StopFailure
- SubagentStart, SubagentStop
- SessionStart, SessionEnd, Setup
- PreCompact, PostCompact
- TaskCreated, TaskCompleted, TeammateIdle
- Elicitation, ElicitationResult
- ConfigChange, InstructionsLoaded, CwdChanged, FileChanged
- WorktreeCreate, WorktreeRemove

**Built-in slash commands (about 120):** the full list is in `cmds1.txt` and `cmds2.txt`. Notable ones: `/status`, `/doctor` (alias checkup), `/context`, `/usage` (aliases cost, stats), `/release-notes`, `/powerup` (interactive lessons), `/feedback`, `/bug`, `/heapdump`.

## 6. Agent sessions (deeper)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Subagents | Custom agents in `.claude/agents/` or `--agents` JSON; foreground or background; can run in a worktree | `Agent` tool (`subagent_type`, `run_in_background`); `--agent`, `--agents`; `--forward-subagent-text` | Binary + Docs |
| /subtask | Sends a subagent off with your full context; the result comes back here | `name:"subtask"` | Binary |
| Forked subagent | A background agent that inherits the whole conversation | `name:"fork"` "Spawn a background agent that inherits the full conversation"; `CLAUDE_CODE_FORK_SUBAGENT`; `tengu_fork_subagent_enabled` | Binary, flag-gated |
| **Background sessions** | Run without a terminal; the CLI attaches to them, prints logs, stops, respawns and removes them | `--bg/--background`; `claude attach/logs/stop(kill)/respawn/rm`; `/background` (alias bg); `/stop` | Binary + Docs |
| **Agent view** (FleetView) | One screen for every background session. Groups: Pinned, Ready for review, Needs input, Working, Completed. You can peek, attach, pin, rename (Ctrl+R), find, filter (`a:` `s:` `n:` `o:`, #PR) and dispatch new prompts | `claude agents [--json --all --cwd]`; `tengu_fleetview*`, `tengu_fleet_past_sessions`; `disableAgentView`; `defaultToAgentsView`; docs `/en/agent-view` (research preview) | Binary + Docs |
| Supervisor daemon | Runs background sessions and routines; can be transient or installed | `/daemon` "Manage background services and routines"; `daemonColdStart transient\|ask`; data `~/.claude/jobs/<id>/`, `~/.claude/daemon/roster.json` | Binary + Docs |
| Background tasks panel | Everything running: shells, monitors, agents | `/tasks` (alias bashes); `TaskOutput`, `TaskStop`, `Monitor` tools | Binary + Docs |
| Agent teams | A lead spawns teammates (tmux, iTerm2 or in-process) that share a task list and messages | `TeamCreate`/`TeamDelete`; `teammateMode` "tmux, iterm2, in-process, auto"; `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`; hooks TeammateIdle/TaskCreated/TaskCompleted; docs `/en/agent-teams` | Binary + Docs, flag-gated (experimental) |
| Cross-session messaging | Sessions message each other, even across machines | `SendMessage`; `/list-agents` (alias peers); `crossSessionInbound accept\|hold\|refuse`; `isolatePeerMachines`; docs `/en/cross-session-messaging` | Binary + Docs |
| Worktrees | Gives each session or agent its own git worktree; can open it in tmux | `-w, --worktree [name]`, `--tmux`; `EnterWorktree`/`ExitWorktree`; `worktree-state` entry; `tengu_worktree_*`; `worktree.bgIsolation` | Binary + Docs |
| Cloud sessions | Runs on Anthropic cloud or a self-hosted environment | `--cloud [desc\|id\|url]`, `--environment ccpool_…`; `/remote-env`, `/web-setup`, `/cloud-plugins`; `/session` (alias remote) QR | Binary + Docs |
| Teleport | Sends a local session to the cloud or pulls one down | `--teleport`, `/teleport`; `tengu_teleport_resume_*` | Binary + Docs |
| Ultraplan | A cloud session drafts a plan you edit and approve | `/ultraplan`; `tengu_ultraplan_*` | Binary + Docs |
| Headless / SDK | `-p` with text, JSON or stream-JSON; JSON Schema output; budget cap; streaming input | `-p`, `--output-format`, `--input-format stream-json`, `--json-schema`, `--max-budget-usd`, `--no-session-persistence`, `--permission-prompts host\|none`, `--replay-user-messages` | Binary + Docs |
| Scheduled tasks (session) | Cron-style prompts inside a session | `CronCreate/CronDelete/CronList`; `scheduled_tasks.json`; `tengu_scheduled_task_fire/missed` | Binary + Docs |
| Routines (cloud) | Scheduled remote agents with run logs | `/schedule` (alias routines); `RemoteTrigger` tool "Manage scheduled remote Claude Code agents (routines)…"; docs `/en/routines` | Binary + Docs |
| /loop | Repeats a prompt on an interval or at the model's own pace; `loop.md` holds defaults | `/loops` "List, create, and delete loops"; `ScheduleWakeup` tool; `<<autonomous-loop>>`, `loop.md`; `tengu_kairos_loop_*` | Binary + Docs |
| Quota auto-resume | Picks up again when a usage limit resets | `autoContinueAtUsageLimit`; `tengu_quota_auto_resume_*` | Binary |
| Done means merged | Claude keeps going until the PR is mergeable or a resume trigger is set | `doneMeansMerged` (@internal) | Binary, flag-gated |
| Brief mode | Claude talks to you only through a SendUserMessage tool | `--brief`, `/brief`; `SendUserMessage`, `SendUserFile` | Binary + Docs |

### Session continuity: how sessions are stored, named, listed, resumed and summarized

1. **Storage**
   - Each session is an append-only JSONL file at `~/.claude/projects/<cwd-with-non-alnum→->/<session-id>.jsonl`. Long names are truncated to 200 characters plus a hash. `CLAUDE_CONFIG_DIR` and `CLAUDE_CODE_PROJECT_DIR_NAME` can move or name it (docs `/en/sessions`).
   - Retention is 30 days by default (`cleanupPeriodDays`).
   - Each line has a `type`. The binary's merge table names these types:
     - Transcript: `user`, `assistant`, `system`, `attachment`
     - Cleared at compaction: `progress`, `file-history-snapshot/delta`, `last-prompt`, `continued-in`, `api-request*`
     - Accumulated: `content-replacement`, `fork-context-ref`, `frame-link`, `memory-mode`
     - Last-wins: `summary`, `custom-title`, `ai-title`, `tag`, `ended-by-model`, `relocated`, `agent-name`, `agent-color`, `agent-setting`, `pr-link`, `bridge-session`, `mode`, `permission-mode`, `worktree-state`, `cost-state`, `tools-used`, `queue-operation`
   - Compaction writes a `system/compact_boundary` entry. Resume loads from the last boundary.
   - A conversation tree is tracked with `leafUuid` and `isSidechain` (subagents).
   - Metadata is re-appended at the end of the file, so titles and tags are found quickly ("last-wins").
2. **Naming**
   - There are three labels.
   - (a) The user name, `custom-title`, set by `-n`, `/rename`, picker Ctrl+R, Remote Control, or plan accept.
   - (b) The AI title, `ai-title`, written by a small model from the first prompt. `-p` runs don't get one.
   - (c) A default display name, `<dir>-<2 chars>`, used only in running-session lists. It can't be used to resume.
   - The picker row shows the first that exists: name, AI title, summary, prompt.
   - `terminalTitleFromRename` syncs the terminal tab title.
3. **Listing**
   - The `/resume` picker defaults to the current worktree.
   - Ctrl+W widens to all worktrees, Ctrl+A to all projects, and Ctrl+B filters to the current branch.
   - Type to search; pasting a PR URL finds the session that made it. Space previews.
   - Background sessions are tagged `bg`.
   - `-p`, SDK and `/loop` sessions are hidden.
   - Agent view (`claude agents`) is the live, state-grouped list across all projects.
4. **Resuming**
   - You can resume by ID, name, `.jsonl` path or PR.
   - Resume restores history, model, agent, permission mode (with rules), active goal and session cron tasks.
   - It does not restore MCP, plugin-dir, add-dir, settings or tools flags.
   - Resuming a running background session attaches to it.
   - A "Resume this conversation?" dialog estimates the quota cost of re-reading a long cached conversation (`tengu_cold_resume_quota_*`).
5. **Summarizing**
   - The pieces are `/compact` summaries, the `/recap` one-liner, and the away-summary on return (`awaySummaryEnabled`, internal).
   - Project-thread recaps carry a `headline` and map states to `blocked/completed/review_ready`.
   - Agent view rows show current activity or the pending question.
   - `/insights` reports across sessions.
6. **Gap vs Sean's pain**
   - Locally there is still no "project" object that groups sessions. You get a folder, names and agent view.
   - The cloud **Projects** beta is Anthropic's answer: one coordinator conversation, threads, an Overview, project memory and instructions. It is claude.ai-only and on a gradual rollout.

## 7. Artifacts / file outputs

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Artifacts | Publishes HTML pages to claude.ai (private by default), with comments and a database | `Artifact`, `ArtifactComments`, `ArtifactData`, `ArtifactCheck` tools; `/artifacts`; `enableArtifact`/`disableArtifact`; docs `/en/artifacts` | Binary + Docs |
| Send files to user | Claude hands files back to you | `SendUserFile` "Send one or more files to the user" | Binary |
| Startup file download | Fetches API Files at launch | `--file file_id:path` | Binary + Docs |
| Plans directory | Plans are saved as files | `plansDirectory` (default `~/.claude/plans/`) | Binary + Docs |
| Export | Writes the transcript to a file | `/export` | Binary + Docs |
| Notebook edit | Edits Jupyter notebook cells | `NotebookEdit` | Binary + Docs |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Images | Paste or drag images in; shown as chips | `[Image #`; `CLAUDE_CODE_FORCE_TERMINAL_IMAGES` | Binary + Docs |
| Pasted text chips | Big pastes collapse into a chip | `Pasted text` (19) | Binary |
| @-mentions | Points at files, agents or repos | docs `/en/interactive-mode`; agent view `@agent`, `@<repo>` | Docs |
| `!` shell | Runs a shell command from the prompt | agent view `! <command>`; `respondToBashCommands` | Binary + Docs |
| Vim mode | Vim-style editing in the prompt | `editorMode`; `vimInsertModeRemaps` | Binary + Docs |
| Keybindings | Your own shortcuts file | `/keybindings`; `keybindings.json`; `keybindingFlavor` | Binary + Docs |
| Voice dictation | Speaks prompts | `/voice`; `tengu_voice_*`; `language` | Binary + Docs |
| Prompt suggestions | Predicts your next prompt | `--prompt-suggestions`; `promptSuggestionEnabled` | Binary + Docs |
| Emoji completion, spellcheck | Small typing helpers | `emojiCompletionEnabled`, `spellcheck` | Binary |
| Screen reader mode | Flat output for screen readers | `--ax-screen-reader`; docs `/en/accessibility` | Binary + Docs |
| Deep links | Launches sessions from links | docs `/en/deep-links` | Docs |
| AskUserQuestion | Claude asks multiple-choice questions | `AskUserQuestion`; `askUserQuestionTimeout` | Binary + Docs |

## 9. Permissions, sandbox, auto mode

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Permission modes | acceptEdits, auto, bypassPermissions, manual, dontAsk, plan | `--permission-mode` choices | Binary + Docs |
| Allow/deny rules | Per-tool patterns such as `Bash(git *)` | `--allowedTools/--disallowedTools`; `/permissions` (alias allowed-tools); `allowManagedPermissionRulesOnly` | Binary + Docs |
| Auto mode | A classifier approves safe actions on its own | `claude auto-mode config/critique/defaults/reset`; `/auto-mode-setup`; `autoMode`, `disableAutoMode`; docs `/en/auto-mode-config` | Binary + Docs |
| Sandbox | OS-level sandbox for Bash (filesystem and network) | `/sandbox`; `sandbox.enabled`, `sandbox.network.allowManagedDomainsOnly`, `sandbox.filesystem.*`; docs `/en/sandboxing` | Binary + Docs |
| Bypass | Skips all checks (meant for isolated boxes) | `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions` | Binary + Docs |
| Restricted mode | Removes code-running tools and confines file tools | `--restricted` | Binary |
| Remote approval gate | Cloud sessions in auto mode can't run local commands without approval | `remoteTools` (@internal) | Binary, flag-gated |
| Managed policy | Settings pushed by an admin or server | managed settings, `forceRemoteSettingsRefresh`, `policyHelper` | Binary + Docs |

## 10. Git / diff / PR / code review

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| /diff | Shows uncommitted changes and per-turn diffs (a panel in fullscreen) | `name:"diff"` | Binary + Docs |
| /code-review | Local review at an effort level; can post comments or apply fixes | bundled skill `code-review`; docs `/en/code-review-local` | Binary + Docs |
| Ultrareview | Multi-agent bug hunt in the cloud | `claude ultrareview [--post --json]`; `/ultrareview` | Binary + Docs |
| /security-review | Security review of branch changes | `name:"security-review"` | Binary + Docs |
| Autofix PR | Watches a PR and fixes CI failures and review comments | `/autofix-pr`; `AutofixPr`, `SuggestBackgroundPR` | Binary + Docs |
| PR linking | A session remembers its PR; resume by PR; PR badges in agent view | `pr-link`; `--from-pr`; `prUrlTemplate` | Binary + Docs |
| GitHub Actions / app | CI integration | `/install-github-app`; docs `/en/github-actions`, GitLab CI | Binary + Docs |
| Attribution | Adds Co-Authored-By and project attribution | `includeCoAuthoredBy`, `attributionProject`, `includeGitInstructions` | Binary + Docs |

## 11. Project management / task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Task list | Claude keeps a todo or task list, shown in a panel | `TaskCreate/TaskGet/TaskList/TaskUpdate` (newer), `TodoWrite` (older); `todoFeatureEnabled`; `/todos` clear | Binary + Docs |
| Plan mode | Reads and plans without editing, then you approve | `/plan`; `EnterPlanMode/ExitPlanMode`; `showClearContextOnPlanAccept` | Binary + Docs |
| Goals | Keeps a done-condition with a checker | `/goal`, `ProposeGoal` | Binary + Docs |
| Projects Overview (cloud) | Thread board by state | docs `/en/claude-projects` | Docs, flag-gated |
| GitHub / Linear / Jira | Only through MCP connectors or plugins; nothing native beyond GitHub | GitHub app and PR features only; "linear" hits are mostly CSS and text | Docs (via MCP) |
| Slack | Claude in Slack / Claude Tag | `/install-slack-app`; docs `/en/slack`, `/en/claude-tag` | Binary + Docs |

## 12. Notifications, IDE, remote control, mobile, multi-device

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Remote Control | Drives a local session from phone or claude.ai/code | `--remote-control [name]`, `/remote-control` (alias rc), `remoteControlAtStartup`, `disableRemoteControl`, `--remote-control-session-name-prefix` | Binary + Docs |
| Session mirroring | Shows local sessions view-only on claude.ai | `autoUploadSessions` | Binary |
| Push notifications | Sends phone pushes for prompts and questions, or proactive updates | `PushNotification` tool; `inputNeededNotifEnabled`, `agentPushNotifEnabled`, `preferredNotifChannel` | Binary + Docs |
| Mobile | QR code to get the app | `/mobile` (aliases ios, android) | Binary + Docs |
| IDE | VS Code and JetBrains connection | `--ide`, `/ide` | Binary + Docs |
| Desktop app hand-off | Continues the session in Claude Desktop | `--desktop`, `/desktop` | Binary + Docs |
| Chrome / computer use | Drives a browser or the desktop | `--chrome`, `/chrome`; docs `/en/computer-use` | Binary + Docs |
| Terminal progress / bell | Shows a progress bar in the terminal tab | `terminalProgressBarEnabled`; `/terminal-setup` | Binary + Docs |
| Wellbeing | Break reminders and quiet hours | `/wellbeing` (aliases breaks, downtime); `breakReminder`, `quietHours` | Binary |

## 13. Settings & customization

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| /config | Settings screen | `name:"config"` | Binary + Docs |
| Status line | Your own script draws a status bar | `/statusline` (edits `~/.claude/settings.json`); `statusLine` | Binary + Docs |
| Themes / color | Theme, plus a prompt-bar color for each session | `/theme`, `/color` | Binary + Docs |
| Fullscreen TUI | Flicker-free alt-screen renderer | `/tui`; `tui default\|fullscreen`; `viewMode`; `/focus` | Binary + Docs |
| Display options | Timestamps, turn time, prose width, reduced motion, spinner tips and verbs | `showMessageTimestamps`, `showTurnDuration`, `maxProseWidth`, `prefersReducedMotion`, `spinnerTipsEnabled`, `spinnerVerbs` | Binary + Docs |
| Env vars | 817 `CLAUDE_CODE_*` variables | `env.txt` | Binary (+ docs `/en/env-vars`) |
| Language | Reply and dictation language | `language` | Binary + Docs |
| Updates | Release channel and minimum version | `autoUpdatesChannel`, `minimumVersion`; `claude update`, `claude install` | Binary + Docs |
| Usage | Cost and plan usage, usage credits | `/usage`, `/usage-credits`, `/rate-limit-options` | Binary + Docs |
| Debug | Debug logs by category | `-d/--debug [filter]`, `--debug-file` | Binary + Docs |
