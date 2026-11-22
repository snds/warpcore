# Notion Calendar (formerly Cron) — feature inventory

**Checked:** 2026-11-21.
**Build inspected:** Notion Calendar **1.144.0** for Apple Silicon. Bundle id `com.cron.electron`, URL scheme `cron://`, needs macOS 13 or later.

**Confidence labels**
- **from docs**: an official help, developer or release page says it.
- **from binary**: found in the app's bundled files.

## What is local

Like Notion, this is an Electron shell, a desktop wrapper around a web app.
- **Local:** the menu-bar tray, global shortcuts, notifications, and the `cron://` deep links.
- **Bundled:** `build/main/main.js` (3.9 MB) ships the interface text for every language. English strings were extracted to `rea/notion-calendar/en-strings.tsv` (2,347 entries).
- **From the server:** the calendar grid and the agent chat. The strings show the Calendar app embeds Notion's "applecart" **agent chat**, the same one as Notion's desktop app.
- **REA:** `inspect-artifact` succeeded (`rea/notion-calendar/inspect-artifact.md`).

## Features

| Feature | What it does (plain words) | Evidence | Confidence |
|---|---|---|---|
| Notion AI chat inside Calendar | A chat panel with these prompts: "What's on my calendar today?", "Find a time to meet", "Summarise my day", "Create a scheduling link", "Prep me for {meeting}", "Draft agenda for {meeting}", "Summarise {meeting}", "Manage {meeting}". | en-strings `agentChat.*` | from binary |
| Calendar tools for Notion Agent | The agent can show your day, move meetings, join calls, send invites, find shared free time, and create scheduling links. Desktop only for now. | https://www.notion.com/releases/2026-07-16 ; https://www.notion.com/releases/2026-04-15 | from docs |
| Custom Agent templates for calendars | "Morning Brief", "Calendar optimiser" and "Team Scheduler": "Custom Agents help optimise your schedule, find time between teammates and prep you for each day." | en-strings `customAgents.modalCallout.*` | from binary |
| AI Meeting Notes link | An event field reads "Add AI meeting notes". A new note opens a Notion page titled with the event name, date and time; an existing page can be used instead. The Calendar shows "Join and transcribe" before meetings. Notes are private unless auto-share is on. | https://www.notion.com/help/use-notion-calendar-with-notion ; https://www.notion.com/help/ai-meeting-notes ; strings `attachmentsInput.placeholder`, `conferencingInfoContextPanelSection.transcriptionBlockTitle` | from docs + binary |
| Event ↔ page linking | "Docs and links" on an event attaches an existing Notion page or creates one ("created in your Notion workspace and attached to the event"). Links in the description or location are detected too. | help/use-notion-calendar-with-notion ; strings `createNotionAttachmentDialog.*`, `attachmentRow.linkedInEvent*` | from docs + binary |
| Notion databases on the calendar | Any database with a date property can be shown; up to 20. Edits write back: title, dates, status, select, checkbox, icon. Formula and created-time dates are read-only. A database can be the **default calendar**, so new events become database pages. A primary date property is chosen per database. | help/use-notion-calendar-with-notion ; strings `DatePropertyValue.setAsPrimaryDateProperty`, `commander.selectNotionDatabaseView.title` | from docs + binary |
| Projects and Tasks on the calendar | Same mechanism. Add the Tasks database (date or due property) or a filtered view; tasks show as page chips you can drag to reschedule. "Copy link to Notion view" is available. Not possible in "Meet with" mode. | strings `commander.copyEvent.title` (allNotionPages), `eduTooltipPresenter…inMeetWith` | from binary |
| Availability sharing | Availability events that others book through an invite link; one-off and recurring scheduling links; "Meet with…" overlays a teammate's calendar. | strings `contextPanelHeader.availabilityTooltip`, `commander.create*SchedulingLink`, `commander.meetWith.title` | from binary |
| Focus time and Out of office | Event types that can **auto-decline meetings** (work and school accounts). | strings `contextPanelHeader.focusTimeTooltip`, `eventContextPanel.autoDeclineMeetingsLabel` | from binary |
| Calendar accounts | Google (main path), **Outlook**, and **iCloud**. Several accounts can be connected. | strings `addCalendarAccount.connectOutlookCalendarButton`, `connectIcloudCalendarButton`, `BlockingWelcomeDialog.continueWithOutlook` ; https://www.notion.com/help/notion-calendar-connections | from binary (docs name Google) |
| Conferencing | Zoom (connected account: personal room ID or one-time link), Google Meet (built in). Custom links for Teams, Webex, Whereby, Around and others. Default conferencing per calendar. | help/notion-calendar-connections ; string "Creating Zoom meeting…" | from docs + binary |
| Menu-bar app | Shows upcoming events, joins meetings and opens attachments from the menu bar. Per-calendar "Show events in menu bar". Upcoming-meeting and reminder notifications. | help (getting started) ; strings `calendarContextPanel.showEventsInMenuBar`, `commander.showMenuBarCalendar.title` ; `new Tray(` in main.js | from docs + binary |
| Shortcuts | `?` lists all shortcuts; `T` jumps to today; `J`/`K` move to the next or previous range. Two-key chords: `E E` emails participants, `E Y`/`E N`/`E M` RSVP, `G S` opens settings. A command menu ("commander"). **System-wide** shortcuts to show the menu bar and **join the next meeting**, set in Settings → Menu bar. | https://www.notion.com/help/notion-calendar-keyboard-shortcuts ; strings `*KeyboardShortcut` ; `globalShortcut.register` | from docs + binary |
| Time zones | Several zones, "Travel to time zone…", automatic time-zone change prompt. | strings `commander.travelToTimeZone.title` | from binary |
| Sign-in | A Notion account is now required ("We've moved to Notion login"). | string `blockingNotionLoginDialog.title` | from binary |

## API and automation hooks (for an agent or Warpcore)

| Hook | What it does | Evidence | Confidence |
|---|---|---|---|
| Notion MCP calendar tools | `notion-calendar-list-calendars`, `-list-events` (timeMin, timeMax, timeZone), `-list-coworkers-events`, `-list-calendar-resources` (Google Workspace admin), `-list-contacts`, `-create-events`, `-update-events` (UPDATE or RSVP), `-cancel-events`. Available on all plans through a **user-authorized** MCP connection at `https://mcp.notion.com/mcp`. Writes may notify attendees. | https://developers.notion.com/guides/mcp/tools-calendars-reference ; https://developers.notion.com/guides/mcp/tools-calendars | from docs |
| REST API | **No calendar endpoint.** The closest is `PATCH /v1/meeting_notes`, which links a full-page meeting note to an event (personal tokens or Workers with a connected calendar). | https://developers.notion.com/reference/update-meeting-note-page ; https://developers.notion.com/page/changelog | from docs |
| `cron://` local API | Opens Calendar at one event. Parameters: `accountEmail`, `iCalUID`, `startDate`, `endDate`, optional `title` and `ref`. Open only; it cannot read anything back. | https://www.notion.com/help/notion-calendar-connections ; Info.plist `CFBundleURLSchemes: cron` | from docs + binary |
| Custom Agent triggers | A schedule, or "AI Meeting Note finished", can start an agent, for example a morning brief or post-meeting follow-ups. | https://www.notion.com/help/custom-agents | from docs |
| Underlying calendars | Google Calendar, Outlook or CalDAV directly. Notion Calendar adds no extra data store, apart from database pages shown on the grid. | — | inference |

## Calendar and Warpcore

**Recommendation: yes, but read-only first, and through Synapse rather than a Warpcore plugin.**

- **What is worth doing**
  1. **Meeting guard.** Do not start long GPU or agent jobs when a meeting starts within N minutes. Pause or deprioritize noisy jobs during calls.
  2. **Pre-meeting brief.** Ten minutes before an event, show what is due or blocked in the linked project. Use the attendee list and event title to find the project.
  3. **Review blocks.** Suggest Focus-time events when review items pile up, and count Focus time as "safe to interrupt only for blockers".
  4. **"Where I left off" timeline.** Mark sessions with the meeting that interrupted them.
- **Which layer**
  - **Synapse connector (preferred).** Synapse already serves memory, context and tools to any chat surface. Calendar is just more context ("busy until 14:30; next: design review"). Every client gets it, including Raycast, Claude and the phone, through one OAuth grant and one privacy policy. Back it with Google, Outlook or CalDAV directly, or with Notion MCP's `notion-calendar-list-events` if Notion is the hub. Reads need no approval.
  - **Warpcore plugin (thin).** Only the scheduling *policy*: the meeting guard, the pre-meeting card, and focus-block suggestions. It reads the calendar through Synapse, never holds its own token, and drives Warpcore's job queue and notifications.
  - **Writes** (create Focus blocks, RSVP) go through Synapse with an explicit approval card. Notion's tools warn that attendees may be notified.
  - **Avoid `cron://`** except as an "Open in Calendar" link on the pre-meeting card.

## Download

- `Notion Calendar-1.144.0-arm64.dmg` (saved as `NotionCalendar-1.144.0-arm64.dmg`), 134,770,635 bytes.
- Source: `https://calendar-desktop-release.notion-static.com/`, redirected from `notion.so/calendar/desktop/mac-apple-silicon/download`.
- SHA-512 matches the published `latest-mac.yml` (`HHNAxIC9…68o+9Q==`). SHA-256 is `2a996b85…cde1`.
- Unpacked with `7zz` to `scratchpad/x/notion-calendar/` and `scratchpad/x/ncal-asar/`. Not installed and not launched.
