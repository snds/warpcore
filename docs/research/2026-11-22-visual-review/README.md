# Warpcore visual, UI, interaction and UX review (2026-11-22)

Asked for by Sean on the T1 design canvas (thread "These sections and the tabs above should be part of a right side panel…"). He also asked to move Warpcore's look toward Claude Desktop, Cursor, Codex (now inside the ChatGPT desktop app) and LM Studio Bionic, and to drop the technical/Swiss style fully.

## How this was made, and what it can't tell you yet

- **The 2026-11-21 teardown** (`../2026-11-21-agent-surfaces/reports/`) was read for its surface findings. It was a static teardown: no app was launched. So it says a lot about layout, panels, shortcuts and states, and almost nothing about color, type, radii or density.
- **Public sources** on Claude Desktop, Cursor 3.x, Codex and Bionic confirm layout and interaction. None publishes exact colors, sizes or radii.
- **Warpcore today** was checked in the running app on the Personal MBP.
- **The native apps on Voyager-2** were measured on 2026-11-22 from the theme and style files each app ships inside its bundle (Claude Desktop, ChatGPT with Codex, Cursor's default themes, Obsidian 1.14.5). These are the values the apps actually paint with, not guesses from screenshots. Screen access to the apps was declined that day, so panel widths and behavior still come from the docs and the teardown.
- **Not measured:** Linear and Ollama load their look at runtime (Linear from linear.app, Ollama from its server binary), so nothing readable ships in the bundle. Bionic isn't installed; its docs describe flow, not values. Values for those three are marked *est.*

## Sean's rulings so far (2026-11-22)

- The project page's sections and tabs live in a **right side panel**, readily there and easy to dismiss.
- **Drop the technical/Swiss look.** Move toward Claude Desktop, Cursor and Codex; take ideas from Bionic.
- **Small all-caps micro-headings are fine**, as section labels.
- **"//" goes.** A single " / " is fine as a breadcrumb divider only, never as header decoration.
- **Numbers only when they're useful**, not as decoration.

## What the strong apps share

1. **Three columns.** A left sidebar of projects and their threads, the conversation in the middle with the composer pinned at the bottom, and a right panel for everything else. This is confirmed in Claude Desktop, Cursor, Codex and Bionic.
2. **One right panel, tabbed, closable.**
   - **What's in it:** overview/summary (goal, plan, progress, outputs), changes (diff), files, terminal, browser, previews.
   - **How it opens:** a header button (with a needs-you dot in Claude Code Projects) and a shortcut (Codex `togglePinnedSummary`; Claude Cmd+Shift+D for diff, Cmd+\ closes the focused pane).
   - **How it's sized:** resizable, and it can go full width (Cursor Cmd+Shift+M, Claude full screen, Codex).
   - **How it's remembered:** per chat on the server in Open WebUI, per profile in Copilot. Cursor's tiled layout persists.
3. **The left sidebar is the navigation.** No top tabs. Projects are rows that expand to their threads. Pinned items come first, and there's an attention view or filter (Codex Priority, Copilot Inbox, Windsurf "Needs you").
4. **Quiet status.** Small dots, badges and counts (`+12 −1`), not filled banners. About five states, drawn with icon plus color plus shape, with unread as a separate dot.
5. **Approvals inline in the transcript.** "Allow once / Always / Deny", answered with number keys in Claude.
6. **Tool steps collapse once a turn is done.** Claude's Normal view, Linear `hide-tool-calls`, Cursor detail level.
7. **Notifications only for "needs you" and "done".** No push while you're at the desk.

## Measured values from the native apps

All four strong apps agree closely. Values are dark / light.

| | Claude Desktop | Codex (ChatGPT app) | Cursor | Obsidian |
|---|---|---|---|---|
| Window or sidebar ground | `#0b0b0b` / `#f9f9f7` | `#000` / `#f9f9f9` | `#141414` / `#fcfcfc` | `#262626` / `#f6f6f6` |
| Main surface (chat, editor) | `#151515` / `#fcfcfb` | `#181818` / `#fff` | `#191919` / `#fff` | `#1e1e1e` / `#fff` |
| Panel surface | `#1a1a19` / `#fff` | elevated, same family | `#141414` / `#fcfcfc` | `#262626` / `#f6f6f6` |
| Popover | `#20201f` / `#fff` | opaque control bg | `#141414` / `#fcfcfc` | |
| Borders | 10% of the text color; strong 20% | 8%; light 5%; heavy 12% | 8% (`#F5F5F514`) | `#333` / `#e4e4e4` |
| Hover / selected row | 5% / 10% of the text color | 5–8% of the text color | 8% | |
| Text | `#f0efec` / `#0b0b0b` | `#dfdfdf` / `#1a1c1f` | `#f5f5f5` / `#1c1c1c` | |
| Secondary text | gray-200 / gray-600 | 70% of the text color | 74% of the text color | |
| Muted text | gray-400 | 50% | | |
| Interface typeface | Anthropic Sans; mono only for code | system sans (SF); mono for code | system sans | system sans |
| Body size | 13–15 px (density setting) | 13 px interface, 16 px chat | 13 px | 13 px small, 15 px medium |
| Headings | 15 px heading, 22 px title, 28 px display | | | 20 px large |
| Weights | 400, 500, 580, 600 | 400, 500, 600 | | |
| Radii | 6–8 px controls, 12 px panels, 14 px composer, round chips | 4, 6, 8, 10, 12, 16 px; round pills | mostly 4–8 px | 4, 8, 12 px |
| Shadows | popovers and dialogs only (`0 8px 24px` at 12–32%) | menus | menus | menus |
| Status | git colors: added green, removed red, merged violet, draft gray, conflict orange | | | |

What this says:
- **Surfaces are near-neutral and layered by 2–4% steps**, darkest at the window edge, lighter where you work, lightest in popovers. None uses a tinted blue-grey like Warpcore's `#18191D`.
- **Borders and hovers are the text color at low opacity**, so they work on any surface. None uses a fixed rule color.
- **13 px is the interface size, 15–16 px is chat prose.** Titles stay at 20–28 px.
- **Radii step up with size:** about 6 px on a button, 12 px on a panel, 14–16 px on the composer.
- **The brand color is rare.** Claude's clay shows on the send button and the logo; Codex's accent on focus and the selected thread. Everything else is neutral.

Bionic (*est.*, from its docs): a project holds sessions, one per task, and each session picks where its model runs (secure cloud, this computer, or another device). Spend stays visible. Worth taking: the model-location choice in the composer, and spend shown plainly.

## Where Warpcore differs today

- **Three ways to navigate at once:** top tabs (Chat, Docs, Tasks), a list column, and an icon rail on the right.
- **Two right-side surfaces that take turns:** the context panel (Tasks, Artifacts, Envs, Files) and the beside pane (doc, note, diff, task). Strong apps have one.
- **Projects aren't in the navigation.** There's no project list or project page (see the T1 thread on the tracker).
- **The look reads as a terminal:**
  - Mono all-caps labels with "//" everywhere: 53 overline headings and about 765 "//" strings in `apps/web/src`.
  - Zero-padded counts ("001").
  - A single 2 px radius on every shape.
  - 72 px display titles on list pages.
  - A solid violet block for the selected row.
- **The composer is text only.** No attachments, @-mentions or `/` commands, and no queue or steer while a reply runs.
- **No push and no app badge.**

## Changes Warpcore needs, ranked

Layout and navigation:
1. **One left sidebar for navigation:** Home, Search, the Board with its needs-you count, Projects (each expands to its chats and tasks), Conversations. Retire the top tabs and the icon rail.
2. **One right panel**, merging the context panel and the beside pane. Its tabs depend on where you are:
   - **In a project:** Overview (waiting tasks, what the project knows), Tasks, Files, Pull requests, Linked projects.
   - **In a chat:** Overview, Changes, Files.
   - **How it behaves:** a header button with a needs-you dot, Cmd+. to toggle, resizable from 320 to 640 px, and a full-width mode. Its open state and tab are remembered per project on the server.
3. **The project page is the project chat** in the middle, with the right panel beside it. Opens on Home; a project opens on its chat.
4. **An Overview tab:** waiting tasks first, then working, at most 4 per section, and running work always shows. Then next step, open questions, recent decisions, proposed note updates.
5. **Every task row names its project**, with a one-line recap of its newest step.

Visual (details in the design-system proposal):
6. **One sans typeface for all interface text.** Mono only for code, diffs and terminals. Sentence case for everything except small section labels.
7. **Neutral layered surfaces with hairline borders.** Shadows only on menus and dialogs.
8. **Softer shapes:** small radii on controls, larger on cards, the composer and panels, round on chips and dots.
9. **Quiet status:** a small set of states drawn with icon, color and shape. The needs-you color is kept for things that need you.
10. **Titles sized for an app, not a poster:** about 20–24 px page titles, 14–15 px body text.

Interaction:
11. **Approvals inline with number keys**, the same verbs everywhere.
12. **Collapse tool steps once a reply or task finishes**, with "Show steps".
13. **Composer:** attachments, image paste, @-mentions for notes and files, `/` commands, queue and steer.
14. **Changes tab with line comments sent back to the agent**, and `+X −Y` counts on rows.
15. **Web Push and an app badge**, for "needs you" and "done" only, and none while you're active at a desk.
16. **A "next thing that needs me" shortcut.**
17. **Side chat** (Claude Cmd+;): ask without disturbing the main thread.

## Sources

- Teardown reviews (this session's subagents): agent apps and productivity apps. Sources cite `../2026-11-21-agent-surfaces/reports/*.md`.
- Public sources:
  - [Claude Code desktop redesign](https://claude.com/blog/claude-code-desktop-redesign)
  - [Claude desktop docs](https://code.claude.com/docs/en/desktop)
  - [Cursor 3.0](https://cursor.com/changelog/3-0)
  - [Cursor 3.1](https://cursor.com/changelog/3-1)
  - [Codex app](https://openai.com/index/introducing-the-codex-app/)
  - [Codex features](https://learn.chatgpt.com/docs/features)
  - [LM Studio Bionic docs](https://lmstudio.ai/docs/bionic)
  - [Bionic launch post](https://lmstudio.ai/blog/introducing-lm-studio-bionic)
