# Example: a Markdown folder as your own brain

A folder of Markdown notes, such as an Obsidian vault, served as the brain Warpcore's server calls ([docs/brain/your-own.md](../../docs/brain/your-own.md)). One file, no dependencies, Node 22 or later.

```sh
BRAIN_DIR=/path/to/notes BRAIN_TOKEN=$(openssl rand -hex 24) node server.mjs
```

| Setting | Default | What |
|---|---|---|
| `BRAIN_DIR` | | The notes folder |
| `BRAIN_TOKEN` | | 32 or more random characters, the same as Warpcore's `WARPCORE_OWN_BRAIN_TOKEN` |
| `BRAIN_PORT` | `7600` | |
| `BRAIN_HOST` | `0.0.0.0` | |
| `BRAIN_READ_ONLY` | | `1`: Warpcore reads and cites, and never changes a note |
| `BRAIN_PER_PERSON` | | `1`: a folder per person who signs in to Warpcore, instead of one shared set of notes |

## Where notes go

- `workspace/`: the person's own notes, outside any project.
- One folder per project, named like the project's folder in Warpcore.
- `.warpcore-brain.json`: the service's own record of proposals and versions. Back it up with the notes.

## Making it yours

Change the four helpers marked `STORAGE` in `server.mjs` to read and write another system. The search in `context` is a plain word match; swap in your own. Only the answers' shape matters to Warpcore.

It handles one call at a time well. Two changes at the same moment can race on `.warpcore-brain.json`, which is fine for one person and worth a lock for more.

Warpcore's tests run the full brain contract against this file (`apps/api/src/brain/remote.test.ts`).
