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

## The restart helper's protocol

`apps/api/src/updates/helper.ts` is Warpcore's own client for the helper, in TypeScript. It follows protocol `/1` of [snds/app-updates](https://github.com/snds/app-updates) `host-helper/src/protocol.rs`. Last checked against commit `2a2a63f`, the first with several images per stack (`expect_digests`), which Warpcore needs. Check it again whenever the helper on the server moves to a newer build.

## Turn it on (Sean)

Once, in GitHub and `deploy/.env`:

1. **snds/warpcore → Settings → Secrets → Actions:** `RELEASES_TOKEN`, a fine-grained token with Contents: write on snds/releases only. Without it, images publish and latest.json doesn't.
2. **deploy/.env:** `WARPCORE_OWNERS=<your sign-in email>`.

Then on Unraid, as root. The helper's own install is in [snds/app-updates](https://github.com/snds/app-updates/blob/main/host-helper/README.md) (steps 1 and 3); these are Warpcore's parts.

3. **Pull this checkout and run the command above once,** so the server runs the published image names and mounts its backups for Settings.
4. **The registry sign-in, for the helper only.** A classic token with `read:packages` only. It goes into the helper's own Docker config, never into git, `deploy/.env` or the browser:

   ```sh
   mkdir -p /mnt/user/appdata/host-helper/docker && chmod 700 /mnt/user/appdata/host-helper/docker
   docker run --rm -i -e DOCKER_CONFIG=/docker -v /mnt/user/appdata/host-helper/docker:/docker --entrypoint docker ghcr.io/snds/app-updates-host-helper:main login ghcr.io -u <github user> --password-stdin
   ```

   Paste the token, then Enter and Ctrl-D.
5. **The helper's `compose.yaml`** (`/mnt/user/appdata/host-helper`), under `host-helper:`, add:

   ```yaml
       environment:
         DOCKER_CONFIG: /docker          # the sign-in from step 4
       volumes:
         - /mnt/user/appdata/host-helper/docker:/docker
         - /mnt/user/appdata/warpcore/src:/mnt/user/appdata/warpcore/src:ro
       networks:
         - warpcore
   ```

   and under the file's `networks:`:

   ```yaml
     warpcore:
       name: host-helper-warpcore
       internal: true
   ```

6. **Warpcore's allow-list block and key.** Add [`host-helper/allow-list.toml`](host-helper/allow-list.toml) to the helper's list. The helper's example list already has a `[stack.warpcore]` block: replace it with ours, which adds `project = "warpcore"` (the folder is `deploy`, the project isn't). The first command appends ours only when there's none. keygen writes the helper's copy of the key and adds `HOST_HELPER_STACK` and `HOST_HELPER_KEY` to `deploy/.env`. Then check the list and start the helper:

   ```sh
   grep -q '^\[stack\.warpcore\]' /mnt/user/appdata/host-helper/config/allow-list.toml && echo 'Replace the [stack.warpcore] block by hand' || cat /mnt/user/appdata/warpcore/src/deploy/host-helper/allow-list.toml >> /mnt/user/appdata/host-helper/config/allow-list.toml
   docker run --rm -v /mnt/user/appdata/host-helper/config:/config -v /mnt/user/appdata/warpcore/src/deploy:/stack ghcr.io/snds/app-updates-host-helper:main keygen --stack warpcore --keys /config/keys --env-file /stack/.env
   docker run --rm -v /mnt/user/appdata/host-helper/config:/config:ro ghcr.io/snds/app-updates-host-helper:main check --config /config/allow-list.toml
   cd /mnt/user/appdata/host-helper && docker compose up -d
   ```

7. **The API on the helper's network:**

   ```sh
   cd /mnt/user/appdata/warpcore/src/deploy && cp host-helper/compose.override.yaml compose.override.yaml && docker compose up -d api
   ```

Settings → Updates now shows **Restart server**, and **Update** for the next build. To turn it off: delete `deploy/compose.override.yaml` and `docker compose up -d api`.

## The warpcore-server channel (Synapse's update helper)

Synapse's home-server container can update Warpcore too (Synapse `docs/model/server-updates.md`). It reads a second channel, `warpcore-server` on snds/releases, in Tauri's `latest.json` form: one `server-<web|api|sandbox>` entry per image, pinned by digest and signed with Warpcore's server release key. The relay has only the public half, built in.

- **CI:** `publish.sh` writes it last, with `deploy/release/server-channel.sh`, from the same digests as `warpcore-main`, so it only moves forward. Without the `WARPCORE_SERVER_KEY` secret, the run's summary says it wasn't published. A wrong `WARPCORE_SERVER_KEY_PASSWORD` fails the run before any image is pushed.
- **The key:** `tauri signer generate -w ~/.tauri/warpcore-server.key`. The private half goes in the password manager and in the `WARPCORE_SERVER_KEY` secret (and `WARPCORE_SERVER_KEY_PASSWORD`, if it has one). The `.pub` file goes into Synapse's `relay/keys/warpcore-server.pub`.
- **Labels:** `compose.yaml` labels web, api and sandbox `org.snds.update.app=warpcore` and `org.snds.update.service=<name>`. The helper touches only those. `artifacts` isn't published, so it isn't labelled. `org.snds.update.version` comes from `WARPCORE_VERSION` in the up command; without it the helper reads the version as 0.0.0 and offers any release.
- **By hand:** a test release (a newer one, or one meant to fail) is the same script with other images or versions; upload its file as `latest.json` to `warpcore-server` with `gh release upload --clobber`. Put the CI one back after.
- **Private images:** the relay pulls them with its own registry sign-in (a classic token with `read:packages` only, in the relay's "Registry user" and "Registry token" settings; Synapse #233). Without it, its pulls fail and nothing changes.
- **One updater at a time.** The restart helper above and Synapse's helper both swap these containers. Use one of them on a server.
