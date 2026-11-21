# Apple Notes, Reminders and Calendar as AI, capture and task surfaces (macOS 27)

Static inventory, read from the app bundles plus public Apple pages. No app was launched. No note, reminder, calendar or event data was read.

## Versions

| Item | Value | Evidence |
|---|---|---|
| macOS | 27.2.1 (build 26B131), marketing name "macOS 27 Golden Gate" | `sw_vers`; https://support.apple.com/en-us/127257 |
| Notes.app | 4.13 (3195.42.3), min OS 27.2 | `Notes.app/Contents/Info.plist` |
| Reminders.app | 7.0 (4080.45), min OS 27.2 | `Reminders.app/Contents/Info.plist` |
| Calendar.app | 27.0 (3073.2.3.103) | `Calendar.app/Contents/Info.plist` |
| App Intents metadata | toolsVersion 27A225b, format 3.0 | `Metadata.appintents/version.json` (all three) |

Raw evidence (copied plists, sdefs, App Intents JSON, English string dumps) is in `/private/tmp/claude-501/-Users-snds-Projects-warpcore--claude-worktrees-warpcore-agent-chat-analysis-1219f8/dce064c8-f6c0-488e-93c0-43621a662aa8/scratchpad/rea/apple/` (`*-Info.xml`, `*.sdef`, `*-actions.json`, `strings/*.tsv`).

Confidence key: **High** = seen in the bundle or on an Apple page I fetched. **Medium** = string present but behavior inferred, or secondary source. **Low** = inference.

Big picture, in plain words:
- All three apps are now fully driveable by **App Intents** (Apple's typed "actions" system that Siri, Shortcuts and Spotlight all use). Reminders has 39 actions, Notes 51, Calendar 21.
- The main AI is **Siri AI** (new in macOS 27), which reads your notes, calendar and reminders through those App Intents and the Spotlight index. The apps themselves add smaller AI touches.
- **There is no MCP** (Model Context Protocol, the agent tool standard) for Notes, Reminders or Calendar. The only Apple MCP server on this Mac is Safari's (`safaridriver --mcp`).

---

## 1. Apple Notes

| # | Feature | What it does (plain words) | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | None in Notes. Chat lives in the Siri app (it syncs through iCloud and keeps past chats). | support.apple.com/en-us/127257 ("dedicated Siri app") | High |
| 2 | Folders, Smart Folders, tags | Nested folders. Smart Folders filter by tag, date, attachments, checklists, participants and folders. #tags. | `SmartFolder*FilterView.loctable`, `TagCollectionViewItem.loctable`; intents `CreateFolderLinkAction`, `CreateTagLinkAction`, `ChangeTagSelectionIntent` | High |
| 3 | Memory/knowledge | Note links and backlinks ("Linked Note", "Get Linked Notes"). "Link suggestions available". Section links are new in 27. Notes are a source for Siri AI personal context through the Spotlight index. | strings `Get Linked Notes`, `Link suggestions available`; intent `GetLinkedNotesLinkAction`; `SpotlightIndexExtension.appex`; macrumors.com/2026/06/10/apple-lists-250-changes-ios-27-and-more/ | High |
| 4 | Models | Transcription runs on the device after a "one-time download". Summaries need a network connection ("Connect to Wi-Fi … to summarize this transcript"), so they likely run on Private Cloud Compute (Apple's own servers). No ChatGPT or Gemini string in Notes. | strings in `Localizable.loctable` | Medium |
| 5 | Writing Tools | Proofread, rewrite and summarize selected text. This is the system-wide feature, shown in Notes. | string `Writing Tools`; `WritingTools.framework` | High |
| 5 | Audio recording, transcript, summary | Record in a note. You get a live transcript, a summary, "Add Transcript to Note" and "Add Title and Summary to Note". Phone and FaceTime call recordings land in a "Call Recordings" folder. | strings `Add Transcript to Note`, `Add Title and Summary to Note`, `Call Recordings`, `Recording in FaceTime…`; intent `StartRecordingLinkAction` | High |
| 5 | Math Notes | Type or handwrite math and get results inline. There is a "Math Notes" folder. | strings `Math Notes`, `Math Results`, `Suggest Results`, `Handwritten math: %@`; `MathTypesetting.framework` | High |
| 5 | Image Playground | "Add to Playground" makes an image from note content. | string `Add to Playground` | Medium |
| 5 | App Intents (51 actions) | Create, update and append to notes, with Markdown (`interpretAsMarkdown`). Add a table from CSV. Add files and links. Tags. Checklist items (add, check, delete). Move, pin, lock, open, search. Start a recording. Show Quick Note. | `Notes.app/Contents/Resources/Metadata.appintents/extract.actionsdata` | High |
| 5 | Siri AI schemas | `notes.createNote`, `notes.appendText` and `notes.updateNote` are Apple's own assistant schemas. Entities `notes.note`, `notes.folder` and `notes.account` are marked Syncable. This is how Siri AI acts on notes. | same file, `assistantDefinedSchemas` | High |
| 5 | AppleScript/JXA | Accounts, folders, notes (HTML `body` you can write, `plaintext` read-only, dates, locked/shared flags) and attachments. Commands: `show`, `open note location`, plus the standard `make` and `delete`. Tags, checklists, links and transcripts are **not** in the dictionary. | `Notes.sdef` | High |
| 5 | URL schemes, Spotlight, Share | `notes://` and `applenotes://`. Spotlight index extension. Share extension (send content into Notes). Widget. Legacy SiriKit `INCreateNoteIntent` and `INAppendToNoteIntent`. | `Info.plist` `CFBundleURLSchemes`; `PlugIns/*.appex` | High |
| 6 | Agent sessions | Not applicable. | — | — |
| 7 | Artifacts | Rich notes: tables, checklists, highlights, collapsible sections, dividers (new in 27). Export as Markdown, PDF or archive. Copy and paste as Markdown. Auto-format Markdown. | strings `Export Markdown…`, `Copy & Paste Markdown`, `Auto Format Markdown`, `Export Archive…` | High |
| 8 | Input | Quick Note from anywhere, audio recording, document scanning, sketching and handwriting with a trackpad or mouse, share sheet. | strings `Quick Note`, `Scan`, `Add sketches and handwritten notes using a trackpad or mouse.`; intent `ShowQuickNoteIntent` | High |
| 9 | Privacy | Locked notes are encrypted and hidden from filters. You can opt in to donating recordings. In 27.2, "Excluded Apps" can hide an app from Siri, Search and suggestions. | strings `Since the content of a locked note is encrypted…`, `Help Improve Transcriptions?`; support.apple.com/en-us/127257 | High |
| 10 | Code | Not applicable (no code blocks found). | — | Low |
| 11 | Task tracking | Checklists only. No due dates. | intents `CreateChecklistItemLinkAction`, `SetChecklistItemCheckedLinkActionv2` | High |
| 12 | Sync and notifications | iCloud sync. Shared notes and folders with an activity feed and @mentions. Notifications on edits or mentions. | `NSUserNotificationsUsageDescription`; activity strings `**%@** mentioned **you**` | High |
| 13 | Settings | Settings can be changed by intent (`ChangeSettingLinkAction`, `ChangeFolderSettingLinkAction`). | actionsdata | High |

## 2. Apple Reminders

| # | Feature | What it does (plain words) | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | None. Siri AI can act in Reminders. | apple.com/os/macos/ | High |
| 2 | Lists, groups, sections, Smart Lists | Lists inside groups. Sections within a list. Custom Smart Lists that filter by tags and other conditions. Pinned lists. Templates. | `RemindersAppIntents.framework` actions `CreateGroupAppIntent`, `CreateSectionAppIntent`, `CreateCustomSmartListAppIntent`; `AccountCapabilities.supportsTemplates` | High |
| 2 | Columns (kanban) view | A list can be shown "As Columns": sections become columns. | strings `As Columns`, `Add Column`; intent `UpdateListLayoutAppIntent` (`listLayout`) | High |
| 3 | Memory | Siri Suggestions learn from how you use Reminders. | `NSSiriUsageDescription` | High |
| 4 | Models | Auto-Categorize "requires Apple Intelligence". It has a safety filter ("temporarily restricted due to triggering safety alerts"). | strings in `reminders.tsv` | High |
| 5 | AI features | Auto-Categorize sorts any list into sections. The Grocery list sorts items by category, even across languages. Suggested reminders, plus suggested date, time, list, tag, priority and location. "Suggested When Messaging". Messages Suggestions add reminders (27.2). | strings `Auto-Categorize`, `Let Apple Intelligence sort your grocery list…`, `Suggested Reminder`, `Suggested Priority`; support.apple.com/en-us/127257 | High |
| 5 | App Intents (39 actions) | Create and update reminders with title, note, images, tags, URLs, due date, recurrence, location or vehicle trigger, list, section, early alert, urgent, priority, parent, subtasks, assignee and contact. Also complete, move, snooze, delete and search; create and update lists, sections and groups; set layout, sorting and auto-categorize. | `/System/Library/PrivateFrameworks/RemindersAppIntents.framework/.../extract.actionsdata` | High |
| 5 | Siri AI schemas | `reminders.createReminder`, `reminders.updateReminder`, `reminders.deleteReminders`, `reminders.createList` and `reminders.createSection`. Entities `reminders.reminder`, `reminders.list`, `reminders.section`, `reminders.group` and `reminders.locationTrigger`. | same | High |
| 5 | AppleScript/JXA | Accounts, lists (name, color, emblem) and reminders (name, body, completed, due date, all-day due date, remind-me date, priority, flagged). **No** tags, sections, subtasks, URLs or assignees. | `Reminders.sdef` | High |
| 5 | EventKit | The developer API for reading and writing reminders (`EKReminder`). It needs full-access permission (`NSRemindersFullAccessUsageDescription`). EventKit does not cover sections or tags. | developer.apple.com/documentation/eventkit (my knowledge; page body did not load) | Medium |
| 5 | URL scheme and other | `x-apple-reminderkit://`. Share extension (text, URLs, images, locations). Spotlight index. Widget. Legacy SiriKit `INAddTasksIntent`, `INSetTaskAttributeIntent`, `INSnoozeTasksIntent` and `INCreateTaskListIntent`. | `Info.plist`; `RemindersIntentsExtension.appex/Info.plist` | High |
| 6 | Agent sessions | Not applicable. | — | — |
| 7 | Artifacts | Notes field with text styling, images, URLs. | `supportsTextStyling`, `supportsAttachments` | High |
| 8 | Input | Type, ask Siri, share sheet, photos and document scans, "add a reminder from your Calendar app". | strings `Scan Document`, `Simply type in your list, ask Siri, or add a reminder from your Calendar app.` | High |
| 9 | Privacy | Location (for place triggers and grocery language), Contacts, Camera and Photos all need permission. Deleted items go to Recently Deleted for 30 days. | `Info.plist` usage strings; string `…within 30 days` | High |
| 10 | Code | Not applicable. | — | — |
| 11 | Task tracking | Subtasks, priorities, flags, due dates, all-day, recurrence (including hourly), early reminders, **urgent** reminders (an alarm that breaks through Focus), location and "getting in/out of the car" triggers, assignees in shared lists, a custom time zone. | `AccountCapabilities` (`supportsSubtasks`, `supportsUrgentAlarm`, `supportsAssignments`, `supportsHourlyRecurrence`); strings `Mark as Urgent`, `Getting in the Car` | High |
| 12 | Sync and notifications | iCloud lists. Shared lists and iCloud-link sharing. Notifications. Messages-linked reminders ("show the reminder notification when chatting with a person"). Handoff. | strings `Copy iCloud Link`, `Selecting this option will show the reminder notification when chatting with a person in Messages.`; `supportsHandoff` | High |
| 13 | Settings | Lists can be changed by intent (color, badge, show completed, sorting). | `UpdateList*AppIntent` | High |

## 3. Apple Calendar

| # | Feature | What it does (plain words) | Evidence | Conf. |
|---|---|---|---|---|
| 1 | Conversations | None. Siri AI can use event attendees as context (27.2). | support.apple.com/en-us/127257 | High |
| 2 | Calendars and groups | Local, iCloud, CalDAV and Exchange calendars. Groups. Delegates. | `CalDAVAccountTemplates.plist`, `GroupInspector.loctable`, strings `Delegates` | High |
| 3 | Memory | Recents feed invitee and location autocomplete. Siri Suggestions find events in apps (can be turned off). | strings `Recents are used for autocomplete…`, `Do you want to turn off Siri Suggestions?` | High |
| 4 | Models | "Recognize Event Details" needs an Apple Intelligence language and Siri turned on. | strings `Recognize Event Details requires a language supported by Apple Intelligence…`, `Turn on Siri to recognize event details you describe.` | High |
| 5 | AI features | "Describe your event": type plain words and Calendar builds the event ("Event details Calendar generated from your prompt"). Messages and Mail suggest events. Visual Intelligence can add events from a window. An `isLikelyImportant` flag exists on events. A rescheduling helper finds a time when everyone is free. | strings `Describe Your Event`, `Generated Event`; `EventEntity.isLikelyImportant`; apple.com/os/macos/; support.apple.com/en-us/127257 | High (feature) / Medium (importance flag use) |
| 5 | App Intents (21 actions) | Create, edit and delete events (title, dates, recurrence, location, notes, alarms, attendees, privacy, **availability**, **travel time**, URL, video call type). Also open, highlight, join, email attendees, respond to an inbox item, list events and fetch events in a date range. | `/System/Library/PrivateFrameworks/CalendarLink.framework/.../extract.actionsdata` | High |
| 5 | Siri AI schemas | `calendar.createEvent`, `calendar.updateEvent` and `calendar.deleteEvent`. Entities `calendar.event`, `calendar.calendar` and `calendar.attendee`. | same | High |
| 5 | Focus filter | The `SetCalendarFocusConfiguration` ("Filter Calendars") intent lets a Focus show only some calendars. UI shows "Filtered by Focus". | actionsdata; strings `Filtered by Focus: On` | High |
| 5 | AppleScript/JXA | Calendars and events (summary, start and end dates, all-day, recurrence, status, location, url, uid). Attendees are read-only. Display, mail, sound and open-file alarms. Commands `reload calendars`, `switch view`, `view calendar`, `show`, `GetURL`. | `iCal.sdef` | High |
| 5 | EventKit | Full read and write of events. Write-only access is also possible: an app can add events without seeing your calendar. Mac and iPhone/iPad only. | developer.apple.com/documentation/eventkit (my knowledge) | Medium |
| 5 | URL schemes | `ical://` and `webcal://` (subscribe). | `Info.plist` | High |
| 6 | Agent sessions | Not applicable. An internal `TestComposeEngineIntent` (with `dataSources` and `maxResults` fields) hints at an assistant "compose" backend. It is not public. | actionsdata | Low |
| 7 | Artifacts | Event notes, attachments, URLs. "Stylized notes from third-party Calendar accounts" is new in 27. | macrumors 250-changes list | Medium |
| 8 | Input | Natural-language entry, Visual Intelligence, Messages and Mail suggestions, .ics import. | strings `Title or Describe Event`; `Import.loctable` | High |
| 9 | Privacy | Location is used for time-to-leave alerts and location suggestions. Private events are hidden from delegates. | `NSLocationUsageDescription`; string `Private events are not editable by delegates.` | High |
| 10 | Code | Not applicable. | — | — |
| 11 | Tasks: Reminders inside Calendar | Calendar shows "Reminders with due dates" and can create and edit reminders ("New Event or Reminder"). | strings `Reminders on %@`, `New Event or Reminder`, `Edit Reminder`; `RemindersCalendarInspector.loctable` | High |
| 11 | Travel time and availability | Travel time blocks the calendar and moves alerts earlier ("5 minutes before travel time"). Free/Busy marking. "Check Availability…" and "Next Available Time". Conflict warnings. | strings `Add travel time for this event…`, `Check Availability…`, `Conflicts with %@` | High |
| 12 | Sync, sharing, subscriptions | Shared and family calendars, sharees, publishing (public read-only), subscribing (`webcal`), an invitation Inbox, notifications. "Modify multiple Calendar events" is new in 27. | strings `Create a Shared Family Calendar`, `Allow anyone to subscribe to a read-only version of this calendar.`, `My Inbox`; `CalendarNotificationContentExtension_OSX.appex` | High |
| 13 | Settings | Not inspected in depth (`PreferencesPanel.loctable`). | — | Low |

## 4. Platform-wide (macOS 27)

| Feature | What it does (plain words) | Evidence | Conf. |
|---|---|---|---|
| Siri AI | A rebuilt Siri. It has a Siri app with saved, synced conversations, uses personal context (notes, mail, photos, calendar), sees the screen through Visual Intelligence, and acts inside apps. Memory of past chats arrives in 27.2. Secondary press says Google Gemini powers it; Apple pages say "powered by Apple Intelligence". | support.apple.com/en-us/127257; apple.com/os/macos/; techcabal.com/2026/06/08/wwdc-2026-announcements/ | High (feature) / Medium (Gemini) |
| App Intents schemas | Apps must adopt Apple's schemas to work with Siri AI. Entity schemas feed the Spotlight semantic index. Schemas carry authentication and risk rules that an app can only make stricter. | developer.apple.com/wwdc26/guides/apple-intelligence/; developer.apple.com/videos/play/wwdc2026/240/ ; /347/ | High |
| Shortcuts | "Describe a Shortcut" builds one from plain words. "AFM 3 Cloud models in Shortcuts". Store data, screenshot and notification automations, expanded "Get What's on Screen". The `shortcuts` command-line tool can only run, list, view and sign. | support.apple.com/en-us/127257; macrumors 250-changes; `shortcuts help` | High |
| Foundation Models | Apps can call Apple's models, Private Cloud Compute, or Claude, Gemini and other providers through one Language Model protocol. | developer.apple.com/wwdc26/guides/apple-intelligence/ | High |
| MCP | Xcode 27 supports MCP and the Agent Client Protocol. `/usr/bin/safarimcp` (safaridriver `--mcp`) is an MCP server for Safari. Nothing for Notes, Reminders or Calendar. | `safarimcp --help`; fonearena.com/blog/484623/... | High |
| Private agent frameworks | `GenerativeAgents`, `AgentSessionKit`, `IntelligenceFlow*`, `CoreSpotlightAgenticCore`. None are public APIs. | `/System/Library/PrivateFrameworks` listing | High (exist) / Low (meaning) |

---

## 5. Apple Notes, Reminders, Calendar and Warpcore

### Capture into Warpcore
- **Best path: Warpcore exposes its own App Intents** (for example "Capture to Warpcore project", "Add task", "Where did I leave off?"). Then a note, a reminder or Siri AI can send text straight to a project. Siri AI only acts through schema-adopting intents. The "task management" schema family is the natural fit, so model Warpcore tasks on it (Medium confidence that it fits; the exact schema names are unverified).
- **Works today without new code:** a Shortcut takes the share-sheet text or a note ("Find Notes", then get content) and POSTs it to a Warpcore endpoint ("Get Contents of URL"). It runs on Mac and iPhone. The token sits in the Shortcut, so use a narrow capture-only token.
- **Tauri constraint:** App Intents are Swift-only and compile into the app's `Metadata.appintents`. Warpcore would need a small Swift target (an App Intents extension or a Swift package linked into the Tauri app) that calls the Rust side over a local socket. Mac only. On iPhone and iPad, a web app cannot expose App Intents, so Shortcuts with HTTP is the only path until a native wrapper exists.

### Reminders as a personal mirror of Warpcore tasks (the way Linear is the team mirror)
- **Possible on Mac** through EventKit from the Tauri shell (a Rust-to-Swift bridge, with full Reminders access). Map each project to a Reminders list and each task to a reminder. Keep Warpcore's ID in the reminder's URL or notes field, because EventKit has no custom fields.
- **Limits:** EventKit cannot see sections, tags, columns, assignees or urgent alarms. Those are reachable only through the Reminders App Intents, called by running a Shortcut via `shortcuts run`. AppleScript is even thinner. There are no change webhooks: poll, or listen to `EKEventStoreChanged` while the shell is running.
- **iPhone gets it for free** through iCloud sync once the Mac writes it. Siri AI and the urgent and location triggers then work on the phone. **Windows cannot read or write it** (no EventKit, no API). The web app cannot either.
- **Advice:** make it a one-way push of *my next actions* (due or blocked items), with completion syncing back. Do not mirror the whole model. It helps with "where did I leave off" because a phone reminder can link to the session.

### Should Warpcore read calendars to time work?
- **Yes, read-only, for three uses.** (a) Hold or deprioritize long GPU and agent runs that would collide with meetings. (b) Before a meeting, show what is due or blocked for its project and attendees. (c) Suggest review blocks in free time. Writing should be limited to creating "Warpcore review" events in a dedicated calendar.
- **Which layer:**
  - **Synapse connector (preferred source of truth):** Google or Exchange calendars over their cloud APIs. It works on Windows, phone and web alike, and gives every chat surface the same schedule context.
  - **Tauri shell with EventKit (Mac-only enhancer):** this covers iCloud and local calendars that cloud APIs cannot see, plus Focus and travel time. Expose only coarse "busy windows" upward, not titles or attendees.
  - **Warpcore plugin:** just the policy layer ("don't start GPU jobs within 10 minutes of a busy block"). It consumes whichever source exists.
- Calendar's own App Intents (`ListEventsIntent`, `FetchTransferableEventsInRangeIntent`) are not a stable public path. Use EventKit.

### Privacy limits
- Each EventKit domain (events and reminders separately) needs a user prompt. Prefer **write-only** event access for "add review block" if reading is not needed.
- Never read the Notes database. Notes has no public API besides AppleScript (which needs an Automation consent prompt) and App Intents. Use only content the user explicitly shares.
- Siri AI's personal context stays on Apple's side. Warpcore cannot query it. Data reaches Siri only if Warpcore donates entities to the Spotlight index, and users can block that with "Excluded Apps" (27.2).
- Send busy/free summaries, not event contents, to Synapse or any model gateway. Employer calendars must stay out of the workspace, per Sean's standing rules.
