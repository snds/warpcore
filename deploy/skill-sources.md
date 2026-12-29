# Skill sources

Warpcore lists the skills a workspace adopted from its sources, and adds or removes them, through the **sources engine** (Synapse's skill sources design). It never writes the workspace itself: every change comes back as a proposal, and the person applies it.

| Where Warpcore runs | Engine | Workspace |
|---|---|---|
| Beside Synapse, as the same user | Synapse's service (`SY_SERVICE_SOCKET`, found on its own) | Synapse's |
| Anywhere else (Unraid, Docker, a computer without Synapse) | the bundled `sy-sources` | Warpcore's own: `WARPCORE_BRAIN_DIR/workspace`, made on first use |

- **The server image** builds `sy-sources` from snds/synapse at a pinned commit (`deploy/synapse-rev`, a public clone with no token; it must be on Synapse's `main`) and puts it on the API's PATH, with git.
- **Its data** (proposals, cache) goes in `WARPCORE_BRAIN_DIR/.sy-sources` on Linux, so proposals outlive a new container.
- **Its device files** (copies of integrations' parts, near-miss answers, corrections) go in the `device` volume, for the same reason. The backups leave it out.
- **`SY_SOURCES_BIN`** names another `sy-sources`; `off` turns the standalone engine off.
- **No new tokens.** Git uses the machine's own git and credential helper. Public sources need nothing.

## API

All under `/api/skill-sources`, for the server's owners only.

| Call | What it does |
|---|---|
| `GET /` | the engine (`synapse`, `standalone` or null), the sources, and every adopted item with its state (active, parked, archived, deleted) |
| `POST /add {source, item}` | the adopt gate, then a proposal. When the gate asks the person about something (a hook, an MCP server, a script) or stops, there's no proposal: `consent` and `blocked` say why. Warpcore never consents for the person. |
| `POST /remove {source, item}` | parks the item (off, no update checks, files kept), as a proposal |
| `POST /proposals/:id/apply`, `/undo` | the person's yes on an ask card, and taking it back |

To bump the engine, put a newer Synapse `main` commit in `deploy/synapse-rev`.
