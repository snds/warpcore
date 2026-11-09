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
  click[Update to version] --> tasks{task holding a VM?}
  tasks -- yes --> wait[named, wait]
  tasks -- no --> helper[restart helper]
  helper --> pull[pull 3 images · check digests] --> backup["before: backup.sh once"]
  backup -- fails --> stop[nothing changes]
  backup --> recreate[recreate web · api · sandbox] --> selftest[after: sandbox self-test]
  selftest --> settings[Settings: result + backup name]
```

- **With the restart helper:** **Update to {version}** and **Reload server**. Both wait for tasks holding a VM (paused ones too) and name them. While an update runs, no new task starts; the page follows the helper's steps through the restart and loads the new build. Settings keeps the last updates, each with the backup taken before it: to go back, `restore.sh` that backup and update to the older version.
- **Without it, or when the build needs hands (`byHand`):** the command to paste:

  ```sh
  cd /mnt/user/appdata/warpcore/src && git pull && WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/compose.yaml up -d --build
  ```

  Without `WARPCORE_VERSION` at build time, Settings says the build has no version to compare.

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

Settings → Updates now shows **Reload server**, and **Update to {version}** for the next build. To turn it off: delete `deploy/compose.override.yaml` and `docker compose up -d api`.
