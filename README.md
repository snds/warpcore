# Warpcore

Warpcore is a coordinator for coding agents. It works on its own, and works best alongside
Synapse ([D15](DECISIONS.md#d15)). It gives one place to chat with local and frontier
models, edit live documents, and run coding tasks, from a phone, an iPad, a Mac, or the
Windows desktop. It runs on Unraid and is reached through a Cloudflare Tunnel behind
Cloudflare Access.

Status: **building.** Chat, live documents, tasks in sandboxes, projects, Home, Automations and the
desktop shell are on `main`. Which phases are finished, and what's left, is in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), the source of truth; how a person moves through the
app is in [APP_FLOW.md](APP_FLOW.md). Design records for the workspace design harness are in
[`design/`](design/).

## Layout

| Path | What it is |
|---|---|
| `apps/web` | React 19 + Vite app, built with the Unicron design system |
| `apps/api` | Hono API on Node 22; every route except `/api/health` needs an Access token |
| `packages/contracts` | Shared request and response shapes (zod) |
| `deploy/` | Dockerfile, nginx config, and the Unraid compose file |

## Run it locally

Needs Node 22 and pnpm 10 (`corepack enable`).

```sh
pnpm install
export DATABASE_URL=postgres://warpcore:warpcore@127.0.0.1:5432/warpcore   # any local Postgres 17
WARPCORE_DEV_NO_AUTH=1 pnpm --filter @warpcore/api dev   # API on 127.0.0.1:8787
pnpm --filter @warpcore/web dev                           # app on http://localhost:5190
```

`WARPCORE_DEV_NO_AUTH=1` skips the Access check and is refused unless the API listens on
loopback only. The API brings the database schema up to date when it starts. After changing
`apps/api/src/db/schema.ts`, run `pnpm --filter @warpcore/api db:generate` and commit the migration.
Tests run against an in-process Postgres (PGlite), so they need no database.

`pnpm check` runs the same steps as CI: typecheck, token lint, the theme's contrast (Unicron's `unicron-contrast`), tests, build, the DSA ratchet,
and axe. axe drives the Chrome already on the machine (Edge on Windows) and downloads nothing;
set `A11Y_BROWSER` to use another Playwright channel.

### Performance budgets

`apps/web/perf-budgets.json` holds them, just above what was measured; CI fails past any of them.

- **Bundle** (gzipped KB): what the first load fetches, the largest lazy chunk, and all JS. `pnpm perf:bundle`, in `pnpm check`.
- **Phone** (ms): first paint, largest paint, blocking time, ready to type, and the slowest tap or keypress (as INP counts it), on a mid-range phone: slow 4G, and each runner's CPU slowed until it runs a fixed benchmark as fast as the reference phone, so every runner is the same phone and no budget is scaled. `e2e/perf.e2e.ts`, in CI only.

The stylesheet is Unicron's lean entry (`apps/web/src/unicron.css`): classes only for the Unicron modules the app
imports. It is generated: after importing a Unicron part the app didn't use before, run
`node apps/web/scripts/unicron-modules.mjs write`, or `pnpm test` fails and says so.

Budgets only tighten. To lower them to today's figures, run `node apps/web/scripts/perf-budget.mjs tighten [perf.json]` (the `perf` artifact from a CI run). To raise one, add a `Perf-budget-raised: <why>` line to the commit message, or CI refuses it.

### Screenshots

`pnpm shots` builds the app and takes a picture of every main screen, at 1440 × 900 and 390 × 844, in light and dark:
100 pictures in about a minute. Take them before and after a change to how the app looks, and look. Nothing is
compared, and `pnpm check` doesn't run it. Never on Windows, as with the browser tests.

- They go to `apps/web/test-results/screens`, which the next browser-test run clears. `pnpm shots --out <folder>` keeps them.
- `pnpm shots -g tasks` takes only the screens with "tasks" in their name. `--sizes phone` takes one size
  (`phone`, `desktop`, or `medium` and `short` for the screens that ask for them).
- `pnpm shots --sean` takes the pictures for Sean instead: twice the pixel density, named
  `<drawn|undrawn>/<area>--<screen>__<phone|desktop>__<graphite|stone>.png`, in `SHOTS_SEAN_OUT` or `--out`
  (one of the two is needed: without either it stops and says so).
  Never at medium width; at 844 × 390 (`__short__`) only for a screen that asks. Screens marked `after-merge` wait
  for `--after-merge`, which whoever merges the lanes passes.
- Each area's screens are in `apps/web/e2e/shots/scenes/`. What they show comes from `e2e/shots/world/`, which
  stands in for the API: each area's data and calls in its own file.
- The browser tests and the pictures serve the app on port 5191 and its artifact host on 5192. Set
  `WARPCORE_E2E_PORT` to move both (the host is always one port up), so two checkouts can run at once. Build
  and test with the same value: a build made with it set looks for its artifact host there.

## Deploy on Unraid

Unraid has no `docker compose` by default. Install the Compose Manager Plus plugin from the
Apps tab to get it.

1. In Cloudflare Zero Trust, create a self-hosted Access application for the Warpcore
   hostname. Note the team name and the Application Audience (AUD) tag.
2. Clone the repo to `/mnt/user/appdata/warpcore/src`. `/root` is wiped at boot, so keep the
   deploy key under `/mnt/user/appdata/warpcore/` and point git at it with `core.sshCommand`.
   If GitHub's port 22 is blocked, clone from `ssh://git@ssh.github.com:443/snds/warpcore.git`.
3. Copy `deploy/.env.example` to `deploy/.env`, fill it in, and `chmod 600` it.
   `CF_ACCESS_TEAM` is only the part before `.cloudflareaccess.com`.
4. `docker compose -f deploy/warpcore.yaml up -d --build`
5. Point the Cloudflare Tunnel's public hostname at `http://172.17.0.1:8090`, Docker's bridge
   gateway. This needs `cloudflared` on Docker's default network. The app isn't published on the
   LAN, so a LAN address won't work here.

Backups, restores and the restore drill: [deploy/backup/README.md](deploy/backup/README.md).

Artifacts run on a hostname of their own, outside Access. The steps are in
[deploy/artifacts-hostname.md](deploy/artifacts-hostname.md); until they're done, the `artifacts`
container stays off and replies show HTML as code only.

To update, run `git pull` in the clone and repeat step 4. To restart the stack, run
`docker compose -f deploy/warpcore.yaml restart`; the Docker tab restarts one container at a time.

## Model gateway

LiteLLM runs on Unraid as its own stack and sends requests to Ollama on the desktop, with Claude as
the fallback. Both machines are on Tailscale. Ollama listens only on the desktop's Tailscale address,
and the gateway publishes no port. A small nginx proxy limits connecting to the desktop to 3 seconds,
so an alias falls back quickly when the desktop is off. `litellm.yaml` and `caps.json` are generated
from the workspace's `model-gateway.json`.

On the desktop, install Tailscale and Ollama, pull the models, then run
`deploy/desktop/install-startup.ps1` yourself, in place of Ollama's tray app. It adds a scheduled
task that starts `start-ollama.ps1` at login and checks every 5 minutes that it's still there. That
script restarts the server if it stops, and records each start and stop in
`%LOCALAPPDATA%\Ollama\warpcore-supervisor.log`. To stop or restart it, use `restart-ollama.ps1`. A
server started directly from an agent's or a tool's shell dies when that session ends.

The app is behind Cloudflare Access, but iOS fetches a home-screen icon without a sign-in, so
`apple-touch-icon.png`, `favicon.png` and `icons/*` need an Access application with a Bypass policy.
Without it, iOS draws a letter as the icon. iOS never updates an installed icon: delete it and add
the app again.

On the server:

1. Copy `deploy/gateway/.env.example` to `deploy/gateway/.env`, fill it in, and `chmod 600` it.
2. `docker compose -f deploy/gateway/compose.yaml up -d`
3. `sh deploy/gateway/issue-keys.sh` stores one key per alias in `deploy/.env`. Each key can call
   only its alias, up to that alias's daily cap, and a team holds the overall daily cap. Budgets
   reset at midnight UTC.

A cloud account for open models is optional, and connected in the app's settings. When the desktop
can't answer, an alias tries a connected provider, then Claude. The key is checked with the provider,
then stored encrypted in the gateway's database with `LITELLM_SALT_KEY`, which must never change.
`apps/provider-admin` holds the master key so the API doesn't have to, and can only connect or
remove the providers in `deploy/gateway/providers.json`. Set `PROVIDER_ADMIN_TOKEN` to the same value
in `deploy/.env` and `deploy/gateway/.env`.

## Design system

UI comes from Unicron (`@unicron/ui`, `@unicron/tokens`), installed from its GitHub release
tarballs. To bump it, change the two tarball URLs in `apps/web/package.json` and the
`overrides` entry in `pnpm-workspace.yaml`. App-only aliases live in
`apps/web/src/app-extension.css`; anything reusable belongs upstream in Unicron.

## Planning

Plans, decisions, and progress live in Sean's workspace (`07-projects/32-warpcore`) and the
Warpcore Build Tracker. Work items are tracked in Linear (project Warpcore).
