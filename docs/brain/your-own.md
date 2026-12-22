# Your own brain

Warpcore gets its context (notes, memory, decisions) from a "brain". It ships with a lightweight one, works with Synapse, and can use your own system instead ([D20](../../DECISIONS.md#d20)). Your system plugs in as a small web service that Warpcore's server calls.

The calls are also an OpenAPI 3.1 document, [`openapi.json`](openapi.json), generated from the same schemas Warpcore checks every answer against. Most languages can make a server stub from it.

Start from the example: [`examples/brain-folder/`](../../examples/brain-folder/) serves a folder of Markdown notes, such as an Obsidian vault. Copy it and change its four storage helpers to put another system behind the same calls.

## Turn it on

Run your service where Warpcore's server can reach it. Then set these for the API container (`deploy/.env`) and restart it:

| Setting | What |
|---|---|
| `WARPCORE_OWN_BRAIN_URL` | The service's address, such as `http://my-notes:7600` |
| `WARPCORE_OWN_BRAIN_TOKEN` | A random token of 32 characters or more, the same one the service checks |

With both set, everyone on the server uses your service instead of the lightweight brain. Set neither to go back.

## Prove it works

Run your service against an **empty scratch folder**, because the full check writes test notes. Then:

```sh
BRAIN_TOKEN=<token> pnpm --filter @warpcore/api exec tsx scripts/brain-check.ts http://localhost:7600
```

It runs the same contract every Warpcore brain passes. A read-only service gets the read checks instead, on the notes it already has.

## The calls

Every call is `POST <url>/v1/<call>` with a JSON body and `Authorization: Bearer <token>`. Answer `200` with the JSON below. The exact schemas are in [`packages/contracts/src/brain-wire.ts`](../../packages/contracts/src/brain-wire.ts).

`GET <url>/v1/about` comes first: `{ "name": "My notes", "version": 1, "writes": true }`.

Every body carries:

- `person`: who is asking, as an opaque id (a hash, never an email). Keep each person's notes apart, or ignore it if one person uses the service.
- `projectId`: the project, or `null` for the person's own notes outside any project.
- `projectFolder`: the project's folder name, when it has one, so you can keep each project in a folder.

| Call | Body (besides the above) | Answer |
|---|---|---|
| `context` | `question`, optional `items`, `limit` | `{ sources: Citation[], asOf }` |
| `notes` | | `{ notes: Note[] }` |
| `nameItem` | `path` | `{ itemId }` |
| `resolve` | `itemId` | `{ note: Note \| null }` |
| `links` (optional) | `itemId` | `{ links: Link[] }` |
| `backlinks` (optional) | `itemId` | `{ backlinks: Backlink[] }` |
| `suggest` (optional) | `prefix` | `{ suggestions: Suggestion[] }`, best first |
| `propose` | `path`, `after` | `{ proposal: Proposal }` |
| `rename` (optional) | `itemId`, `path` | `{ proposal: Proposal }`, waiting |
| `proposals` | | `{ proposals: Proposal[] }`, newest first |
| `apply` | `proposalId` | `{ note: Note }` |
| `undo` | `proposalId` | `{ note: Note \| null }` |

- **Note:** `itemId`, `projectId`, `kind` (`note`, `memory`, `decision`, `rule`, `skill` or `baton`), `path`, `text`, `version`, `hash`, and `changedAt` (ISO time, optional: with it, the note can show under "Recently changed" on Home).
- **Citation:** `itemId`, `projectId`, `path`, `lines: { from, to }`, `text`, `hash`. Cite only from the scope asked for.
- **Proposal:** `id`, `itemId` (null for a new note), `projectId`, `path`, `before`, `after`, `diff`, `state` (`waiting`, `applied` or `undone`), `createdAt`. A rename adds `from`, the path it moves from, and `also`, the other notes it changes (`itemId`, `path`, `before`, `after`, `diff`).

### Links between notes

Notes link to each other with `[[name]]`. You don't have to do anything for this: Warpcore works the links out from your `notes` answer. If your system already indexes links, say `"links": true` in `/v1/about` and answer the three optional calls yourself.

- **Link:** `target`, `heading`, `block`, `alias`, `embed`, `line`, and `to`, the notes the name fits: one is where it goes, several is ambiguous, none is broken. Never pick for the person.
- **Backlink:** `itemId`, `projectId`, `path`, `line`, `text` (the line that links).
- **Suggestion:** `itemId`, `projectId`, `path`, `name`, `alias` (the other name that matched, or null), and `link`, what goes between the brackets.

The rules are in [`note-links.ts`](../../packages/contracts/src/note-links.ts): a path first, then a file's name, a `SKILL.md`'s folder name, or a frontmatter alias.

### Renaming a note

Say `"rename": true` in `/v1/about` if your system can move a note and rewrite every link to it. Leave it out and Warpcore doesn't offer to rename. The rules are in [`note-rename.ts`](../../packages/contracts/src/note-rename.ts): each link keeps its own style, the note keeps its `itemId`, `apply` moves the note and changes the others together, and `undo` puts all of them back.

## The rules your service keeps

- **Ids hold still.** The same note always gets the same `itemId`, and two notes never share one. `resolve` finds a note by its id, or answers `null` once it's gone.
- **Hashes change with the text.** Warpcore marks a citation stale when the note's `hash` no longer matches.
- **Nothing changes until it's applied.** `apply` steps the note's `version` by one. `undo` puts back the exact text from before.
- **No lost edits.** If the note changed after a proposal was made, `apply` refuses with `changed`.

## Refusing

Answer a 4xx with `{ "error": { "code": "<code>" } }`:

| Code | When |
|---|---|
| `not_found` | No such note or proposal |
| `bad_path` | A path that isn't a plain `.md` name |
| `not_waiting` | The proposal was already applied or undone |
| `changed` | The note changed after the proposal was made |
| `taken` | Another note already has the name a rename asked for |
| `read_only` | A change, on a service that doesn't take them |

## Read-only is fine

A service that answers only `context`, `notes`, `nameItem` and `resolve` works. Say `"writes": false` in `/v1/about`, and answer the other four with `409 read_only`. Warpcore reads and cites your notes, and hides Accept and Undo.

## What Warpcore does with your answers

- **It checks every answer.** One that doesn't match the schema, a 5xx, or no answer within 10 seconds shows as "your notes system didn't answer". It's never used as is.
- **It drops anything out of scope.** A source or note from another project than the one asked for is dropped, even if your service sends it.
- **It sends only what's needed.** Your service gets the person's opaque id, the project's id and folder, and the call. It never gets the person's email or the token of anything else.
