# Claude.ai on web, iOS and Android: feature inventory (delta from Desktop)

Companion to `claude-desktop.md`. This file lists only what differs from the Desktop app. Where web or mobile matches Desktop, the row says **same as Desktop**. Claude Code Projects are covered elsewhere; they appear here only where web or mobile shows them differently.

## Versions and dates checked (2026-11-21)

| Item | Value | Source |
|---|---|---|
| iOS app | "Claude by Anthropic" **1.261116.19**, released 2026-11-18. Needs iOS/iPadOS 18.0+. One universal app for iPhone and iPad. **No Apple Watch or Vision Pro build** in `supportedDevices`. Rating 4.73 (310k ratings). "What's new" says only "Squashed some bugs…" | Public iTunes lookup API, `itunes.apple.com/lookup?id=6473753684` (saved: `claude-web/docs/itunes.json`) |
| iOS, managed | A separate "Claude for Intune" app for Enterprise orgs that use Microsoft Intune | support.claude.com/en/articles/9266462 |
| Android app | `com.anthropic.claude` **1.261119.19**, "Updated on Nov 20, 2026". Needs Android 8.0+. Same generic "What's new" | Play Store page (saved: `claude-web/docs/play.html`) |
| Web | claude.ai. **Not inspected live.** Every logged-out page (`/login`, `/code`, `/mobile`) returns a Cloudflare "Just a moment" bot challenge (HTTP 403), and getting past bot checks is off limits. REA `analyze-web-bundle` needs a CDP browser target, so I skipped it | `claude-web/bundle/*.html` |
| Web UI strings, used instead | The Desktop app's renderer (`ion-dist`) is the claude.ai web client. Its 46,447-string i18n table, already extracted in `claude/strings.txt`, contains web-only and mobile-facing strings (QR codes, phone pushes, "Add to Home Screen"). I cite these as **bundle string**. They show the shared client, not the native mobile binaries | `rea/claude/strings.txt`, e.g. `ion:cec275562-BOrTW6fg.js` for "Code on your phone" |
| Docs | code.claude.com pages `mobile`, `remote-control`, `claude-code-on-the-web`, `web-quickstart`, `desktop` (Dispatch), `claude-projects`, `routines`, `channels`. Plus 22 help-center articles and the release notes (through 2026-11-20) | saved in `claude-web/docs/` |

**Confidence labels:** **doc** means official documentation says so. **string** means the shared web bundle has the UI text. **store** means a store listing. **press** means third-party coverage only. **inferred** means reasoned from absence or indirect evidence. The mobile binaries are encrypted, so every mobile-only claim rests on docs or strings.

### Big context shifts since the Desktop changelog (it stops at 2026-06-04)

- **Chat and Cowork merged ("one Claude"), from 2026-09-16.** One conversation with no mode picker. It is rolling out on Pro, Max and Ultra across web, desktop and mobile, and on Team/Enterprise where "Chat and Cowork unified" is on. The Code tab stays separate. Source: support 16761823; release notes 2026-09-16.
- **Cowork on web and mobile, from 2026-07-07.** On Pro, Max and Ultra, every new Cowork task has run in the cloud since 2026-10-06. Local folders, local MCP, the browser and computer use reach the cloud task through Desktop only while Desktop is open. Source: support 15520349.
- **Memory changed.** On 2026-07-10, categorized entries replaced the nightly summary. On 2026-08-25, editable "Topics" arrived, plus a sensitive-topics switch, and memory began working across chat and cloud Cowork (web and mobile). The Desktop doc's "rebuilt nightly" strings are out of date. Source: release notes.
- **Dispatch is closed to new users.** It is replaced by cloud tasks you check from the phone. Source: support 13947068; code docs `mobile.md`.
- **Claude Duet, a research preview from 2026-10-21.** A separate proactive-agent app for iPhone and Android, also reachable at claude.ai. Source: release notes; press; strings.

---

## 1. Conversations

| Feature | What it does (plain words) | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Edit, retry, rename, delete, share, search, incognito | Same as Desktop | web, iOS, Android | support 10593882, 16762437 (public links), 16762496 (share with people) | doc |
| One conversation list for chats and tasks | Quick questions and long tasks sit together in Recents | web, iOS, Android | support 16761823 "One conversation list" | doc |
| Several tasks at once | You can have several tasks running at once in the merged experience | web, iOS, Android | support 16761823 | doc |
| No branching in the merged experience | You can't branch a conversation from an earlier point. Desktop Code can fork | web, iOS, Android | support 16761823 "Current limitations" | doc |
| Incognito can't make files | Incognito still works, but Claude can't create files or run code in it | all | support 16761823 | doc |
| Custom visuals with click-to-follow-up | Inline HTML charts and diagrams. Clicking inside one sends a follow-up prompt. **Docs say web and desktop only, not mobile** | web (not mobile) | support 13979539 | doc |
| Interactive apps (MCP Apps) on mobile | Connected interactive apps render live charts and diagrams inside the mobile chat | iOS, Android | release notes 2026-03-25 | doc |

## 2. Projects

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Chat projects (instructions + knowledge) | Same as Desktop. Projects work in every conversation | web, iOS, Android | support 16761823, 15520349 table "Projects ✅✅✅" | doc |
| Local-folder projects | Projects tied to a local folder run Cowork sessions **on desktop only** | desktop only | support 15520349 | doc |
| Code Projects | Create and use them at claude.ai/code and in the mobile app, not in the CLI. The browser shows a dot on the **Threads** button. Desktop shows OS notifications instead | web, iOS, Android | code docs `claude-projects.md` lines 70, 189, 450 | doc |
| "Move this project to the cloud" | Moves a Desktop project so it opens on claude.ai and your phone. Folders stay on the computer | desktop → web/mobile | string "Move this project to the cloud to open it on claude.ai and your phone…" | string |

## 3. Memory

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Topics memory | Memory as a list of editable entries in Settings > Memory. Health and beliefs stay out unless you turn on "Include sensitive topics" | web, iOS, Android, desktop | release notes 2026-07-10, 2026-08-25 | doc |
| Memory in cloud tasks | Cloud Cowork tasks use and update memory on web and mobile. Memory from local-only tasks stays with those tasks | web, iOS, Android | support 16761823; string "Memory now works the same way across chat and Cowork in the cloud (web and mobile)…" | doc + string |
| Per-task memory off | Turn off "Memory" in the "+" menu before starting a task | all | support 15520349 | doc |
| Health data kept out of memory | Health data isn't saved to memory by default | iOS, Android | support 11869619 | doc |

## 4. Models

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Model picker | Same as Desktop. Current models: Opus 5.5 (2026-09-22), Sonnet 5.5 (2026-09-28), Haiku 5.5 (2026-10-07), Fable/Mythos 5.1 (2026-09-01) | all | release notes | doc |
| Voice mode model | Voice mode uses the model family you last used and picks its latest generation. Fable isn't available in voice | iOS, Android, web, desktop | support 11101966 | doc |
| Model and effort from a phone (Code) | In Remote Control, the phone's model and effort controls change the session running on your computer. Typed commands take an argument (`/model sonnet`) instead of a picker | iOS, Android, web | code docs `remote-control.md` "What connected devices see" | doc |
| Ask Claude intent model | Siri and Shortcuts use the app's default model | iOS | support 10263469 | doc |

## 5. Tools, connectors, MCP, skills

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Remote connectors, skills, plugins | Same as Desktop. They sync through the account | web, iOS, Android | support 15520349 table | doc |
| Local MCP, desktop extensions | **Desktop only.** Web and mobile reach them only through a Desktop app that is open | desktop | support 15520349 "Local connectors and plugins that include local MCP servers work through the desktop app only" | doc |
| Phone system apps (iOS) | Drafts Messages and Mail, plus WhatsApp, Slack and Signal (you press send). Location and Apple Maps. Reads and creates Calendar events. Reminders (iOS only). Apple Health, read-only (beta, US, paid plans). No access to Contacts. Team/Enterprise members get no location | iOS | support 11869619; release notes 2025-09-03, 2026-01-12 | doc |
| Phone system apps (Android) | The same set, plus alarms and timers through Clock. No reminders. Health via Health Connect needs Android 14+ | Android | support 11869629 | doc |
| Cloud browser | A browser on Anthropic's servers. You can "Take control" (to sign in, say) and "Hand back". Beta on Pro, Max and Ultra | web, desktop, iOS, Android | support 18442783 | doc |
| Built-in browser and computer use from the phone | Works only through Desktop when it is online. Computer use for Team/Enterprise has been in beta since 2026-11-20, where "Computer access" is on | web, mobile via desktop | support 15520349; release notes 2026-11-20 | doc |
| `/mcp` from mobile | Returns a text summary, not a picker. On web it opens the connector directory. You can't authorize a connector from the phone; run `claude mcp login … --no-browser` on the machine instead | iOS, Android, web | code docs `remote-control.md` "Limitations", "Authorize a connector again" | doc |
| Personal Finance | Links bank and card accounts (beta, US, Pro/Max/Ultra) | all (surface list not stated) | release notes 2026-11-05 | doc |

## 6. Agent sessions (deep dive)

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| **Code tab** (cloud sessions) | Pick a GitHub repo and branch, describe the task, submit. It runs on Anthropic VMs (or self-hosted runners) and keeps going after you close the app. Sessions follow you across devices | web (claude.ai/code), iOS, Android | code docs `mobile.md`, `web-quickstart.md` | doc |
| **Remote Control** | Drives a Claude Code session that runs on *your* computer (CLI, Desktop or VS Code) from claude.ai/code or the app. Connect by QR code, by URL, or from the session list (a computer icon with a green dot means online). Background subagents show up, and you can stop them from the phone | web, iOS, Android | code docs `remote-control.md` "Connect from another device" | doc |
| Fork from the browser | Fork a Remote Control session, or fork from an earlier message, while the original keeps running | web (doc names browser) | `remote-control.md` "Fork a session from your browser" | doc |
| Desktop "Computer access" (formerly Remote Control) | The Desktop setting "Use this computer from your phone and claude.ai" lets phone and web tasks use this computer's folders, apps and browser | desktop setting, used from web/mobile | string "Computer access (formerly Remote Control)…"; `claude-projects.md` line 258 | doc + string |
| **Dispatch** | One persistent thread you message from your phone. It routes each task to a Code or Cowork session on your Desktop. Pushes when done or when it needs approval. App approvals expire after 30 minutes. **Closed to new users.** Pro/Max/Ultra only. A single thread: you can't start or manage other threads | iOS, Android + desktop | support 13947068; code docs `desktop.md` "Sessions from Dispatch" | doc |
| Cloud Cowork tasks from the phone | Start, steer and review tasks. Resume a task started elsewhere. Preview files Claude made | web, iOS, Android | support 15520349 table | doc |
| Scheduled tasks (Cowork) | Created and run in the cloud. The Scheduled page lets you pause, resume, delete and run now. Editing the approval mode is web and desktop only | web, iOS, Android (create/run); approval-mode edit web/desktop | support 13854387, 15520349 | doc |
| Routines (Code scheduled tasks) | Create at claude.ai/code/routines, in Desktop or from the CLI. API and GitHub triggers are set up on the web. **The mobile app isn't named** as a place to create them | web, desktop, CLI | code docs `routines.md` | doc (mobile: inferred no) |
| Move to cloud / teleport | Desktop "Move to cloud" makes a session reachable from the phone. `claude --teleport` pulls a cloud session down to the terminal; after that, use `/remote-control` to keep steering from the phone | desktop, CLI → web/mobile | `claude-code-on-the-web.md` | doc |
| Claude Duet | A separate proactive-agent app for iPhone and Android, also at claude.ai. Runs in its own VM with its own browser. Briefs you each morning and pings you when it needs you. Asks before it sends, pays, signs or deletes. In the preview you can't watch it work, take over its browser or pick a model. US only, waitlist, Pro/Max | iOS, Android, web | release notes 2026-10-21; strings "Claude Duet briefs you each morning, drafts next steps, and lets you know when something needs you."; press (9to5mac, androidcentral) | doc + string; details press |
| Channels | Talk to a local CLI session through Telegram, Discord or iMessage on the phone | phone chat apps | code docs `channels.md` | doc |
| Slack | Mention `@Claude` to start a cloud session | Slack (any device) | code docs `platforms.md` | doc |

## 7. Artifacts

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Create, edit, share, templates | Full on web and desktop. **On mobile:** ask for a design, deck or doc, view it in the Artifacts tab, and edit it. **Sharing settings are web/desktop only** | web full; iOS/Android view + edit | support 17153992 "Where you can use artifacts" | doc |
| Connectors and storage in artifacts | Artifacts can read and write connected apps, and keep personal or shared data. Docs say "web and desktop" | web, desktop | support 17153992 | doc (mobile not stated) |
| Artifacts in Cowork | New ones (from 2026-08-19) work on desktop and web. Legacy live artifacts work on desktop only. Neither is listed for mobile | desktop, web | support 15520349 table, 14729249 | doc |
| Artifact as a home-screen app | "Add to Home Screen" / "Add browser shortcut" for an artifact: an installable shortcut that opens like an app | web (mobile browsers, desktop browsers) | strings "Checking whether this browser can add a shortcut for this artifact", "Tap Add to Home Screen…", "Open it from your Home Screen. You may need to sign in again the first time." | string |
| Desktop-width-only cards | Some cards hide on narrow windows ("the card needs a desktop-width window (and not a mobile browser)") | web | string | string |

## 8. Input

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Dictation | Speech to text in the composer. 12 languages (non-English in beta). Audio is deleted after transcription by default | iOS, Android | support 10065434 | doc |
| Voice mode | Spoken two-way chat, hands-free or push-to-talk. Uses connected tools (Gmail, Calendar, Slack). Switch between text and voice mid-chat. "Built to work best from your phone." Also on web and desktop | iOS, Android (best), web, desktop | support 11101966 | doc |
| Camera / photos | Take or attach photos. In Remote Control, photos reach the local session as images and are saved under `~/.claude/uploads/`; other files arrive as `@` references. Remote sessions cap attachments at 50 MB per message | iOS, Android | `mobile.md`; string "Attachments are limited to 50 MB total per message on remote sessions."; string "Mobile camera access" | doc + string |
| Share sheet / "Ask Claude" App Intent | Send selected text to Claude from any app, Spotlight or Siri ("Ask Claude") | iOS 18+ | support 10263469 | doc |
| Shortcuts | "Ask Claude" works as a Shortcuts action you can chain | iOS 18+ | support 10263469 | doc |
| Widgets | Home Screen / Today View widget with new chat, dictation and camera buttons | iOS; Android 8+ (support 10534883) | support 10263469, 10534883 | doc |
| Control Center, Lock Screen, Action button | "Open Claude" and "Analyze Photo with Claude" controls | iOS 18+ | support 10302511, 10263469 | doc |
| Deep links | `claude://code`, `claude://code/{id}`, `claude://code/new?q=&mode=plan|code&repo=&branch=`. Matching universal links at `https://claude.ai/code/…` open the app if it's installed | iOS, Android | support 14898120 | doc |
| Apple Watch, CarPlay, Live Activities, Dynamic Island | **None found.** No Watch build in the App Store data. No "Live Activity" or "Dynamic Island" UI strings. Only third-party apps (Agentfy, Codync, AgentsRoom) offer Claude Code Live Activities | — | itunes.json; strings grep; web search | inferred (absence) |

## 9. Permissions and approvals on mobile

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Permission modes, cloud sessions | Accept edits, Plan, Auto. You pick them at start or while running. **No Bypass from the app** | web, iOS, Android | `mobile.md` "Limitations"; `claude-code-on-the-web.md` | doc |
| Permission modes, Remote Control | Manual, Accept edits, Plan, Auto. No Bypass | iOS, Android, web | `mobile.md` | doc |
| Answer prompts and questions remotely | Permission prompts and `AskUserQuestion` questions stay open until answered from any device. Other forwarded dialogs (such as a model choice) close after 5 minutes by default (`dialogExpiry`). Fable usage-credit prompts end the turn if no one answers | iOS, Android, web | `remote-control.md` "Forwarded dialogs expire" | doc |
| Approve from a notification | "Get a notification when Claude asks for permission or has a question. Allow, deny, or reply from your phone." It isn't clear whether you can act **on the notification itself** or only after you open the app | iOS, Android | string (above); `remote-control.md` "Push when actions required" | string; action location unverified |
| Merged experience: Auto vs Manual | Auto (an automated risk check, the default on Pro/Max/Ultra/Team) or Manual (asks for each action, the default on Enterprise). Connector tools can be set to "Always ask" | all | support 16761823; string "Auto is now the default…" | doc + string |
| Trusted Devices | Phone, browser and desktop each enroll a passkey-style credential. A sign-in older than 18 hours needs Face ID, Touch ID, Windows Hello or a passkey before you can view or steer Remote Control or Cowork computer access. You can review and revoke devices at claude.ai/settings/account | iOS, Android, web, desktop | `remote-control.md` "Trusted Devices" | doc |
| Dispatch app approvals | Computer-use app approvals last 30 minutes, then ask again | Dispatch | `desktop.md` | doc |
| Desktop-only approvals | "To let it use a computer, approve from the Claude desktop app on that computer." | desktop | string | string |
| Duet approvals | Asks before it sends messages, pays, signs or deletes | Duet app | press | press |

## 10. Code and PR review from the phone

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Diff view | The Changes card shows `+42 -18`. Open the diff, comment on lines, compare against any branch | web (documented); mobile "review changes on the go" | `claude-code-on-the-web.md` "Review changes"; string "Monitor progress, get notified when you're needed, and review changes on the go." | doc (web) / string (mobile) |
| Remote Control diff | The connected device's diff pane shows your local branch changes, uncommitted edits included | web, iOS, Android | `remote-control.md` | doc |
| Create PR | From claude.ai/code once a session finishes | web (mobile likely) | `claude-code-on-the-web.md` | doc |
| Auto-fix PR | Watches CI and review comments and pushes fixes. **On mobile you say it** ("watch this PR and fix any CI failures"); there is no menu toggle. On web, use the ⋮ menu on the Changes card | iOS, Android (by prompt), web (toggle) | `claude-code-on-the-web.md` "Auto-fix pull requests" | doc |
| Share sessions | Team visibility or a public link. The view is a snapshot and doesn't update live | web | `claude-code-on-the-web.md` | doc |
| Archive / delete / Archived tab | At claude.ai/code/sessions | web | same | doc |
| Ultrareview | A multi-agent review in the cloud | web/CLI | same, related links | doc |

## 11. Project management

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Same as Desktop | No built-in tracker; Linear and Jira come in through connectors | all | `claude-desktop.md` §11 | inferred |
| Code Project overview | Threads grouped by state (Ready for review, Waiting on you, Working). Available on mobile | web, iOS, Android | `claude-projects.md` | doc |
| iOS Reminders / Calendar as lightweight tasks | Claude adds reminders and events on the device | iOS (Reminders), iOS/Android (Calendar) | support 11869619/29 | doc |

## 12. Multi-device, sync, notifications

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Sessions follow the account | Start a task on the laptop and review it on the phone, or the reverse | all | `mobile.md`; support 15520349 | doc |
| Phone push: Remote Control | Two `/config` switches: **"Push when Claude decides"** (proactive, or when you ask "notify me when tests finish") and **"Push when actions required"** (permission prompts and questions). No per-event settings beyond those. Pushes are skipped while you're typing at the terminal, and `CLAUDE_CLIENT_PRESENCE_FILE` can widen that to whenever you're at the machine | iOS, Android | `remote-control.md` "Mobile push notifications"; strings "Not sent, because 'Push when Claude decides' is off.", "No mobile registered" (doc) | doc + string |
| Phone push: Dispatch | When a task is done or needs your go-ahead | iOS, Android | support 13947068 | doc |
| Phone push: cloud Cowork | When a task finishes or needs input | iOS, Android | support 15520349 | doc |
| Phone push: scheduled tasks/routines | Notify on each run, or only "when there's something worth telling you" for watch-for-a-condition tasks, with a one-line summary | iOS, Android, desktop | strings "Claude will send you a one-line summary when each run completes…" | string |
| Phone push: Code session approval | "Get a push notification when Claude needs your approval to run a command in a Code session." | iOS, Android | string | string |
| Phone push: Duet | Done, or needs you | Duet app | press; string | press |
| Browser notifications (web) | Web push for task done, permission or question. A "Get notified" row appears under a waiting tool-approval card (shown up to 3 times or until a 30-day dismissal) | web | strings "Enable notifications in your browser settings…", "Lets the 'Get notified' row under a waiting tool-approval card appear again…" | string |
| Code Projects in a browser | No push; a dot on the Threads button | web | `claude-projects.md` line 189 | doc |
| QR handoff | Desktop and CLI show QR codes (`/mobile`, `/ios`, `/android` → claude.ai/mobile) | desktop, CLI | `mobile.md`; strings | doc |
| Reconnect after sleep | Remote sessions reconnect after sleep or network changes. A server-mode outage gives up after about 10 minutes | — | `remote-control.md` | doc |
| Transcript stored at Anthropic | While Remote Control is on, the transcript syncs through Anthropic servers; code runs locally. Off for ZDR and HIPAA orgs | — | `remote-control.md` "Connection and security" | doc |
| Wellbeing: break reminders, quiet hours | Set on web or desktop; apply on mobile too | web/desktop set; all apply | support 15672868 | doc |
| Billing on mobile | App Store and Play subscriptions are managed there. Gift codes can be redeemed only on the web | iOS, Android | strings "You subscribed through the App Store…", "Gift subscriptions can only be redeemed on the web." | string |

## 13. Settings

| Feature | What it does | Surface | Evidence | Confidence |
|---|---|---|---|---|
| Settings sections | Mostly same as Desktop. Web and mobile have no Desktop-only sections (Extensions, Developer, Quick Entry, Storage folder, Trusted folders) | web, mobile | `claude-desktop.md` §13; support 16761823 | inferred |
| `/config` from mobile | `key=value` sets a value; with no argument it lists the keys. On web it opens Settings > Code | iOS, Android, web | `remote-control.md` | doc |
| Voice settings | Mobile: settings button inside voice mode (voice and pace). Web: Settings > Capabilities | all | support 11101966 | doc |
| Speech input language | Under your initials > Speech Input Language | iOS, Android | support 10065434 | doc |
| Release channel | Stable or Latest, for **Desktop only** | desktop | release notes 2026-11-17 | doc |

---

## What the phone is for (agent workflow)

In Anthropic's design, the phone is a **remote, not a runtime**. Code never runs on the phone (`mobile.md`: "a client for Claude Code sessions rather than a place where code runs"). Every agent action falls under one of five verbs.

| Verb | Concrete action on mobile | Where the work runs | Evidence | Confidence |
|---|---|---|---|---|
| **Start** | New cloud Code session (repo + branch + prompt), or a deep link `claude://code/new?q=…&repo=…&branch=…&mode=plan` | cloud | `mobile.md`; support 14898120 | doc |
| | New cloud Cowork / merged-experience task ("keeps working in the cloud") | cloud | support 16761823 | doc |
| | Message Dispatch (legacy users) → it spawns a Code or Cowork session on Desktop | your desktop | support 13947068 | doc |
| | Ask in a Code Project → Claude starts threads; "Work locally" runs one on your computer | cloud / your computer | `claude-projects.md` | doc |
| | Siri, Shortcuts, Share sheet, widget, Action button → a chat (not a Code session) | cloud chat | support 10263469, 10302511 | doc |
| | Duet: no explicit start; it proposes work | Duet VM | press | press |
| **Watch** | Live transcript of a Remote Control session, including compaction progress and `/clear` | your computer | `remote-control.md` "What connected devices see" | doc |
| | Background subagents and workflows are listed, and you can **stop** them | your computer | `remote-control.md` | doc |
| | Session list with an online dot per machine; Project Overview grouped by thread state | — | `remote-control.md`; `claude-projects.md` | doc |
| | Text commands: `/context`, `/usage`, `/recap`, `/mcp` (summary) | — | `remote-control.md` "Limitations" | doc |
| | **No Live Activity, Dynamic Island, Lock Screen status or Watch complication** | — | absence (store data, strings, search) | inferred |
| **Decide** | Answer permission prompts; answer `AskUserQuestion`; plan approval (Plan mode is selectable) | — | `remote-control.md`; `mobile.md` | doc |
| | Push types: "actions required" (permission or question), "Claude decides" (finished, or something to tell you), Dispatch done or needs approval, cloud task done or needs input, scheduled-run summary, Code-session command approval | — | `remote-control.md`; strings | doc + string |
| | Approve or deny straight from a notification banner: **unclear**. The string says "Allow, deny, or reply from your phone" | — | string | string |
| | Trusted-device step-up (Face ID) before steering a Remote Control session | — | `remote-control.md` | doc |
| **Steer** | Send a follow-up or redirect; queued message take-back (web) | — | `claude-code-on-the-web.md` | doc |
| | Switch permission mode (no Bypass), model and effort for the running session; `/rename`, `/compact`, `/clear`, `/output-style`, `/advisor`, `/focus` | — | `remote-control.md` | doc |
| | Attach photos and files; they land in the local session | — | `mobile.md` | doc |
| | Not on mobile: `/plugin`, `/resume`, `/claude-api` typed, connector OAuth, `!` shell commands | — | `remote-control.md` | doc |
| **Review / ship** | Diff of local or cloud changes, with line comments (documented for web) | — | `claude-code-on-the-web.md`; `remote-control.md` | doc |
| | Tell Claude to watch a PR and auto-fix CI and review comments | cloud | `claude-code-on-the-web.md` | doc |
| | Preview files Claude made (docx, xlsx, pptx) and artifacts; edit artifacts; sharing is web only | — | support 15520349, 17153992 | doc |

**What the phone can't do:** run anything locally; reach local files, local MCP or computer use unless Desktop is open on an awake machine; choose Bypass; install plugins; authorize connectors; manage artifact sharing; create routines (not documented); show agent status outside the app.

**Takeaways for Warpcore** (phone/iPad PWA for check-ins and approvals):

1. Anthropic's phone surface is a **session list, transcript and approval inbox**. That is the same job Warpcore's PWA targets.
2. The gaps are glanceable status (no Live Activity or widget for agents; third parties fill this) and batch approvals. A PWA can't do Live Activities either. The comparable features are Web Push (iOS 16.4+ for home-screen PWAs) and the Badging API.
3. Anthropic's two push classes, "needs you" and "worth telling you", plus presence suppression (no push while you're at the terminal) are a good minimal model to copy.
4. Trusted Devices (passkey enrollment, 18-hour step-up with biometrics) is the security bar for "a phone that can drive my computer".

---

## Web vs Desktop delta

| Capability | Web (claude.ai) | Desktop | Evidence |
|---|---|---|---|
| Chat, projects, memory, connectors, skills, artifacts | Same | Same | support 15520349 |
| Code sessions | Cloud and Remote Control only | Local, worktrees, SSH, cloud, Remote Control host | `claude-code-on-the-web.md`; `desktop.md` |
| Local files, local MCP, extensions | Only through an open Desktop | Native | support 15520349 |
| Browser | Cloud browser; built-in browser only through Desktop | Built-in browser, Claude in Chrome | support 18442783, 15520349 |
| Computer use | Through Desktop ("Computer access") | Native | release notes 2026-11-20 |
| Live preview / dev servers, files panel, terminal | No | Yes | `claude-desktop.md` §7 |
| Split view, own windows, side chat `/btw` | Not documented | Yes | `claude-desktop.md` §6d |
| Quick Entry (Option+Space), screenshots, Buddy | No | Yes | `claude-desktop.md` §8, §12 |
| Notifications | Browser web push and in-page dots | OS notifications with sound and attention settings | strings; `claude-projects.md` |
| Fork a Remote Control session | Yes | Yes | `remote-control.md` |
| `/mcp` | Opens the claude.ai connector directory | Picker | `remote-control.md` |
| `/config` | Opens Settings > Code | In-app | `remote-control.md` |
| Routines with API/GitHub triggers | **Web is the main place to configure them** | Schedule only | `routines.md` |
| Archive tab, share session links | claude.ai/code/sessions | Archive in sidebar | `claude-code-on-the-web.md` |
| Artifact home-screen shortcut | Yes ("Add to Home Screen") | n/a | strings |
| Custom visuals | Yes | Yes (mobile no) | support 13979539 |
| Release channels | n/a | Stable / Latest | release notes 2026-11-17 |

## Limitations of this research

- claude.ai's live web bundle was blocked by a Cloudflare challenge, and I did not try to get around it. Web evidence comes from docs plus the shared `ion-dist` client strings bundled in Desktop 6.28899.6. Web-only code paths that Desktop doesn't ship would be missed.
- The native iOS and Android binaries were not inspected (they are encrypted). Mobile-only UI details, such as how notification actions behave and whether the diff view exists on mobile, come from docs and strings only.
- Store "What's new" notes are generic ("Squashed some bugs"), so they give no feature dating. Release notes on support.claude.com are the dated source.
- Duet details beyond Anthropic's one-line release note come from press coverage.
