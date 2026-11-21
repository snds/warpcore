# Google Gemini app: feature inventory

**Checked:** 2026-11-21.
**Docs version:** Gemini release notes through **2026.11.19** (https://gemini.google/release-notes/).
**Binary version:** Gemini for Mac **1.147.5.1526** (`com.google.GeminiMacOS`, macOS 15+). It came from the official installer, https://gemini.google/download/mac/, which redirects to https://dl.google.com/release2/j33ro/release/Gemini.dmg (173,198,204 bytes, SHA-256 `dadfe88b…38fbd7`). Google publishes no checksum, so this hash could not be checked against one.
**Method:** I unpacked the DMG with `7zz` and never installed or ran the app. REA `inspect-artifact` ran fine (1,528 nodes; output in `rea/gemini/inspect.txt`). The app is native Swift, not Electron or JS, so I skipped the JS analyzer. Instead I dumped the English UI strings, 11,592 of them, to `rea/gemini/en_strings.tsv`. I also listed the bundled helpers and the tool-schema JSON files.

**Confidence labels:** *docs* = official Google help or blog page. *binary* = a string or file inside the Mac app. *announced* = blog or press only, rollout unclear.

**Big picture:** In 2026 Gemini is no longer just chat. It has two modes, picked with a **Chat / Task** toggle next to the prompt box. Chat is for quick questions, and they still use **Memory** plus **Personal Intelligence** (Gmail, Photos and more). Task is the background agent; it was called **Spark** in beta and is now called **Tasks**. Long-running work lives in **notebooks**, which the app also labels "projects" and whose internal code name is `Superprojects`. A notebook holds chats, files, instructions and its own notebook memory, and it syncs with NotebookLM. **Skills** replace **Gems**.

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Chat / Task toggle | One prompt box. Chat answers now; Task hands the goal to a background agent. | https://support.google.com/gemini/answer/17094507 ; binary `Components_TaskList`: "Create a task" | docs + binary |
| Recent chats, search, pin, rename | Sidebar list of recent chats, with search, pin and rename. Chats you don't name show as "Untitled chat". | binary: "Search chats", "Rename this chat", "Pin", "Untitled chat", "Recent Chats" | binary |
| Separate task list | Tasks get their own list, with tabs for in progress, needs input, scheduled, recent and completed. | binary `Components_TaskList`: "Tasks that need your input will appear here so you can pin, rename, and continue them later." | binary |
| "Needs attention" shortcut | A macOS Shortcuts / App Intent that lists the conversations waiting on you. | binary file `…AppShortcuts_ConversationsNeedingAttentionIntent.strings`; "Gemini needs your input to continue." | binary |
| Chat import from other AIs | Upload a .zip of chat history (up to 5 GB) exported from another AI app. | https://support.google.com/gemini/answer/16868299 | docs |
| Gemini Live in chat | Switch between voice and typing inside the same chat. | release notes 2026.05.19 | docs |

## 2. Projects, Gems, notebooks (deep)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| **Notebooks** (also labelled "projects") | A persistent workspace. You move chats into it, add files, PDFs and links, and set custom instructions. It also syncs with NotebookLM. Launched April 8, 2026 for paid tiers on the web, with mobile and free users to follow. Not available for Workspace accounts or under-18s. | https://blog.google/innovation-and-ai/products/gemini-app/notebooks-gemini-notebooklm/ ; binary `Superprojects_Views`: "Create a project to organize chats, files, and notes in one workspace." | docs + binary |
| Notebook memory toggle | Per-notebook setting that lets Gemini draw on every chat in that notebook. This is the "one long-running context" mode. | binary `NotebookSettingsView`: "Use notebook memory", "Use project memory"; App: "Consider all chats in this notebook when responding" | binary |
| Notebook sources auto-sync from Drive | Files added from Drive stay in sync with Drive. | binary: "Files added from Google Drive are automatically synchronized." | binary |
| Notebook templates | Starter notebooks such as "Trip to Tokyo", "Kitchen renovation" and "Wedding planning", each with an icon picker. | binary `Superprojects_Models` | binary |
| Interactive cards in a project | Pinned mini-apps or cards inside a notebook. One example is a finance card that connects bank or Google Wallet accounts and lets you recategorize transactions. | binary: "Add interactive card", "Pin to project", "Connect your bank or credit card accounts" | binary (rollout unknown) |
| Study notebooks | Student notebooks for class materials, on mobile and in the Mac app. | release notes 2026.08.19 ; binary: "Create a notebook to organize your class materials and study smarter." | docs + binary |
| **Skills** (replace Gems) | Reusable instructions you run with `/name`. You can build them from a chat or upload one. They can run automatically. Gems become draft skills, and personal-account Gems are removed in Nov–Dec 2026. Skills don't yet work with Canvas, Deep Research, video or music. | https://support.google.com/gemini/answer/18560919 ; https://blog.google/products-and-platforms/products/gemini/automate-tasks-with-skills/ ; binary `Components_Skills_Sheets_UploadSkill` | docs + binary |
| Gems (legacy) | Custom personas with instructions and files. Being retired. | https://gemini.google/us/overview/gems/ | docs |
| NotebookLM notebooks as sources | Use a NotebookLM notebook as context in chat or Deep Research. | https://workspaceupdates.googleblog.com/2026/01/take-notebooks-further-notebooklm-gemini.html ; https://support.google.com/gemini/answer/15719111 | docs |

## 3. Memory (deep)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| **Memory** (formerly "past chats") | Gemini learns from your past chats and uses that in new chats, including quick ones. You can manage and delete it. Renamed in March 2026. | release notes 2026.03.26 ; binary: "Gemini learns from your past chats to understand more about you." | docs + binary |
| Saved instructions | Facts or preferences you tell Gemini to remember across chats, such as "Start responses with a TL;DR". You can add, edit and delete them. | binary `Components_Settings_PersonalIntelligence`: "Enter an instruction you want Gemini to remember across chats" | binary |
| **Personal Intelligence** | Answers can draw on Gmail, Photos, YouTube and Search history. This is how a quick question gets personal context without opening a project. Launched as a US beta in January 2026. | release notes 2026.01.20 | docs |
| Memory import | Gemini gives you a prompt to paste into another AI. You paste its answer back to import what that AI knew about you. Not available in the EEA, UK or Switzerland. | https://support.google.com/gemini/answer/16868299 | docs |
| Notebook-scoped memory | Memory limited to one notebook (see section 2). It sits apart from global memory. | binary "Use notebook memory" | binary |
| Daily Brief | A daily summary built from connected apps plus your chats, with a "Looking ahead" section. It needs Personal Intelligence and Memory turned on. | https://gemini.google/overview/daily-brief ; binary `DailyBrief_Views_Steering` | docs + binary |
| Customize hub | One menu for response style, skills and connectors, rolled out to all tiers in October 2026. | https://workspaceupdates.googleblog.com/2026/10/an-easier-way-to-customize-how-gemini-works-for-you.html | docs |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | A Fast / Pro style picker plus a "Redo with Pro" option. Current models are Gemini 4 Argon (October 2026), 3.6 Flash, 3.1 Pro and Deep Think (Ultra). | release notes 2026.10.13, 07.21, 02.19, 02.12 ; binary: "Choose model", "Redo with Pro", "Introducing Gemini 4 Argon" | docs + binary |
| No third-party models | Google models only. | (absence in docs and binary) | docs |

## 5. Tools, connectors, MCP

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Connected apps | Google Workspace, Photos, YouTube and Maps, plus third parties such as OpenTable, Canva and Instacart. Google cites "40+". | release notes 2026.05.19, 10.13 ; https://support.google.com/gemini/answer/16596215 | docs |
| Custom apps via MCP | Add a remote MCP server by URL with OAuth. Per the docs, this is currently only inside Spark/Tasks. | Customize help page (via search) ; binary: "Connect to a remotely hosted Model Context Protocol server via URL", "Custom Apps for Spark" | docs + binary |
| **Local MCP servers (Mac)** | Run a local server from a command or binary, or import a JSON config. Each server gets its own network-access toggle and log viewer. | binary: "Configure a local server using a direct command or binary path", "Choose an MCP server configuration file (JSON).", "Allow this local MCP server to make outbound network connections", "Close server logs" | binary only |
| Bundled local MCP helpers | The app ships MCP servers for Apple apps, Autodesk Fusion, Blender, Git and Obsidian. | `Contents/Helpers/`: `apple_apps_mcp_server`, `autodesk_mcp_server`, `blender_mcp_server`, `git_mcp_server`, `obsidian_mcp_server`; `Resources/janus_blender_bridge.py` | binary only |
| Device tools for the agent | File read/write/edit, grep, run command, run Python, paste at cursor. | `Resources/FirstPartyToolSchemas.bundle/device_tools_agent.json` (`list_dir`, `write_to_file`, `run_command`, `run_python` …) | binary |

## 6. Agent sessions (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Tasks** (formerly Spark / Gemini Agent) | Background agent for multi-step goals. Each task gets its own thread in the sidebar. You can steer it mid-run without losing progress. A work panel shows the plan, the current step and the files it touched. Up to 15 tasks run at once. Free in 6 countries since 2026.11.17. | https://support.google.com/gemini/answer/17094507 ; https://support.google.com/gemini/answer/16596215 ; binary `Components_Chat_Cowork`: "Steer", "Background tasks", "Progress" | docs + binary |
| Schedules | Tasks can run at a time (once, hourly, daily and so on) or when an event happens. A Scheduled page lets you pause and resume them. Older "Scheduled actions" allowed 10 active. | https://support.google.com/gemini/answer/17094710 ; https://support.google.com/gemini/answer/16316416 ; binary `Remy_AgentSchedules`: "Continuous", "Last check %@" | docs + binary |
| Where tasks run | Your own Chrome (sees sites you're signed into), a cloud browser, or a remote computer for code. On Mac, an app daemon runs local commands. | help 16596215 ; binary Cowork: "Daemon", "Send input to this command…", "Network access" | docs + binary |
| Computer use (Mac) | Gemini clicks and types across desktop apps in a separate virtual display (added 2026.11.19). | release notes 2026.11.19 ; `desktop_computer_use_agent.json` (`click`, `read_screen`, `run_applescript`); binary `DesktopTools_VirtualDisplay` | docs + binary |
| Task hand-off channels | Start or steer a task by text message (Messages or iMessage), by forwarding an email, or with a phone call Gemini places to a US business. | release notes 2026.11.17 | docs |
| Remote control of Mac from another device | Run tasks on your Mac from your phone. | help 17094507 ; binary: "Run tasks remotely from other devices", "Remote access notifications" | docs + binary |
| **Antigravity in the Mac app** | Starts Google's coding agent from chat. It builds and tests in the background and notifies you when ready. Ships the `agy` CLI. Ultra and 18+ only. | release notes 2026.10.13 ; https://support.google.com/gemini/answer/18755601 ; `Contents/Helpers/agy`; binary "Toggle Antigravity", "Code mode notifications" | docs + binary |
| Gemini in Chrome / auto browse | A Chrome side panel plus an agent that does multi-step web chores and pauses before buying or posting. US, Pro and Ultra. | https://blog.google/products-and-platforms/products/chrome/gemini-3-auto-browse/ | docs |
| Multi-session view | No single board for all tasks. You get a sidebar task list with status tabs and a "needs attention" shortcut. | binary `Components_TaskList`, `ActivityCenter` | binary |

## 7. Artifacts, canvas, pages

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Canvas | Side panel for documents and code, with Preview and Edit and "Open in Browser". Tasks open markdown files here. | binary `Components_Chat_Canvas_CanvasPanelView` ; help 17094507 | docs + binary |
| Deep Research | Multi-source report built from Search, Gmail, Drive, uploaded files or NotebookLM notebooks. Opens in Canvas and exports to Docs. Ultra adds charts and simulations. | https://support.google.com/gemini/answer/15719111 | docs |
| Generated files | Tasks output PDF, DOCX, XLSX and PPTX files. | help 17094507 | docs |
| Video and image | Gemini Omni video avatars, image editor, "Nano Banana" image model. | release notes 2026.05.19 ; binary `Features_ImageEditor` | docs |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Option+Space quick window | A floating chat window available from any app. | https://support.google.com/gemini/answer/17011627 | docs |
| Share window | Gemini watches a live window, so you don't need screenshots. | help 17011627 ; binary "Share a window so Gemini can see live updates without screenshots" | docs + binary |
| Speak to Window (fn key) | Dictate at your cursor. Gemini cleans up the speech and can rewrite highlighted text. | help 17011627 ; release notes 2026.07.29 | docs |
| Files, Drive picker, camera, area screenshot, Finder extension | Ways to attach files. A Finder Sync extension sends files to Gemini. | `PlugIns/FinderSyncExtension.appex`; binary `Components_DrivePicker`, `AreaScreenshotService` | binary |
| @-mentions | Mention apps, files and similar items in the prompt. | binary `Features_Mentions_ViewModels` | binary |

## 9. Permissions and approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Inline confirm card | "Allow once" or "Always allow" for each app action. Sensitive actions (send, buy, submit forms, sign-in, delete) always ask, even with Always allow. | help 16596215 ; binary `InlineConfirmationCard` | docs + binary |
| Per-connector policy | Each connector is set to "Always allow" or "Ask every time". | binary `Features_Customize_API_Models`: "Ask every time" | binary |
| App allow and deny lists (Mac) | Apps Gemini is always allowed, or never allowed, to open or use. Sandbox settings: Full Access or a custom sandbox. | binary `Components_Settings_GeneralSettings`: "Gemini is never allowed to open or use these applications", "Customize Sandbox", "Full Disk Access Required" | binary |
| Take over the browser | You can pause the agent and take control. Gemini asks you to type passwords and payment details yourself. | help 16596215 | docs |
| Tasks isolation | Each user's tasks run in their own hardware-isolated VM (press report). | https://digitaltrends.com/cool-tech/google-gemini-tasks-free | announced |

## 10. Code features

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Code blocks, Canvas code preview | Run and preview web code in Canvas. | binary Canvas "Code", "Preview" | binary |
| Antigravity coding agents | See section 6. | — | docs |
| Git MCP and shell tools | Local Git server and command running. | `git_mcp_server`; binary "Execute non-Git shell commands" | binary |

## 11. Project management and task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Task list with statuses | In progress, needs input, scheduled and completed. Each shows a "%d/%d steps" plan. | binary `Components_TaskList` | binary |
| Google Tasks and Keep actions | Creates reminders and to-dos in Google Tasks or Keep. | https://support.google.com/gemini/answer/15230285 | docs |
| No kanban or board | No cross-task board exists. | (absence) | binary |

## 12. Multi-device and notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Platforms | Web, Android, iOS, Mac (April 2026), Windows (September 2026, Alt+Space). | release notes 2026.04.15, 09.10 | docs |
| Notifications | Task, code-mode, push and remote-access notifications. | binary "Task notifications", "Code mode notifications", "Push notifications" | binary |
| Widget | macOS widget extension. | `PlugIns/GeminiWidgetExtension.appex` | binary |
| Account switching | Several Google accounts. | binary `Components_AccountSwitch` | binary |

## 13. Settings

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Personal context | Memory, saved instructions and Personal Intelligence apps. | binary `Components_Settings_PersonalIntelligence` ; help 16868299 | docs + binary |
| Customize | Skills, connectors and response style. | Workspace blog October 2026 | docs |
| Shortcuts | Option+Space and Speak to Window keys can be remapped. | help 17011627 | docs |
| Gemini Apps Activity | History must be on for Tasks to work. | help 16596215 | docs |

---

## Quick-question vs. project-space handling

- **Quick question with memory:** You type into the Chat box, in the quick window or anywhere. Global **Memory** (learned from past chats), **saved instructions** and **Personal Intelligence** (Gmail and the rest) all apply automatically, so you don't have to choose a project.
- **Persistent project:** You use a **notebook** with its files, instructions and chats. The **"Use notebook memory"** setting makes Gemini consider every chat in that notebook. Notebook memory is separate from global memory.
- **Long-running work:** A **Task** runs in its own thread with its own plan and progress panel, and can be steered and scheduled. The binary does not show tasks living inside notebooks, though tasks can take Notebook files as input.
- **Session clutter answer:** Chats and tasks are listed separately. Each list has status tabs plus pin and rename. There's an OS-level "conversations needing attention" intent. Untitled items are labelled "Untitled chat".
