# Perplexity: feature inventory

**Checked:** 2026-11-21.
**Docs version:** the official changelog's newest entry is **11/06/26**, "Teammates, fully local Computer on Mac, and Voice mode" (https://www.perplexity.ai/changelog). The Projects help page is current as of the August 2026 limits (https://www.perplexity.ai/help-center/en/articles/10352961-what-are-projects).
**Binary version:** Perplexity for Mac **26.46.0 (build 169)** (`ai.perplexity.macv3`, macOS 15+). It came from the official download API, `perplexity.ai/rest/product-access/download?product=personal-computer`, which returns https://macos-download.perplexity.ai/Perplexity.dmg (267,661,025 bytes, last modified 2026-11-20). MD5 `bae7bcf2…076f` matches the server's ETag. SHA-256 is `b79519bc…bdd756`. No official checksum is published.
**Method:** I unpacked the DMG with `7zz`; nothing was installed or run. REA `inspect-artifact` ran fine (9,032 nodes; output in `rea/perplexity/inspect.txt`). The app is native Swift: 130+ feature frameworks plus a `perplexityd` LaunchAgent helper. There is no Electron or JS bundle, so I skipped the JS analyzer. I dumped 4,745 English UI strings to `rea/perplexity/en_strings.tsv`. The framework names alone map the features (`ProjectsCore`, `MemoryCore`, `TeammateCore`, `AutomationsCore`, `LocalComputerCore`, `MCPCore`, `SkillsCore`, `WorkflowCore`, `DevicePairingCore` …).
**Comet:** I did not download it. The download API accepts only `personal-computer`, `computer-in-excel` and `computer-for-windows`, and I found no official direct DMG link for Comet. The Comet rows below come from docs and press only.

**Confidence labels:** *docs* = official Perplexity page or changelog. *binary* = a string or framework inside the Mac app. *announced* = press or third-party only.

**Big picture:** By late 2026 Perplexity is built around **Computer**, an agent that runs in the cloud, on your Mac, or in a hybrid of the two. **Spaces became Projects**: persistent workspaces with sessions, files, instructions, skills, connectors and a project memory called **Brain**. Ordinary search threads still use personal **Memory**. **Teammates** are persistent agents that each own a job, with one standing thread per teammate. **Automations** handle scheduled and triggered work.

---

## 1. Conversations

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Search threads | A quick answer with sources. You can turn a thread into a Computer session. | binary `ThreadUI`: "Continue as a Computer session for richer results" | binary |
| Fork | Branch a session: your next message starts a new session that picks up from that point, and the original stays as it was. | changelog June 2026 (releasebot) ; binary `ThreadUI`: "Your next message starts a new Computer session that picks up from here. This session stays as it is." | docs + binary |
| Side chat | Ask a side question without derailing the main session. Side chats can be named. | changelog 09/21/26 ; binary "Side chat name", "Side chats" | docs + binary |
| History search (Cmd+K) | Search all past sessions. | releasebot Sep 21, 2026 ; binary `StatusBarComponents`: "Searching sessions" | announced + binary |
| Library | The classic thread history. In the Mac app it is reorganized around sessions and Projects; I found no "Library" label. | binary (absence); `LibraryCore` framework exists | binary |
| Voice mode | Hands-free voice. Teammates can also be "called" by voice. | changelog 11/06/26 ; binary `TeammateComponents`: "Calling…", "End call" | docs + binary |

## 2. Projects and Spaces (deep)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| **Projects** (replaced Spaces, mid-2026) | A persistent, shareable workspace. It holds searches and Computer sessions, files and folders (10,000 files, 5 GB, 100 MB each), instructions up to 8,000 characters, project skills, connectors (including Slack or Teams channels) and priority websites. You can create any number of them. | help 10352961 ; changelog 08/04/26 ; binary `ProjectsComponents`: "Create a Project to organize sessions around a project, topic, or workflow." | docs + binary |
| Project sessions list | Sessions grouped inside the project, with search, archive and private sessions. | binary: "Search sessions", "No archived sessions in this project yet", "Create a private session" | binary |
| Context panel | "Connect files, links, instructions, and capabilities so sessions start informed." | binary `ProjectsComponents` | binary |
| Project file system | A shared folder that agents read and write. Connector files are one-time copies. | help 10352961 | docs |
| Sharing and roles | Owner, Can edit and Can view. Private by default, 5 contributors on personal plans, org-wide sharing on Enterprise. | help 10352961 ; binary "Anyone in my org with the link" | docs + binary |
| Project skills | Skills attached to one project. You can upload them as .md or .zip, and there is a Skills Marketplace. | changelog 09/21/26 ; binary "Upload .zip or .md file" | docs + binary |

## 3. Memory (deep)

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Personal **Memory** | Stores preferences and facts, plus past searches. They are used in later answers, and the memories used appear among the sources. You can delete them one at a time or all at once. Incognito turns it off. | https://intercom.help/perplexity-ai/en/articles/10968016-memory ; binary `MemoryWidget`: "See all memories", "Delete this memory" | docs + binary |
| **Brain** (project memory) | A knowledge base per project, built from its sessions, files and, optionally, connected apps. It updates daily or by hand. A "Brain map" shows its Concepts and Entities. It is free on Pro and Max (the in-app text still mentions credits). | help 10352961 ; changelog 07/27/26 and 08/04/26 ; binary: "Brain map", "Concepts", "Entities", "Runs daily and uses credits when the project has new Computer sessions.", "Let Brain use connected apps configured for this project to build a more complete memory." | docs + binary |
| Personal memory inside projects | A per-project switch: "Use session creator's memory". On personal plans it is off once a project has other members. | help 10352961 ; binary "Sessions in this project can use the session creator's personal memory." | docs + binary |
| Context compaction | Long sessions compact earlier history before the next step. | binary: "%1$@ of %2$@ tokens. Earlier history will be compacted before the next step." | binary |

## 4. Models

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Model picker | Modes are Search, Deep research, Computer, Model council, plus image and video models. It lists third-party models: GPT-6.x Sol and Astra, Claude Opus 5.5, Gemini, Grok 4.6, Kimi K3. "All models are US hosted." | changelog 10/05/26, 09/21/26 ; binary `AIModelSelectionUI`: "Model council", "Deep research", "All models are US hosted" | docs + binary |
| Model Council | Asks several models and compares their answers. | changelog 08/04/26 | docs |
| Effort mode and Ultrafast | Choose how hard Computer works. | changelog 09/21/26, 10/19/26 | docs |
| Hybrid and local models (Mac) | Download a local model sized to your RAM. Switch between Cloud and Hybrid per task. | changelog 09/21/26 ; binary `HybridAIOnboarding`: "Switch between Cloud and Hybrid from the model selector each time you start a task." | docs + binary |
| Mid-task model switching | Change the model during a running task. | releasebot Jul 13, 2026 | announced |

## 5. Tools, connectors, MCP

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Connectors directory | Browse by Popular or by category. Each tool gets read and write permission toggles. | binary `ConnectorsUI`: "Read permissions", "Write permissions", "Manage permissions" | binary |
| **Custom MCP connector** | Add any MCP server by URL, after accepting a risk warning. | binary: "MCP server URL", "I understand custom connectors can introduce risks." | binary |
| Agent Plugins | Install connectors and skills together as one bundle. | changelog 11/06/26 | docs |
| Connector controls by role | Admins limit which connectors each role can use. | changelog 10/19/26 | docs |
| API credential vault | Store custom API keys for agents to use. | changelog 07/27/26 | docs |

## 6. Agent sessions (deep)

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| **Computer** | Agent sessions that research, build and ship deliverables. A **Run on** picker chooses Cloud, This Mac, or a RemoteBox on your own machine. Sessions can be limited to chosen folders. | binary `ComputerUI`: "Run on", "This Mac", "Set up a RemoteBox on your own machine to run Computer there.", "Folders for this session. Computer can create and edit files only inside them." | docs + binary |
| Fully local Computer (Mac) | Runs entirely on your Mac. Unfinished local runs can't be reopened. | changelog 11/06/26 ; binary `LocalComputerCore` | docs + binary |
| **Teammates** | Persistent agents that each own a job, such as on-call or campaigns. Each has its own computer, browser and cookies, and one standing thread in the sidebar. Teammates can bring in sub-agents. They notify you when a decision is yours, and you can make one "primary". Max only, on web, iOS and Mac. | https://www.perplexity.ai/hub/products/teammates ; binary `TeammateComponents`: "Teammates are persistent agents that work for you", "They have access to your tools, skills, and context, and a computer of their own." | docs + binary |
| **Automations** | Scheduled (hourly to monthly, with end dates) or event-triggered runs, including webhooks with a signing secret and filters. You can create one from a chat, a template or by hand. It runs in its original session and project and keeps a run history. | changelog 10/05/26 ; binary `AutomationsUI`: "Create from chat", "Copy endpoint URL", "Copy signing secret", "This automation runs in its original session." | docs + binary |
| Workflows and scheduled tasks | A list of scheduled tasks with "next run". Statuses include "Awaiting response" and "Asking for clarification". | binary `WorkflowComponents` | binary |
| Desktop control hand-off | Take control from the agent, then hand it back with "Keep agent working". Only one session controls the desktop at a time. | binary `ComputerDesktopUI`: "Take control from the agent?", "Another session still has control of this desktop." | binary |
| Computer in Email, Slack, M365, Excel | Start Computer work from email, Slack or Office. | changelog 08/24/26 ; releasebot May 29 | docs |
| Comet browser agent | An AI browser on Mac, Windows, iOS and Android. Its assistant works across tabs and asks before clicking, filling forms or extracting data. Background Assistant, Computer inside the Comet Assistant (July 2026), and a "Pause Comet Assistant" control. | https://www.perplexity.ai/comet ; https://techcrunch.com/2025/10/02/perplexitys-comet-ai-browser-now-free-max-users-get-new-background-assistant/ ; releasebot Jul 27, 2026 | docs + announced |
| Email Assistant | Email or cc assistant@perplexity.com to draft replies and schedule meetings in Gmail or Outlook. Max only. Now folded into "Computer in Email". | https://www.techradar.com/pro/perplexity-launches-an-ai-assistant-for-your-inbox-but-you-wont-believe-how-much-it-costs ; changelog 08/24/26 | announced + docs |
| Deep Research | A research mode in the picker. Also available inside Computer since June 2026. | binary "Deep research report" ; releasebot Jun 19, 2026 | binary + announced |

## 7. Artifacts, canvas, pages

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Artifacts / Assets panel | Files, documents and pull requests made in a session, with inline editing. | binary `ArtifactsComponents`: "Pull requests opened in this session will show here."; `AssetsUI` "Markdown document" | binary |
| Website publishing | Computer deploys a site to a Perplexity URL. | binary `ComputerUI`: "Computer will deploy your site to a Perplexity URL." | binary |
| Inline visualizations | Charts and 3D visuals in the thread. | changelog 10/05/26 | docs |
| Pages and Labs | Legacy features. The app only shows "Sign in to access Labs"; no Pages UI is visible. | binary `LoginUI` | binary (legacy) |
| Flashcards and quizzes | Study widgets. | binary `FlashcardsComponents`, `MultipleChoiceQuizCardWidget` | binary |

## 8. Input

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| `/` and `@` in prompts | `/` for shortcuts, `@` for projects, people and teammates. | binary `AutomationsUI`: "Type / for shortcuts or @ for projects, people, and more." | binary |
| Files, OCR, clipboard history, voice | Attach files, read text from images, reuse anything you copied. | binary `ImageOCR`; "Clipboard history — Reuse anything you've copied" | binary |
| Command panel | "Type a command…" | binary `ThreadUI` ; releasebot Jun 19 | binary |

## 9. Permissions and approvals

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Allow once / Always allow / Deny | Per-action approval for local actions. Can be changed later under Settings > Local Inference > Permissions. | binary `WorkflowComponents`: "Allow future requests without asking. Change this in Settings > Local Inference > Permissions." | binary |
| Per-tool read and write rights | Each connector tool's reads and writes are toggled separately. | binary `ConnectorsUI` | binary |
| Folder scoping | Computer can create and edit files only inside the folders you attach. | binary `ComputerUI` | binary |
| Teammate sign-off | Asks before increasing spend, before merging a PR, and so on. | Teammates page | docs |
| Two-factor auth relay | The agent asks you for 2FA codes during workflows. | binary `WorkflowComponents`: "2FA requested" | binary |

## 10. Code features

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Code in Computer | Builds apps and sites, opens pull requests (needs GitHub repo access), runs in a cloud sandbox or on your machine. | binary: "Perplexity cloud sandbox", "GitHub repository access is required…" | binary |
| Code highlighting | Prism-based syntax highlighting. | `CodeHighlightingPrism` framework | binary |

## 11. Project management and task tracking

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Teammate thread as status log | You ask a teammate for status. Its thread shows what it is doing and what it finished. | Teammates page | docs |
| Context panel for live task tracking | Live view of a running task's steps. | releasebot May 29, 2026 | announced |
| Automation run history | Lists past runs with Completed, Failed or In progress, and the next run time. | binary `AutomationsUI` | binary |

## 12. Multi-device and notifications

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Platforms | Web, iOS, Android, Mac, Windows (Personal Computer), Comet. | changelog 08/04/26 ; Comet page | docs |
| Device pairing | Pair your phone with the Mac by QR code, then send work to "This Mac" from anywhere. | binary `DevicePairingUI`: "Can't scan the QR code? Enter this key manually:", "All devices" | binary |
| Rich notifications | A notification extension. Automations can notify you. | `PlugIns/PerplexityRichNotification.appex`; binary AutomationsUI "Notifications" | binary |
| Background daemon | `perplexityd` LaunchAgent keeps local work running. | `Contents/Library/LaunchAgents/ai.perplexity.perplexityd.plist` | binary |

## 13. Settings

| Feature | What it does | Evidence | Confidence |
|---|---|---|---|
| Personalization | Memory on or off, plus a manage-memories page. | help 10968016 | docs |
| Credits and usage | Usage history, spending cap, auto-refill. | binary `ComputerUI`: "Credit usage history" | binary |
| Local Inference settings | Downloaded models and permissions. | binary | binary |
| Enterprise | Role-based access, analytics, managed Computer policy. | changelog 07/27/26 ; `ManagedComputerPolicyCore` | docs + binary |

---

## Quick-question vs. project-space handling

- **Quick question with memory:** A plain Search thread uses personal **Memory** and past searches, and shows the memories it used as sources. You don't need a project.
- **Persistent project:** A **Project** holds sessions, files, instructions, skills and connectors. Its **Brain** is a project-only knowledge graph that refreshes daily from the project's sessions. "Use session creator's memory" brings personal memory in.
- **Long-running agent:** A **Teammate** is one persistent agent with one standing thread and its own computer, which avoids a pile of sessions for a single job. An **Automation** is a recurring run tied to one session.
- **Session clutter answer:** Sessions are grouped by Project, with search, archive, fork and side chats. Cmd+K searches everything. Teammates collapse ongoing work into one thread each.
