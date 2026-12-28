# The server's copy of the workspace repo

A Warpcore server can follow the GitHub repo its owner keeps their workspace in. It fetches every five minutes, so
integrations added on a computer are on the server too. Turned on in Settings › Connectors › Workspace repo.

## It only reads

- The server makes its own SSH key for that one repo. GitHub holds the public half as a read-only deploy key.
- The private half is sealed with `SOURCES_KEY` in the database, and on disk only while git runs.
- GitHub's host key is pinned. Git runs with no hooks and none of the machine's settings.
- The desktop app adds the key with that computer's own GitHub sign-in, which never goes to the server. On a
  server's own page, the person adds it on GitHub.

GitHub can't limit a key to some of a repo's files, and computers run code from this repo. So the server never pushes.

## Changes made on the server

They stay on the server, as commits on top of GitHub's version.

- `sources.lock` is joined record by record (`merge-lock.ts`). Changed two ways, the stricter choice wins: remove,
  quarantine, keep, update. Anything else changed two ways is GitHub's.
- Any other file changed on both sides is GitHub's.
- The first connect keeps what the server's folder already had, and leaves the old folder beside it as
  `workspace.before`.
- Disconnecting forgets the key. The files stay, and integrations go on working.

## A computer goes first

A `sources.lock` that a computer has and never committed would be replaced on its next pull, without a word. So the
desktop app won't connect until that file is in the repo.

Code: `apps/api/src/workspace-repo/`. It needs `SOURCES_KEY` and a workspace folder.
