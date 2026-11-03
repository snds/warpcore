# Warpcore

Warpcore is the web surface for Synapse. It gives one place to chat with local and frontier
models, edit live documents, and run coding tasks, from a phone, an iPad, a Mac, or the
Windows desktop. It runs on Unraid and is reached through a Cloudflare Tunnel behind
Cloudflare Access.

Status: **W0 — skeleton.** The shell lays out its four screen sizes and the API checks the
Cloudflare Access sign-in token. Chat, documents, and tasks arrive in W1–W7.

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
WARPCORE_DEV_NO_AUTH=1 pnpm --filter @warpcore/api dev   # API on 127.0.0.1:8787
pnpm --filter @warpcore/web dev                           # app on http://localhost:5190
```

`WARPCORE_DEV_NO_AUTH=1` skips the Access check and is refused unless the API listens on
loopback only.

`pnpm check` runs typecheck, tests, and build — the same steps as CI.

## Deploy on Unraid

1. In Cloudflare Zero Trust, create a self-hosted Access application for the Warpcore
   hostname. Note the team name and the Application Audience (AUD) tag.
2. Copy `deploy/.env.example` to `deploy/.env` and fill it in.
3. `docker compose -f deploy/compose.yaml up -d --build`
4. Point the Cloudflare Tunnel's public hostname at `http://<unraid-ip>:8090`.

## Design system

UI comes from Unicron (`@unicron/ui`, `@unicron/tokens`), installed from its GitHub release
tarballs. To bump it, change the two tarball URLs in `apps/web/package.json` and the
`overrides` entry in `pnpm-workspace.yaml`. App-only aliases live in
`apps/web/src/app-extension.css`; anything reusable belongs upstream in Unicron.

## Planning

Plans, decisions, and progress live in Sean's workspace (`07-projects/32-warpcore`) and the
Warpcore Build Tracker. Work items are tracked in Linear (project Warpcore).
