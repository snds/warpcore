# On-screen text to reword

Written by the workspace's `product-text-check.py --all --list`. Do not edit it by hand: fix the text, then write it again.
Nothing here blocks a change. A line is checked when its text is next edited.

## Is it needed?

Supporting text that may only repeat what the screen already shows.

| Supporting text | Sits with | Its job | Without it | What the check says |
|---|---|---|---|---|
| Check your connection and try again. | Automations couldn't be loaded. | None named |  | Look: The button already says 'Try again'. |
| Reminders and other small jobs that run on a schedule show here. | Nothing scheduled yet | None named |  | Look: 'show here' describes the screen. Would the reader miss it? |
| Say what to ask, and when. It runs in {…}. The first run waits for your OK, since it spends money and may change a repo. | Edit automation | None named |  | Look: 'Say what' says what the control already shows. Would the reader miss it? |
| Say what to do, and when. It runs in {…}. The first run waits for your OK, since it spends money and may change a repo. | Edit automation | None named |  | Look: 'Say what' says what the control already shows. Would the reader miss it? |
| Say what to remind you of, and when. It runs in {…}. The first run waits for your OK, since it spends money and may change a repo. | Edit automation | None named |  | Look: 'Say what' says what the control already shows. Would the reader miss it? |
| Fill this in to send. | Choose one {…} | None named |  | Look: 3 of 4 controls in Ask are explained. Clearer labels may need less. |
| Pick one to send. | p | None named |  | Look: 3 of 4 controls in Ask are explained. Clearer labels may need less. |
| Check your connection, then try again. | This couldn't be loaded | None named |  | Look: The button already says 'Try again'. |
| What you typed here will be lost. | Discard changes? | None named |  | Look: 'Discard' already says that the changes go. |
| Edits show here once they're saved. | No changes yet | None named |  | Look: 'show here' describes the screen. Would the reader miss it? |
| The new name isn't saved. | Discard changes? | None named |  | Look: 'Discard' already says that the changes go. |
| Try another filter. | Nothing here matches | None named |  | Look: 'Try another' says what the control already shows. Would the reader miss it? |
| Pick a doc to see it here. | Nothing open | None named |  | Look: 'Pick a doc to' says what the control already shows. Would the reader miss it?<br>Look: 'to see it here' describes the screen. Would the reader miss it? |
| Pick what to bring in. {…} keeps its own copy. | Import from {…} | None named |  | Look: 'Pick what' says what the control already shows. Would the reader miss it? |
| What you and your agents keep about this work shows here. | No notes yet | None named |  | Look: 'shows here' describes the screen. Would the reader miss it? |
| New ones show here. | You're all caught up | None named |  | Look: 'show here' describes the screen. Would the reader miss it? |
| Where this project's memory, handoff and artifacts live. Separate from its repos. | p | None named |  | Look: 'Where this' describes the screen. Would the reader miss it?<br>Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| A project folder in your Synapse workspace | Workspace project | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| Connect Synapse to use it | Workspace project | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| Any folder on a computer you paired | Folder | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| Warpcore keeps it on the server until Synapse is connected | Warpcore default | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| You picked this folder. | Saved in | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| Synapse owns this folder. Warpcore reads it and saves artifacts into it. | p | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| Warpcore reads this folder before each chat here and saves artifacts into it. | p | None named |  | Look: 4 of 5 controls in ProjectContextSection are explained. Clearer labels may need less. |
| Work projects only use models and connectors allowed for work. A project keeps its kind. | Kind | None named |  | Look: 3 of 5 controls in ProjectSettingsPage are explained. Clearer labels may need less. |
| Archives its chats and hides it. Its artifacts stay in the Library. | Make inactive | None named |  | Look: 3 of 5 controls in ProjectSettingsPage are explained. Clearer labels may need less. |
| Removes its chats, tasks, docs, artifacts and automations for good. | Delete project | None named |  | Look: 3 of 5 controls in ProjectSettingsPage are explained. Clearer labels may need less. |
| Finished chats and tasks show here. | Nothing done yet | None named |  | Look: 'show here' describes the screen. Would the reader miss it? |
| Chats and tasks in this project show here. | Nothing done yet | None named |  | Look: 'show here' describes the screen. Would the reader miss it? |
| {…} couldn't be searched. Check your connection and try again. | Banner.body | None named |  | Look: The button already says 'Try again'. |
| Try fewer or different words. | Nothing matches | None named |  | Look: 'Try fewer' says what the control already shows. Would the reader miss it? |
| What you typed here isn't kept. | Discard changes? | None named |  | Look: 'Discard' already says that the changes go. |
| Pick where answers should come from. | Add a provider | None named |  | Look: 'Pick where' says what the control already shows. Would the reader miss it? |
| How Warpcore looks and behaves on this device. | General | None named |  | Look: 'How Warpcore looks' describes the screen. Would the reader miss it? |
| Sign in to your server for the same projects and chats | Already on your phone? | None named |  | Look: The button already says 'Sign in'. |
| Try again, or report a problem. | Warpcore's own server didn't answer. | None named |  | Look: The button already says 'Try again'. |
| Warpcore runs here, with nothing else to install. | Set up on this computer | None named |  | Look: 3 of 3 controls in Welcome are explained. Clearer labels may need less. |
| Not in this version yet. | Set up on this computer | None named |  | Look: 3 of 3 controls in Welcome are explained. Clearer labels may need less. |
| One you or your team already run, like a home server. | Connect to a Warpcore server | None named |  | Look: 3 of 3 controls in Welcome are explained. Clearer labels may need less. |
| You sign in there next. | Server address | None named |  | Look: 3 of 3 controls in Welcome are explained. Clearer labels may need less. |
| Tasks you start in this project show here. | Nothing here yet | None named |  | Look: 'show here' describes the screen. Would the reader miss it? |
| Pick a task to see it here. | Nothing open | None named |  | Look: 'Pick a task to' says what the control already shows. Would the reader miss it?<br>Look: 'to see it here' describes the screen. Would the reader miss it? |

## Is it worded well?

70 of 1741 sentences.

| Text | Where | What the check says |
|---|---|---|
| It runs in {…}. | apps/web/src/automations/new-automation.tsx:290 | Look: 'It' points at something this text never names. |
| It stops running. What its runs made stays. | apps/web/src/automations/new-automation.tsx:328 | Look: 'It' points at something this text never names. |
| It's the last one in its thread, so the thread goes too, on every device. | apps/web/src/canvas/comments-dock.tsx:181 | Look: 'It' points at something this text never names. |
| It will be gone for good, on every device. | apps/web/src/canvas/comments-dock.tsx:181 | Look: 'It' points at something this text never names. |
| It's no longer waiting. | apps/web/src/chat/app-ask.tsx:32 | Look: 'It' points at something this text never names. |
| What it sends | apps/web/src/chat/app-ask.tsx:41 | Look: 'What it' points at something this text never names. |
| Its cost | apps/web/src/chat/chat-docks.tsx:202 | Look: 'Its' points at something this text never names. |
| What it read | apps/web/src/chat/context-panel/about-tab.tsx:78 | Look: 'What it' points at something this text never names. |
| Put it back | apps/web/src/chat/context-panel/changes-tab.tsx:337 | Look: 'Put it' points at something this text never names. |
| Leave it out | apps/web/src/chat/context-panel/changes-tab.tsx:337 | Look: 'Leave it' points at something this text never names. |
| Open it | apps/web/src/chat/continue-chip.tsx:67 | Look: 'Open it' points at something this text never names. |
| It may have been deleted on another device. | apps/web/src/chat/conversation.tsx:1022 | Look: 'It' points at something this text never names. |
| Tokens | apps/web/src/chat/message-bubble.tsx:62 | **Fix:** 'Tokens' is a word the makers use. Say what it means for the reader. |
| It may have been deleted, on this device or another. | apps/web/src/docs/doc-reader.tsx:213 | Look: 'It' points at something this text never names. |
| It opens like an app, without the browser bar, and can tell you when something needs you. | apps/web/src/home/on-this-phone.tsx:49 | Look: 'It' points at something this text never names. |
| Got it | apps/web/src/home/on-this-phone.tsx:59 | Look: 'Got it' points at something this text never names. |
| They weren't all added | apps/web/src/home/workspace-offer.tsx:94 | Look: 'They' points at something this text never names. |
| Download it from the email | apps/web/src/imports/export-help.tsx:36 | Look: 'Download it' points at something this text never names. |
| Leave it in Downloads. The link lasts a day. | apps/web/src/imports/export-help.tsx:36 | Look: 'Leave it' points at something this text never names. |
| It's the .zip, as it came. | apps/web/src/imports/export-help.tsx:37 | Look: 'It' points at something this text never names. |
| Its chats | apps/web/src/imports/history-dialog.tsx:26 | Look: 'Its' points at something this text never names. |
| It's too late to undo that. | apps/web/src/imports/history-dialog.tsx:64 | Look: 'It' points at something this text never names. |
| Show its chats | apps/web/src/imports/history-dialog.tsx:112 | Look: 'Show its' points at something this text never names. |
| They go to All chats | apps/web/src/imports/pick-dialog.tsx:171 | Look: 'They' points at something this text never names. |
| Select it to write one. | apps/web/src/notes/note-text.tsx:93 | Look: 'Select it' points at something this text never names. |
| Where it stands | apps/web/src/notes/notes-page.tsx:43 | Look: 'Where it' points at something this text never names. |
| It's on Home. | apps/web/src/notifications/actions.ts:116 | Look: 'It' points at something this text never names. |
| Add it | apps/web/src/projects/about-project.tsx:74 | Look: 'Add it' points at something this text never names. |
| What it knows | apps/web/src/projects/about-project.tsx:124 | Look: 'What it' points at something this text never names. |
| Use it | apps/web/src/projects/context-ask.tsx:57 | Look: 'Use it' points at something this text never names. |
| Its chats, tasks, docs and automations will be gone for good. Make inactive keeps them instead. | apps/web/src/projects/project-mark.tsx:189 | Look: 'Its' points at something this text never names. |
| Stop it | apps/web/src/projects/project-mark.tsx:215 | Look: 'Stop it' points at something this text never names. |
| Its name, its look and its kind. | apps/web/src/projects/project-settings.tsx:66 | Look: 'Its' points at something this text never names. |
| Where its tasks work, and its folder. | apps/web/src/projects/project-settings.tsx:74 | Look: 'Where its' points at something this text never names. |
| Where its memory, handoff and artifacts live. | apps/web/src/projects/project-settings.tsx:78 | Look: 'Where its' points at something this text never names. |
| What it tells you about. | apps/web/src/projects/project-settings.tsx:86 | Look: 'What it' points at something this text never names. |
| Make it inactive, or delete it for good. | apps/web/src/projects/project-settings.tsx:94 | Look: 'Make it' points at something this text never names. |
| Archives its chats and hides it. Its artifacts stay in the Library. | apps/web/src/projects/project-settings.tsx:419 | Look: 'Archives its' points at something this text never names. |
| Removes its chats, tasks, docs, artifacts and automations for good. | apps/web/src/projects/project-settings.tsx:430 | Look: 'Removes its' points at something this text never names. |
| Add it only if you trust who runs it. | apps/web/src/settings/connected-apps.tsx:168 | Look: 'Add it' points at something this text never names. |
| It gets | apps/web/src/settings/connected-apps.tsx:170 | Look: 'It' points at something this text never names. |
| It wasn't added | apps/web/src/settings/connected-apps.tsx:173 | Look: 'It' points at something this text never names. |
| Open it again | apps/web/src/settings/connected-apps.tsx:215 | Look: 'Open it' points at something this text never names. |
| Its key is dropped and can't be shown again. Connect it again with a key. | apps/web/src/settings/models/provider-detail.tsx:387 | Look: 'Its' points at something this text never names. |
| Its key goes too. | apps/web/src/settings/models/provider-detail.tsx:407 | Look: 'Its' points at something this text never names. |
| Its key goes too. You can add it back later. | apps/web/src/settings/models/provider-detail.tsx:407 | Look: 'Its' points at something this text never names. |
| Type its web address, like warpcore.example.com. | apps/web/src/settings/your-server.tsx:11 | Look: 'Type its' points at something this text never names. |
| They couldn't be reached, so the key wasn't saved. Check your connection and try again. | apps/web/src/setup/models.tsx:25 | Look: 'They' points at something this text never names. |
| It didn't start. Open {…} yourself, then come back. | apps/web/src/setup/models.tsx:214 | Look: 'It' points at something this text never names. |
| It couldn't be installed. Check your connection. | apps/web/src/setup/models.tsx:338 | Look: 'It' points at something this text never names. |
| Its sign-in ended | apps/web/src/setup/models.tsx:342 | Look: 'Its' points at something this text never names. |
| Its page was closed before it finished. | apps/web/src/setup/models.tsx:396 | Look: 'Its' points at something this text never names. |
| It may have moved. Pick it again, or choose another. | apps/web/src/setup/workspace.tsx:160 | Look: 'It' points at something this text never names. |
| Workspace context: {…} {…}, about {…} tokens. Show what's in it | apps/web/src/tasks/context-chip.tsx:27 | **Fix:** 'tokens' is a word the makers use. Say what it means for the reader. |
| \~{…} tokens | apps/web/src/tasks/context-chip.tsx:49 | **Fix:** 'tokens' is a word the makers use. Say what it means for the reader. |
| tokens | apps/web/src/tasks/context-chip.tsx:72 | **Fix:** 'tokens' is a word the makers use. Say what it means for the reader. |
| It's already here. | apps/web/src/tasks/repo-picker.tsx:132 | Look: 'It' points at something this text never names. |
| It ends before it runs. This can't be undone. | apps/web/src/tasks/task-cancel.tsx:28 | Look: 'It' points at something this text never names. |
| Its steps and changes go with it. This can't be undone. | apps/web/src/tasks/task-cancel.tsx:66 | Look: 'Its' points at something this text never names. |
| How it runs | apps/web/src/tasks/task-plan.tsx:151 | Look: 'How it' points at something this text never names. |
| On it. I'm working in a copy of | apps/web/src/tasks/work-card.tsx:144 | Look: 'On it' points at something this text never names. |
| Connect it in Settings, Connectors, to see your workspace here. | apps/web/src/workspace/glance.tsx:152 | Look: 'Connect it' points at something this text never names. |
| Its drafts stay there. A chat here can draft its own. | apps/web/src/workspace/item-offer.tsx:23 | Look: 'Its' points at something this text never names. |
| It needs your answer or OK. | packages/contracts/src/glossary.ts:25 | Look: 'It' points at something this text never names. |
| It's running. | packages/contracts/src/glossary.ts:26 | Look: 'It' points at something this text never names. |
| It's waiting on something that isn't you. | packages/contracts/src/glossary.ts:27 | Look: 'It' points at something this text never names. |
| It's approved, and its changes are being added. | packages/contracts/src/glossary.ts:29 | Look: 'It' points at something this text never names. |
| Start it when it looks right | packages/contracts/src/states.ts:103 | Look: 'Start it' points at something this text never names. |
| It stopped without saying what it did | packages/contracts/src/states.ts:128 | Look: 'It' points at something this text never names. |
| It stopped on an error | packages/contracts/src/states.ts:131 | Look: 'It' points at something this text never names. |
