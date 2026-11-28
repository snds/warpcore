# A2UI catalog: which Unicron parts an agent may use

Status: **proposal, for Sean's OK.** It's landscape review pick 5. Nothing renders A2UI yet.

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

## Questions for Sean

1. Is the catalog right? Add or remove parts. The smaller it is, the more a local model gets right.
2. Should the same catalog serve Synapse's ask cards? The rule says yes, since the apps align on one set of parts.
3. Does a surface get a frame of its own (a List Card style edge), or sit flush in the message like text?
