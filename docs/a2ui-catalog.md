# A2UI catalog: which Unicron parts an agent may use

Status: **approved by Sean, 2026-11-28.** It's landscape review pick 5. The first surface, the ask form, is built and off until `WARPCORE_ASK_FORMS=1`.

## What this is

A2UI (Google, open, v0.9.1, pre-1.0) lets an agent describe a small interface, such as a form, a choice card or a
table, as JSON. It can only use components from a **catalog** the app publishes. The app draws them with its own
parts. For Warpcore and Synapse, the catalog is a slice of Unicron, so anything an agent builds looks and behaves
like the rest of the app, in both themes, with Unicron's states and accessibility.

AG-UI is the stream that carries it. Warpcore's reply stream can now be read as AG-UI
(`/api/sessions/:id/replies/:replyId/events?format=ag-ui`, in `apps/api/src/sessions/ag-ui.ts`). Warpcore's own
app still reads its own events.

## The rule

An agent picks **components and their semantic options**. It never sets a color, a size, spacing, a font or an
icon outside Unicron's set. Every visual decision stays a token decision. An option the catalog doesn't name is
dropped, never guessed.

## Proposed catalog, v0

| Job | Unicron part | What the agent may set |
|---|---|---|
| Ask for a choice | Ask Row | question, 2 to 4 options, one recommended |
| Ask for words | Text Field, Textarea | label, hint, required, placeholder |
| Ask to pick | Radio Group, Select, Checkbox | label, options, default |
| Ask yes or no | Toggle Row | label, hint, default |
| Act | Button, Button Group | label, `primary` or `secondary`, the action it sends back |
| Show a list | List Row (inside a List Card) | title, meta, trailing badge |
| Show facts | Meta List, Metric | label and value pairs; a metric's value, unit and change |
| Show a table | Table | columns, rows (text only) |
| Show state | Badge, Count Badge, Status Orb | text, and one of Unicron's severity or state names |
| Say something | Banner, Empty | text, `info` or `warning` |
| Show work | Code Block, Diff Block, File Chip | language, text, file path |
| Group | Section Header, Separator, Steps | title, step names and which is current |

**Left out on purpose:** Dialog, Sheet, Popover, menus, navigation (Sidebar, Tab Bar, Top Tabs), the Composer and
the app frame. An agent's surface sits inside a message and can't take over the screen. **Also left out:** Swipe
Row and anything else that only works by gesture, since an agent's surface has to work by keyboard.

## Where it shows first

One surface: **the ask form**. When a chat's model needs details (a task's repo and branch, a reminder's time), it
sends a small A2UI form, drawn as Text Fields, a Select and an Ask Row inside the message. The person fills it and
presses the primary Button, and the answers go back to the model as the tool's result. It's off behind a setting
until it has been tried.

## What's built: the ask form

- **The parts:** the catalog's form slice. Text Field (one line, or several), Select, Radio Group, Checkbox,
  Toggle Row and Ask Row, with one primary Button to send. The shape and its checks are in
  `packages/contracts/src/ask-form.ts`. Unknown keys are stripped. A field the catalog doesn't know is dropped.
  So is a default that isn't one of its options.
- **The tool:** `ask_form` (`apps/api/src/sessions/ask-form-tool.ts`). Chat offers it only when the server sets
  `WARPCORE_ASK_FORMS=1`. The form is kept on the reply's message, so it is drawn again after a reload or restart.
- **The answer:** the person's next message, in plain words ("Answers to “Task details”:" and one line per
  field). Nothing waits on the server, so a reply never hangs on a person. Every model can read it, and so can
  anything that reads the chat later. The proposal had the answers go back as the tool's result. This is the
  simpler version of the same idea.
- **The look:** a framed card in the reply (answer 3 below). While it's the chat's last word, it's open. Once
  anything follows, it shrinks to its title and an Answered badge, and the answers are the message under it.
- **The wire format:** a flat list of fields, not A2UI's adjacency-list messages. Local models write a flat
  list right far more often. A translation to A2UI messages can be added when something outside Warpcore
  needs it.

## The three questions

Sean approved the proposal on 2026-11-28 ("Proposal looks good") without answering these one by one. These are the answers taken, and he can change any of them.

1. **The catalog:** as proposed.
2. **Synapse:** yes, Synapse's ask cards use the same catalog. That's not built there yet.
3. **Frame:** a surface gets a frame of its own (the List Card edge). It holds controls, so it reads as
   something to act on rather than as text.
