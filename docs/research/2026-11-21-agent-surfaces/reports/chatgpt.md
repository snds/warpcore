# ChatGPT for macOS: chat-side feature inventory (Codex excluded)

**App:** `/Applications/ChatGPT.app`, version **26.1117.41037** (build 29803). Bundle ID is `com.openai.codex`. `package.json` says `openai-codex-electron`, productName "Codex".
**What this app is:** it is the merged "super app". On 2026-07-09 OpenAI turned the Codex desktop app into the new ChatGPT desktop app, with three modes: **Chat**, **Work** (a multi-step agent), and **Codex**. The old desktop app became "ChatGPT Classic" ([help 20001275](https://help.openai.com/en/articles/20001275), [MacRumors](https://www.macrumors.com/2026/07/09/openai-chatgpt-work/)).
**Method:** static analysis only, using REA v6.7.0 `extract-artifact --integrity-policy record-and-continue`. One unpacked native file (the `@worklouder/wl-device-kit` `permissions.node`) failed its integrity check, so REA recorded it as untrusted. I did not launch the app. Extracted to `/tmp/claude-501/rea-extracted-24bd20b8-…`.
**Where the UI lives:** the full chat UI ships **inside** the app, in `webview/assets/async/*.js` (9,599 JS files, 243 MB). It is not just a web wrapper. Most evidence below is react-intl message IDs (59,286 unique id→English pairs). They are dumped to `scratchpad/rea/chatgpt/msgs.tsv`. Routes are in `routes.txt`. Feature gates are hashed numbers (for example `Gate("2608972388")`), so you can't tell a flag's name from the code. "Flag-gated" below means the code shows eligibility or rollout checks.
**Helpers:** `Resources/plugins/openai-bundled/plugins/*` holds 12 bundled plugins, each with `.codex-plugin/plugin.json` and a SKILL.md. `Resources/cua_node` is a Node 24 runtime with Playwright, sharp and Statsig, used for computer and browser use. `Resources/artifact-template-picker/server.mjs` is an MCP server. `Resources/native/*` holds native modules (dictation ducking, AirPods mute, remote control key, PiP).

Confidence key: **code** = string, route or symbol seen in the bundle. **flag** = in code but behind eligibility, plan or rollout checks. **docs** = confirmed only by public docs.

---

## 1. Conversations

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Rename chat | Manual rename dialog ("Keep it short and recognizable") | `chatgptConversations.sidebar.renameDialog.*`, `sidebarElectron.renameThread` | code |
| Agent sets its own title | The model renames the chat with a tool call | `localConversation.codexTool.set_thread_title.state` ("Renaming chat / Renamed chat") | code |
| Pin / archive / delete | Sidebar actions. An `/archive` route lists archived chats | `chatgptConversations.sidebar.pin/archive/delete`, route `/archive` | code |
| Unread state | Chats show as unread. "Mark all read" clears chats and task updates | `sidebar.markUnreadError`, `notifications.clearAllUnreads.description` | code |
| Custom sidebar sections | User-made sections that "group chats and projects however you like". You can archive a whole section | `sidebarElectron.customSections.*` | code |
| Folder grouping | Sidebar can group by folder | `sidebar.folderGrouping.byFolder` | code |
| Branch in new chat | Fork from any message | `chatgptConversations.messageActions.branchInNewChat`, route `/branch/:conversationId/:messageId` | code |
| Regenerate (with options) | Retry a reply, including a "Search the web" variant | `chatgptConversations.regenerate.*` (17 strings), `.regenerate.withSearch` | code |
| Side chat | Ask a throwaway follow-up beside the main chat without interrupting it | `localConversation.sideChat.empty.description` | code |
| Global search | A search modal over chats, with filters and hover previews. A local worker indexes it | `chatgpt.global_search.modal.*`, `.vite/build/chat-search-worker.js` | code |
| Temporary chat | Kept out of history, no memory, not used for training. Can opt into "Personalized" | `chatgptConversations.temporaryChat.*` | code |
| Locked chats | A PIN hides chosen chats from Recents and search. Chats with scheduled tasks can't be locked | `lockedChats.dialog.*` | code (likely flag) |
| Share link | Public link to messages up to that point. Memory sources aren't shared. Social share targets | `chatgptConversations.shareDialog.*` (74 strings) | code |
| Conversation import | Imports chats, including from Claude exports | `conversationImport.claude.*` | code |
| Group chats | Multi-person rooms. Only an action name remains in code. **Retired from 2026-07-09** (no new rooms) | code `share_group_chat` action; [help 12703475](https://help.openai.com/en/articles/12703475-group-chats-in-chatgpt) | docs (retired) |
| Chat→Work / Chat→Codex handoff | Moves a chat into Work or Codex mode, with an undo and an auto-stay countdown | `chatgptConversations.chatToWorkHandoff.*`, `.codexHandoff.*` | code |

## 2. Projects

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Projects | "Keep chats, files, and custom instructions in one place", with a project home and a chat list | `chatgptConversations.sidebar.project.createHelper`, `chatgptProjectHome.*` (190), route `/projects` | code |
| Project instructions | Per-project custom instructions, with a length cap | `chatgptConversations.projectSettings.instructions*` | code |
| Project files / sources | Add files, Library items or Space items as project sources | `sidebar.projectSettings.addFiles/addSource` | code |
| Project memory scope | Pick **Default** (shares memory with outside chats) or **Project-only** (isolated). Can't be changed later. Shared projects are always project-only | `projectSettings.memoryProjectOnly*`, `sidebar.project.createMemoryWarning`; [help 10169521](https://help.openai.com/en/articles/10169521) | code + docs |
| Move chat in/out of project | Not allowed for project-only memory projects | `chatgptProjectHome.chats.projectActions.projectOnly` | code |
| Project picker / slash | Pick a project in the composer, or use `/project` to "Work in a project" | `chatgptConversations.composer.projectSelector.*`, `.projectSlashCommand.*` | code |
| Project sharing | Invite people as Can chat or Can edit, or share by link | `chatgptProjectSharing.*` | code |
| Icon/colour appearance | Per-project icon and colour | `sidebar.projectSettings.changeAppearance` | code |
| Projects shared across Chat and Work | Deleting removes the project "from Chat and Work" | `sidebar.project.delete.dialog.*.crossMode` | code |

## 3. Memory

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Saved memories | Model saves facts. You can view and manage them | `settings.chatGpt.personalization.memory.saved.*` | code |
| Reference chat history | Use all past chats, or only recent ones, when answering | `...memory.history.enabled.all/recent.description` | code |
| Memory summary ("About You") | A generated overview of what ChatGPT knows. You can correct it by section and refresh it | `...memory.summary.*`, `composer.memoryCorrection.placeholder` | code |
| Reference record history | Use past recording transcripts and notes | `settings.chatGpt.personalization.recordMode.reference` | code |
| Per-chat memory switches | Choose whether this chat can be used to make memories later | `composer.memoriesSlashCommand.generateMemoriesLabel` | code |
| Memory in search | Memory may personalize queries sent to search providers | `...memory.search.explanation` | code |
| Computer History ("Chronicle") | Captures and summarizes your activity across apps and sites so you can ask "what was I doing". Has pause, clear and per-app consent | `settings.chronicle.*` (153), plugin `computer-history` ("Ask ChatGPT about what you were doing recently") | flag |
| Writing style | Learns your style from chats, Library and connected apps | `writingStyle.*`, `settings...memory` "write in your style" | flag |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Pick a model. Shows limits, reset times and retirement dates. Falls back to "Instant" | `chatgptConversations.modelPicker.*` | code |
| Thinking effort | Effort levels Light, High, Max, plus an "Ultra" tier | `modelPicker.thinkingEffortTooltip`, `composer.mode.local.reasoning.*`, `ultraFullAccessConfirm` | code |
| Auto routing | "Auto" model. A manual turn means you need a new chat to go back to Auto | `composer.modelPicker.auto.manualTurn` | code |
| `/model` slash | Change model and effort inline | `composer.modelSlashCommand.*` | code |
| Daybreak | More permissive cyber-capable models. Needs a hardware security key | `composer.modelPicker.daybreak.*` | flag |
| Credits / usage | Buy credits or request usage when out of limits | `modelPicker.addCredits/requestUsage`, `settings.usage` (473) | code |

## 5. Tools: connectors, MCP, GPTs, search, research, plugins

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Web search | Toggle in composer. Also a source type | `chatgptConversations.composer.webSearch`, system_hint `"search"` | code |
| Deep research | Multi-pass cited research. Bundled plugin outputs a "visually verified DOCX report" | plugin `deep-research/plugin.json`, system_hint `"research"`, pricing strings | code |
| Plugins (new name for connectors/apps) | Connect apps, @-mention them in the composer, browse a plugin directory | `plugins.*` (686), `composer.contextMenu.searchPlugins`, routes `/plugins`, `/plugins/:pluginId/app/:toolName` | code |
| Connectors (OAuth) | Google bundle, network-policy blocks, onboarding "Connect your work" | `chatgpt.connectors.*`, route `/connector/oauth_callback` | code |
| MCP | MCP settings, custom connectors, tool-call activity, approvals and form elicitation | `settings.mcp.*`, `createCustomConnectorModal.*`, `localConversation.mcpToolActivity` (722), route `/settings/mcp-settings` | code |
| Custom GPTs | Explore, about page, builder/editor, `/gpt` slash, @-mention | `chatgptConversations.gpts.*` (260), `gptBuilder.*`, routes `/gpts`, `/gpts/editor/:gizmoId?` | code |
| Workspace agents (GPT Studio "Hermes") | Team-published agents with shared accounts and run analytics | `workspaceAgents.*` (981), `Hermes.GptStudio.*` | flag (business) |
| Skills | Reusable skills, with a browse page | `skills.*`, route `/skills`, `Resources/skills` | code |
| Bundled plugins | browser, chrome, computer-use, unified-computer-use, computer-history, deep-research, latex, messages (macOS Messages), plan (@Plan), record-and-replay, visualize | `Resources/plugins/openai-bundled/plugins/*/.codex-plugin/plugin.json` | code |
| Image generation | Create and edit images, reference images, a GIF editor | `chatgptConversations.imageGeneration`, `.referenceImages` (84), `imageTextEditing`, `gifEditor` | code |
| Vertical tools | Shopping, flights, maps, health, personal finance (Plaid "ledger"), learning blocks, College Plan, Rosalind (life-science lab) | namespaces `shopping`, `flightSearch`, `maps`, `health`, `personalFinance` + `/backend-api/aip/ledger/*`, `learningBlock` (18,711), `rosalind` | code / flag |

## 6. Agent sessions

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Work mode | A multi-step agent for chats: documents, apps, finished outputs. Runs locally or in the cloud | `composer.workMode.*`, `codexHandoff.workDescription`, route `/work`; [help 20001275](https://help.openai.com/en/articles/20001275) | code + docs |
| Agent mode (classic) | Agent in a cloud browser, with a sign-in takeover | system_hint `"agent"`, `chatgptConversations.cloudBrowser.*` | code |
| Computer use (Mac apps) | Controls macOS apps. Per-app allowlist ("can use this app without asking") | plugin `computer-use`, `settings.computerUse.allowedApps.*`, route `/settings/computer-use`, `cua_node` | code |
| Browser use | In-app browser plus Chrome control using your logged-in state. Approval setting Always ask / Always allow | plugins `browser`, `chrome`; `settings.browserUse.*` (326) | code |
| Scheduled tasks | Run once, on a schedule, or on an **event trigger** (Gmail, Slack, GitHub). "Run now", auto-archive successful runs. Tasks can be shared | `scheduled.*`, `automations.*` (332), `inbox.automations.cloud.*`, route `/scheduled` | code + docs |
| Thread goal | Attach a persistent **goal** to a chat. ChatGPT "will keep working toward this goal when the chat is idle". Pause, resume and edit it | `composer.threadGoal.*` (36) | code |
| Summary panel | Right panel showing Goal, Plan, Progress (pending, in progress, done), Sources and Outputs/files for a chat | `chatgptConversations.summaryPanel.*` (71) | code |
| Subagents / background work | Background subagents and a multi-agent activity panel | `chatgptConversations.subagents.*`, `composer.backgroundSubagents`, `localConversation.subagentsPanel` | code |
| Dots (Orbit) | An **always-on personal agent with its own cloud computer**. Has Topics (Tracking / Inactive / Needs input), an Activity list of delegated tasks with progress, schedules, and custom rules ("ask before sending emails"). Reaches you in ChatGPT or Slack and joins meetings | `orbit.*` (453), `dot.*`, `sharedDot.*`, route `/dots`; [learn.chatgpt.com/docs/dots](https://learn.chatgpt.com/docs/dots) | flag + docs |
| Presence workstreams | Named "workstreams" you can sync and close | `presence.*` (143) | flag |
| Inbox / Mission control | One inbox for task updates. A "mission control" route | `inbox.*` (216), route `/mission-control`, `/inbox` | code |
| Pulse | Proactive daily cards. **Being retired**, with scheduled tasks as the replacement. No local code | [help 12293630](https://help.openai.com/articles/12293630-chatgpt-pulse) | docs (retiring) |

## 7. Artifacts, canvas, templates, file outputs

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Canvas | Side-by-side editable doc or code (`canmore` tool namespace). New canvas board has shapes and sticky notes | code `namespace==="canmore"`, system_hint `"canvas"`, `codex.commandDescription.artifacts.noteTool` | code |
| Space | A home for creations: pages, slides, sheets, sites, images, files and folders | `space.*` (376), routes `/space/*`, `/spaces/:spaceId` | code |
| Pages | Rich documents. Being moved out of Projects into Spaces | `pages.creation.projectDisabled` | code |
| Slides / Sheets / Docs editors | Built-in presentation and spreadsheet editors. Exports PPTX, XLSX and DOCX. Present fullscreen | `presentationEditor.*`, `spreadsheetEditor.*`, `artifactViewer.download.*`; OpenXml WASM in assets | code |
| Sites | Generate and preview websites, with annotations | `sites.*`, routes `/sites/:projectId` | code |
| Artifact templates | Choose or save a template (docx, pptx, xlsx, Google Docs/Slides/Sheets) via a local MCP server | `artifact-template-picker/server.mjs` tools `list_artifact_templates`, `choose_artifact_template`; `artifactTemplate.*` | code |
| Artifact comments | Threaded comments, resolved and open, on artifacts | `artifactComments.*` | code |
| Library | All your files, with favourites, folders and sharing | `libraryNext.*`, `librarySharing.*`, route `/library/*` | code |
| Visualize | Interactive charts, maps, diagrams, 3D | plugin `visualize`, `.vite/build/visualize-cache-worker.js` | code |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Attachments | Files, photos, camera, Library or Space files, browser tabs | `chatgptConversations.composer.add*` | code |
| Browser tabs as context | Use open tabs through the browser extension | `composer.addBrowserTabs.useOpenTabs` | code |
| Dictation (in-app + global) | Hold or double-tap a hotkey to dictate into any app, with live transcription | `globalDictation.*`, `settings.voice.*`, main-process IPC `global-dictation-*` | code |
| Voice chat | Realtime voice with access to files and connected tools | `realtimeVoice.*`, route `/voice` | code |
| Read aloud | Speaks the last response | `composer.readAloud` | code |
| Record mode / meetings | Records a meeting (mic plus system audio) into notes. Dot can join calendar meetings and take notes | `meetings.*`, `dot.meetings.reminder.*`, `recordMode.reference`; [MacRumors](https://www.macrumors.com/2025/07/17/chatgpt-plus-gets-record-mode-macos/) | code + docs |
| Record and replay | Records what you do on the Mac and turns it into a Skill | plugin `record-and-replay` | code |
| Appshots | A hotkey captures the front app and sends it to the current or a new chat | `settings.appshots.*` | code |
| Quick chat / "Mini" companion | A floating, minimizable chat dock that opens in full view or the right panel | `quickChat.*`, `webview/detached-window.html` | code |
| Avatar overlay / pet | A floating mascot that stacks notifications and lets you approve actions | `avatarOverlay.*`, IPC `avatar-overlay-*` | code |
| Keyboard shortcuts | Fully rebindable | `settings.keyboardShortcuts.*` | code |

## 9. Permissions, safety, approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Tool approval card | Shows the request, the data being shared, and a "suspicious content/instruction" warning | `chatgptConversations.toolApproval.*` | code |
| Full Access confirm | Lists exactly what the agent gets: files, terminal, internet. Extra warning for cyber models and Ultra | `composer.mode.agentMode.fullAccessConfirm.*` | code |
| Approval policy | Ask before commands unless a rule allows. Automatic approval review | `workPreferences.approval.*`, `localConversation.automaticApprovalReview` | code |
| Per-app / browser allowlists | Computer-use allowed apps. Browser Always ask / Always allow | `settings.computerUse.allowedApps`, `settings.browserUse.approval` | code |
| Lockdown mode | Turns off connectors, agent mode, deep research and shopping research, and blocks downloads | `settingsModal.lockdownModeEnableModalDisabledCapabilities` | code |
| Safety buffering, misalignment policy | Holds back streamed output. Flags policy violations | `safetyBuffering.*`, `localConversation.misalignmentPolicyViolation` | code |
| Parental controls, trusted contact | Teen controls, guardian verification, trusted contact | `chatgpt.parental_controls`, routes `/verify_guardian`, `/trusted-contact/*` | code |

## 10. Code outside Codex

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Code blocks | Editable code blocks that autosave. Copy and download | `chatgpt.codeBlocks.*` | code |
| Code execution | Runs code in chat (Python tool) | `chatgpt.codeExecution.*` | code |
| Canvas code | Canvas for code (`canmore`) | as §7 | code |
| Open in IDE / editors | Icons for VS Code, Cursor, Xcode, JetBrains and terminals | `webview/apps/*.png` | code (shared with Codex) |
| LaTeX | Compile with bundled Tectonic | plugin `latex`, `Resources/tectonic` | code |

## 11. Project management / task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Goal + Plan + Progress per chat | A goal, a step plan and progress statuses live in the summary panel | §6 `threadGoal`, `summaryPanel.progress.status.*` | code |
| Plan | `@Plan` plugin and a plan-summary view | plugin `plan`, route `/plan-summary`, `localConversation.planSummary` | code |
| Dot Topics + Activity | Tracks ongoing topics by status, with tasks and "Show earlier updates" | `orbit.activity.topics.displayStatus`, `orbit.activity.tasks.*` | flag |
| Scheduled / ongoing goals | "Ongoing goal" tasks with plans | `scheduled.goal.viewPlan` | code |
| Onboarding checklist | Sidebar checklist | `sidebarOnboardingChecklist.*` | code |

## 12. Notifications, multi-device, sync

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Desktop notifications | Alerts when a thread needs approval or a Dot messages you | `notifications.permissions.threadDescription`, `notifications.dot.*` | code |
| Remote control from phone | Lets your phone control this computer and work from mobile | `codexMobile.setupDialog.allowHost.*`, `settings.remoteConnections.*`, route `/remote/:taskId` | code |
| Cloud sync of chats | Chats, projects and tasks are server-side and sync across devices | `localConversation.syncSetup`, `workspace` routes; help 20001275 | code + docs |
| Slack / Messages channels | Dot talks over Slack. Bundled plugin for macOS Messages | `orbit.slack.*`, plugin `messages` | flag |

## 13. Settings and customization

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Custom instructions | Account-wide and per-project instructions | `settings.chatGpt.personalization.*`, `projectSettings.instructions*` | code |
| Base style and tone + traits | Personality preset, plus sliders for warm, enthusiastic, scannable (headings/lists) and emoji | `settings.chatGpt.personalization.baseStyle`, `.traits.*.help` | code |
| About you | Nickname, occupation | `...personalization.nickname/occupation` | code |
| Personality quiz / feedback | Tune personality from a quiz and feedback tags | `chatgptConversations.personalityQuiz`, `chatgpt.feedback.personality*` | flag |
| Data controls, privacy center | Training opt-out, export, privacy FAQ | `settings.dataControls.*`, `chatgpt.privacy_center.*` | code |
| Appearance | Theme, ChatGPT or Codex Dock icon | `settings.appearance`, `settings.general.appearance.dockIcon.*` | code |

---

### Notes for the Warpcore comparison (Sean's pains)
- **Erratic names:** ChatGPT lets the agent rename the chat (`set_thread_title`) and also allows manual rename. Pinned chats, custom sections and unread markers fight the sprawl.
- **Not knowing where you left off:** the **Thread goal + Summary panel (Goal / Plan / Progress / Sources / Outputs)** answers this directly. Dots add **Topics with status** (Tracking / Needs input) and an **Activity** feed.
- **One long-running context:** Projects with **project-only memory** give one isolated context. Dots give one always-on agent with memory across channels. Both are the closest match to "projects with one long context".
- **Too many sessions:** side chats (throwaway follow-ups), "Archive all" per section, an inbox for task updates, and locked or temporary chats keep the list small.
