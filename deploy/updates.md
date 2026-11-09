# Updates (D12)

```mermaid
flowchart LR
  push[push to main] --> ci{CI passes}
  ci --> imgs["ghcr.io/snds/warpcore-{web,api,sandbox}<br/>:version and :main"]
  imgs --> feed["latest.json<br/>snds/releases · warpcore-main"]
  feed -. every 6 h / on demand .-> api[API check]
  api --> ui[Settings → Updates<br/>owners only]
```

## What CI publishes

- **Images**, only after `check` and `backup` pass on `main`: `ghcr.io/snds/warpcore-<web|api|sandbox>:<version>`, then `:main` on the same digests. Private, like the repo.
- **Version:** `deploy/version.sh`: `package.json`'s x.y.z, then `-main.<commit time, UTC>`.
- **latest.json**, last, on the rolling `warpcore-main` pre-release in snds/releases: version, commit, each image's digest, `byHand`, and `byHandAt` (the newest build with a by-hand change). A build older than the published one isn't published.
- **By hand** means files no image carries changed: `deploy/` (but not the Dockerfile, `nginx.conf`, docs or `release/`), `apps/provider-admin`, `apps/ollama-repair`, `apps/artifacts`.
- **Minutes:** layers come from the Actions cache, and an image whose inputs were built before (`:inputs-<hash>`) is only retagged. Old versions are pruned (web 10, api 20, sandbox 6).

## What the server does

- `compose.yaml` names the published images and keeps `build:`. `up -d --build` builds this checkout under those names, as before.
- The API checks the feed at start and every 6 hours (Settings switch, on by default), and on **Check for updates**. It sends nothing about the server.
- Settings → Updates shows to `WARPCORE_OWNERS` only. A newer build shows the command to paste:

  ```sh
  cd /mnt/user/appdata/warpcore/src && git pull && WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/compose.yaml up -d --build
  ```

  Without `WARPCORE_VERSION` at build time, Settings says the build has no version to compare.
- **Next (D12 step 4):** the restart helper's one-click Update. The API reports `install.kind`; Settings shows the button when it's `helper`.

## Setup

1. **snds/warpcore → Settings → Secrets → Actions:** `RELEASES_TOKEN`, a fine-grained token with Contents: write on snds/releases only. Without it, images publish and latest.json doesn't.
2. **deploy/.env:** `WARPCORE_OWNERS=<your sign-in email>`.
3. **For the helper later:** a classic token with `read:packages` only, used once on Unraid as the helper's Docker login. Never in git, `deploy/.env` or the browser.
