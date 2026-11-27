# Outside agent router: a trial

A trial of HarnessRouter Community Edition (Apache-2.0, `harnessrouter/harnessrouter`), to see what it would
add: about 30 agent CLIs behind one API. Nothing in Warpcore calls it yet. The trial answers whether it's worth
an engine adapter.

## Why it is fenced off

It runs each agent session as an OS user inside one container. Warpcore gives each task its own VM sandbox.
So the trial gets less trust:

- **Off by default.** It starts only when `COMPOSE_PROFILES` includes `router-trial`.
- **Its own network.** It has no route to the API, the database, the sandboxes or the gateway.
- **No Warpcore secrets.** Its console holds its own provider key. Use a key made for the trial, with a low
  spend limit, never the gateway's own keys.
- **Loopback only.** The console listens on `127.0.0.1:8093` on the server. It isn't in the tunnel or behind
  Cloudflare Access. Reach it with an SSH tunnel.
- **Pinned.** `ROUTER_TRIAL_IMAGE` must name a version tag or a digest. There's no `latest`.
- **Limits.** 4 GB of memory and 512 processes. It doesn't restart on its own.

## Turn it on (needs Sean's OK, on Unraid)

1. In `deploy/.env`, set:
   - `ROUTER_TRIAL_IMAGE=harnessrouter/harnessrouter:<version>`
   - `ROUTER_TRIAL_USER` and `ROUTER_TRIAL_PASSWORD`
   - add `router-trial` to `COMPOSE_PROFILES`
2. Run `docker compose -f deploy/warpcore.yaml up -d router-trial`.
3. Open the console through an SSH tunnel to port 8093. Add a trial provider key there.

## Turn it off

Run `docker compose -f deploy/warpcore.yaml stop router-trial` and take `router-trial` out of
`COMPOSE_PROFILES`. To remove what it stored, delete `router-trial/` under the Warpcore data folder.

## Words

Don't call Warpcore "UHP-compatible": UHP is the project's trademark. Say "works with HarnessRouter" if it ever
does.
