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

- **Images**, only after `check` and `backup` pass on `main`: `ghcr.io/snds/warpcore-<web|api|sandbox|artifacts|server>:<version>`, then `:main` on the same digests. Private, like the repo. `server` is the service app ([below](#the-service-app-warpcore-server)).
- **Version:** `deploy/version.sh`: `package.json`'s x.y.z, then `-main.<commit time, UTC>`.
- **latest.json**, last, on the rolling `warpcore-main` pre-release in snds/releases: version, commit, each image's digest, `byHand`, and `byHandAt` (the newest build with a by-hand change). A build older than the published one isn't published.
- **By hand** means files no image carries changed: `deploy/` (but not the Dockerfile, `nginx.conf`, docs, `release/`, `server/`, `backup/` or `archive/`), `apps/provider-admin`, `apps/ollama-repair`. The compose files and templates count: they're the containers' own settings, which an update never changes.
- **Minutes:** layers come from the Actions cache, and an image whose inputs were built before (`:inputs-<hash>`) is only retagged. Old versions are pruned (web 10, api 20, sandbox 6, artifacts 10, server 10).
- **The warpcore-server channel**, signed, for the service app ([below](#the-warpcore-server-channel)).

## Updates on the server itself

How Sean's server updates (D29). `deploy/host/update.sh` runs on Unraid every minute, outside any container, so nothing reachable from outside holds Docker. It builds from the checkout, so it needs no sign-in to the registry, and it takes changes to `warpcore.yaml` and the gateway too: **by hand** below doesn't apply to it.

```mermaid
flowchart LR
  feed["latest.json: ready<br/>(every check passed)"] -. every 5 min .-> up[update.sh]
  ui[Settings → Updates] -- asks, through a folder --> up
  up --> build[build, Warpcore still runs] --> free{work running?}
  free -- yes --> wait[wait] --> free
  free -- no --> bk[backup] --> swap[swap] --> ok{healthy?}
  ok -- yes --> done[new version]
  ok -- no --> back[version before]
```

- **Ready** is `warpcore-main`'s `latest.json`, which CI writes only after every check passes on that commit of `main`. The script takes the commit from it, and refuses one that isn't on `main` or isn't ahead of this server.
- **When it goes in:** by itself when no work is running, unless Settings says **When I choose** or a window.
- **A change to the database** (`apps/api/drizzle`) never goes in by itself. It waits for **Update now**, and isn't followed by **Roll back**: an older version may not read the newer database.
- **A version that doesn't start** is swapped back for the images and files kept from before, the tray says so, and it isn't tried again by itself. The database isn't put back: the backup's name is under **Recent**, for `restore.sh`.
- **Anything that fails sooner** (a build, a missing setting, the backup, no room) changes nothing.
- **A server restart part way** is picked up on the next look.

**Set it up,** once, in the Unraid terminal. It installs the newest ready version, keeps the schedule on `/boot`, and ends with DONE or FAILED. It's safe to run again:

```sh
cd /mnt/user/appdata/warpcore/src && git fetch origin main && git show origin/main:deploy/host/update.sh > /tmp/update.sh && bash /tmp/update.sh setup
```

**Turn it off** in Settings with **When I choose**. To remove it: delete `/boot/config/plugins/dynamix/warpcore-updates.cron` and run `update_cron`.

| Where | What |
|---|---|
| `updater/status/status` | Where it stands, written by the script, read-only to the API |
| `updater/requests/` | `request`, `policy` and `free`, written by the API. The script matches each value against a fixed pattern |
| `updater/update.log` | What it did |

Never `--remove-orphans` on this server: `warpcore-backup-1` looks like one, and it's the backup. The service app below is the other way to update, for a server that pulls images; never run both.

## What the server does

With the service app, see [The service app](#the-service-app-warpcore-server). Without it (a server not moved over yet), as before:

- `warpcore.yaml` (formerly `compose.yaml`) names the published images and keeps `build:`. `up -d --build` builds this checkout under those names.
- The API checks the feed at start and every 6 hours (Settings switch, on by default), and on **Check for updates**. It sends nothing about the server.
- Settings → Updates shows to `WARPCORE_OWNERS` only.

```mermaid
flowchart LR
  click[Update] --> tasks{task holding a VM?}
  tasks -- yes --> wait[named, wait]
  tasks -- no --> helper[restart helper]
  helper --> pull[pull 3 images · check digests] --> backup["before: backup.sh once"]
  backup -- fails --> stop[nothing changes]
  backup --> recreate[recreate web · api · sandbox] --> selftest[after: sandbox self-test]
  selftest --> settings[Settings: result + backup name]
```

### Settings → Updates, state by state

One button, in one place, follows the state. The line beside it says where things stand.

| State | Line | Button |
|---|---|---|
| Not checked, or a check failed | Not checked yet · the reason it failed | **Check for updates** |
| Checking | Checking… (spinner) | **Check for updates**, busy |
| Up to date | Up to date | **Check for updates** |
| Newer build, helper can install it | Update ready · {version} | **Update** (primary) |
| Newer build, no helper | Update ready · {version}, then "Needs one-time server setup" and a link here | **Check for updates** |
| Newer build that needs hands (`byHand`) | Update ready · {version}, then "This update needs a step on the server" and a link here | **Check for updates** |
| Updating | Updating · {step} (spinner) | **Update**, busy |

The API says which of the last two it is: `install.reason` is `no-helper` or `by-hand`. In both, the command is behind **Show the command**, wrapped so it reads whole on a phone, with a copy button. It's never the main thing on screen.

- **With the restart helper:** **Update** and **Restart server**. Both wait for tasks holding a VM (paused ones too) and name them. While an update runs, no new task starts; the page follows the helper's steps through the restart and loads the new build. Settings keeps the last updates, each with the backup taken before it: to go back, `restore.sh` that backup and update to the older version. **Restart server** shows only with the helper.
- **Without it:** set the helper up once ([Turn it on](#turn-it-on-sean), steps 4 to 7). Until then, the command under **Show the command** updates the server:

  ```sh
  cd /mnt/user/appdata/warpcore/src && git pull && WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/compose.yaml up -d --build
  ```

  Without `WARPCORE_VERSION` at build time, Settings says the build has no version to compare.

### When an update needs a step on the server

Some builds change files no image carries (see **By hand** above), so the checkout on the server has to be pulled too. The helper only swaps images, so it can't take these, even when it's set up. Run the command above on the server, as root. It pulls the checkout and rebuilds. Tasks holding a VM aren't waited for here: let them finish first.

## What an open page does

A server update changes what the server sends. A page already open keeps running the old front end until it reloads. So every open page watches for a new one, owner or not.

```mermaid
flowchart LR
  build[vite build] --> stamp["build.json + a meta tag<br/>the same name in both"]
  stamp --> page[open page reads /build.json]
  page -- same name --> none[nothing]
  page -- another name --> ready[New version ready · Reload]
  ready -- quiet moment, nothing to lose --> reload[reloads by itself, once]
```

- **The name** is a hash of the page and the built files' names (`apps/web/vite.config.ts`). It changes when the front end changes, and only then. A release that only touched the API asks nobody to reload.
- **When it looks:** at load, when the tab comes back into view, when the connection returns, every 15 minutes in view, and when a lazy file fails to load (`apps/web/src/shell/build-watch.ts`).
- **An answer it can't read** (a sign-in page, an error) means "can't tell". It never means "new".
- **It reloads by itself** only when all of these hold: the tab was out of view for a minute, or nobody typed, clicked, touched or scrolled for five; `canReloadNow()` says nothing would be lost (`apps/web/src/shell/can-reload.ts`); it hasn't already reloaded for that build; **Update automatically** is on. Otherwise it keeps offering **Reload**.
- **Nothing would be lost** means: no reply being written, nothing being sent, no message waiting to send, no draft that failed to save, nobody typing, no dialog open, no doc open for editing, not on Settings or Spend.
- **A lazy file that's gone** (the old build's files leave with the deploy): the page reloads as soon as nothing would be lost, without waiting for the quiet moment. It has nothing left to disturb.
- **The server never caches the answer:** `build.json`, `index.html` and `sw.js` are `no-cache` (`deploy/nginx.conf`); hashed files are kept for a year. The service worker never answers `build.json` or `/api/` (`apps/web/e2e/offline.e2e.ts`).

## The service app (warpcore-server)

Warpcore ships one service app of its own, `warpcore-server`. It runs Warpcore's updates and helper tooling, and nothing of any other product's. Its engine is [snds/app-updates](https://github.com/snds/app-updates) `server-engine` ([the design](https://github.com/snds/app-updates/blob/main/docs/self-hosting-service-apps.md)). It is built into the `server` stage of `deploy/Dockerfile`, with `deploy/server/` (its config, setup and the release key's public half) and `deploy/backup/`.

```mermaid
flowchart LR
  ch["warpcore-server channel<br/>signed latest.json"] -. every 6 h .-> sa[service app]
  sa -- pull by digest, ahead of time --> imgs[images on the server]
  ui[Settings → Updates] -- Restart to update / automatic --> sa
  sa --> wait{task holding a VM?} -- no --> bk[backup] --> swap[swap web · api · sandbox · artifacts] --> st[sandbox self-test]
  st -- fails --> rb[every service back]
```

- **Ahead of time:** a newer signed release's images are pulled by digest as soon as a check sees it. Nothing that runs is touched. Settings says **{version} downloaded, ready to install**.
- **When it goes in, the owner's choice** (Settings → Updates → Install updates):
  - **When I choose:** the default. The update goes in when you press **Restart to update**.
  - **Automatically, overnight:** inside a time window, server time.
  - **Automatically, when nothing would be lost.**

  Either automatic choice waits until no task holds a VM. A release that needs a step by hand never goes in by itself, and neither does one whose by-hand flag isn't signed.
- **Each update:**
  1. It waits for tasks holding a VM, and names them.
  2. It holds new tasks.
  3. It takes a backup (`backup.sh once`). If the backup fails, nothing changes.
  4. It swaps each container. The old one is kept, stopped, as `<name>-previous`.
  5. It waits for each new container to be healthy.
  6. It runs the sandbox self-test in a one-off copy of the new sandbox.

  Any failure puts every service back by itself. **Roll back** goes back to the kept version on request. The list of recent updates names the backup taken before each one.
- **The nightly backup** runs in the service app now (the same `backup.sh`, same folder, read-only on the database). The `backup` container is gone.
- **The API** shows its status to `WARPCORE_OWNERS`, through `SERVICE_APP_URL` and the shared `SERVICE_APP_TOKEN`. The service app calls back on the API's internal port (8788), which nginx never forwards: which tasks hold a VM, and hold new ones.
- **Docker** is reached only through its own socket proxy, and only Warpcore's labelled containers are touched. On the proxy:
  - Allowed: container, image and network calls.
  - Refused: volumes, info, build, secrets and starting an exec.
  - Its port is never published.
  - Only the service app shares its network.

## Install

- **Unraid** (`deploy/unraid/`):
  1. Once, in the terminal: `docker network create warpcore-docker`.
  2. Install `warpcore-docker-proxy.xml`.
  3. Install `warpcore-server.xml`. Its registry token field is masked. That is the only secret you type: the service app makes its token and the database password itself, in its data folder, mode 600.
- **Compose:** `deploy/compose.yaml` holds the same two containers. On a server with no Warpcore yet, the service app brings up the rest by itself (`deploy/server/setup.sh`), on the newest signed release, by digest.

## Moving a server over

For a server that ran the old `deploy/compose.yaml` (now `deploy/warpcore.yaml`). Run it as root, in order. Each step says what to check.

1. **Back up, and note the name:**

   ```sh
   cd /mnt/user/appdata/warpcore/src/deploy && docker compose -f warpcore.yaml exec backup sh /backup/backup.sh once && ls -1 ../../backups | tail -1
   ```

2. **Only one updater:**
   - There is no restart-helper container (`docker ps -a --filter name=host-helper`).
   - Synapse's relay has `SY_RELAY_UPDATES=0`.
3. **The service app's secrets, from this server's own `.env`.** They're written file to file, never printed:
   - its token;
   - the database password, in libpq's password file;
   - the same token in `.env`, for the API.

   ```sh
   cd /mnt/user/appdata/warpcore && mkdir -p server && chmod 700 server && (umask 077; . src/deploy/.env; printf 'db:5432:warpcore:warpcore:%s\n' "$POSTGRES_PASSWORD" > server/pgpass; [ -s server/token ] || head -c 48 /dev/urandom | od -An -tx1 | tr -d ' \n' > server/token) && grep -q '^SERVICE_APP_TOKEN=' src/deploy/.env || (umask 077; printf 'SERVICE_APP_TOKEN=%s\n' "$(cat server/token)" >> src/deploy/.env)
   ```

4. **Label Warpcore's containers,** on the images they already run. This recreates web, api and sandbox once and removes the old `backup` container:

   ```sh
   cd /mnt/user/appdata/warpcore/src && git pull && docker compose -f deploy/warpcore.yaml up -d --no-build --remove-orphans
   ```

5. **Install the two templates** (see [Install](#install)). Then join the service app to Warpcore's network:

   ```sh
   docker network connect warpcore_default warpcore-server
   ```

6. **Check:**
   - The site works through the tunnel.
   - `docker logs warpcore-server` shows no errors.
   - Settings → Updates shows the service app.
   - The sandbox self-test passes: `docker compose -f deploy/warpcore.yaml run --rm --no-deps -T sandbox node dist/selftest.js`.

To undo it: stop and remove the two templates' containers, then `docker compose -f deploy/warpcore.yaml up -d`. The containers and data are the same ones.

After the move, don't `up -d` `warpcore.yaml` to update: the service app swaps those containers by digest, and two updaters at once is never safe. Use it only for a step a release says needs hands.

## The warpcore-server channel

Warpcore's service app reads one channel, `warpcore-server` on snds/releases. It is a Tauri-style `latest.json`:

- One `server-<service>` entry per image (`web`, `api`, `sandbox`, `artifacts`, `server`), pinned by digest, each signed over its `sy-server-release/1` statement.
- `byHand` and `byHandAt`, signed over `sy-server-release-meta/1`.

It is signed with Warpcore's server release key. The server has only the public half, built into the image (`deploy/server/release.pub`).

- **CI:** `publish.sh` writes it last, with `deploy/release/server-channel.sh`, from the same digests as `warpcore-main`, so it only moves forward. Without the `WARPCORE_SERVER_KEY` secret, the run's summary says it wasn't published. A wrong `WARPCORE_SERVER_KEY_PASSWORD` fails the run before any image is pushed. `warpcore-main` is retired after this release: the API stops reading it, and CI stops writing it once every server has moved.
- **The key:** `tauri signer generate -w ~/.tauri/warpcore-server.key`. The private half is in the password manager and in the `WARPCORE_SERVER_KEY` secret (plus `WARPCORE_SERVER_KEY_PASSWORD`, if it has one). Only the `.pub` text goes in repos.
- **By hand (X15e):** a test release, newer or meant to fail, comes from the same script with other images or versions:

  ```sh
  TAURI="npx --yes @tauri-apps/cli@2.12.3" BY_HAND=0 sh deploy/release/server-channel.sh VERSION PUB_DATE out.json web=… api=… sandbox=… server=…
  ```

  The key comes from the password manager into `TAURI_SIGNING_PRIVATE_KEY`, never echoed. Save the published `latest.json` first, upload yours with `gh release upload warpcore-server out.json#latest.json --clobber`, and put the saved one back after.
- **Private images:** the service app pulls with the template's registry sign-in. It sends it only with pulls from ghcr.io.

## Archived: the restart helper

Warpcore's install of the D12 restart helper (snds/app-updates `host-helper`) is in `deploy/archive/host-helper/`, kept for reference. The service app does its job now. Its client (`apps/api/src/updates/helper.ts`) still serves a server that hasn't moved yet.
