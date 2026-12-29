# One build stage, five runtime images: `api`, `web`, `sandbox`, `artifacts` and `server` (the
# service app, warpcore-server).
# Build from the repo root:  docker build -f deploy/Dockerfile --target api .
FROM node:22-alpine AS build
WORKDIR /src
RUN corepack enable
# Where the web app frames artifacts. Baked into the bundle; compose passes it from deploy/.env.
ARG VITE_ARTIFACT_ORIGIN
ENV VITE_ARTIFACT_ORIGIN=${VITE_ARTIFACT_ORIGIN}
# Dependencies first, from the lockfile alone, so a code change reuses this layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Unicron's 1.1.0 tarballs, which the lockfile names by path. Gone once Unicron 1.1 is released.
COPY vendor ./vendor
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --prefer-offline && pnpm build

# Skill sources without Synapse: the standalone sources engine, sy-sources, from snds/synapse (public) at a
# pinned commit, the same way the service app is built below. No token: a public clone.
FROM rust:1.99-alpine@sha256:44819b27be4c97b0e4d7203bd2e02c4820f97700211b6a37fb4c246a2de59383 AS sy-sources
RUN apk add --no-cache musl-dev git build-base
# The commit is in its own file, so moving it doesn't need Sean's approval the way this file does (.github/CODEOWNERS).
# It has to be on Synapse's main, where the same approval applies. Any other commit stops the build.
COPY deploy/synapse-rev /synapse-rev
RUN git clone --filter=blob:none https://github.com/snds/synapse /src \
    && cd /src && rev="$(cat /synapse-rev)" \
    && case "$rev" in *[!0-9a-f]* | "") echo "deploy/synapse-rev isn't a commit" >&2; exit 1 ;; esac \
    && { [ "${#rev}" = 40 ] && git merge-base --is-ancestor "$rev" origin/main || { echo "$rev isn't on Synapse's main" >&2; exit 1; }; } \
    && git checkout --detach "$rev" \
    && rm -f rust-toolchain.toml \
    && cargo build --release --locked -p sy-sources \
    && cp target/release/sy-sources /sy-sources

# API: a single bundled file plus its runtime dependencies.
FROM node:22-alpine AS api
WORKDIR /app
RUN corepack enable
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
COPY --from=build /src/apps/api/package.json ./package.json
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
# Skill sources (apps/api/src/skill-sources): sy-sources on the PATH, and git for the sources it reads. SSH is for the
# server's own key to the person's workspace repo (apps/api/src/workspace-repo).
RUN apk add --no-cache git openssh-client-default openssh-keygen
COPY --from=sy-sources /sy-sources /usr/local/bin/sy-sources
# Contracts are bundled in, so drop the workspace link before installing.
RUN sed -i '/@warpcore\//d' package.json && npm install --omit=dev --no-package-lock
# The mount points of the notes volume (T2.3) and of sy-sources' device files, so new volumes start owned by node.
RUN install -d -o node -g node /var/lib/warpcore-brain /home/node/.config /home/node/.config/snds-workspace
USER node
EXPOSE 8787
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "dist/server.js"]
# The version Settings shows and compares with the newest published build (deploy/version.sh).
# Last, so a new version reuses every layer above. Empty for a build without it.
ARG WARPCORE_VERSION=""
ENV WARPCORE_VERSION=${WARPCORE_VERSION}

# Web: static files behind nginx, which also forwards /api to the API container. The config is a
# template: at start, nginx fills in WARPCORE_ARTIFACT_ORIGIN, so one published image fits any server.
FROM nginx:1.27-alpine AS web
ENV WARPCORE_ARTIFACT_ORIGIN="" NGINX_ENVSUBST_FILTER="^WARPCORE_"
COPY deploy/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
EXPOSE 8080

# The guest a sandbox boots: kernel, initramfs and root disk.
FROM alpine:3.22 AS guest
RUN apk add --no-cache linux-virt mkinitfs e2fsprogs qemu-img nodejs npm
COPY apps/sandbox/guest /guest-src
RUN sh /guest-src/build.sh /out

# Sandbox manager: starts one VM per task. Needs /dev/kvm and nothing else from the host; see compose.yaml.
FROM node:22-alpine AS sandbox
RUN apk add --no-cache qemu-system-x86_64 qemu-img e2fsprogs socat git   && install -d -o node -g node /var/lib/warpcore-sandboxes /var/lib/warpcore-advisories
WORKDIR /app
ENV NODE_ENV=production
COPY --from=guest /out /opt/guest
COPY --from=build /src/apps/sandbox/dist ./dist
USER node
EXPOSE 4200
HEALTHCHECK CMD wget -qO- http://127.0.0.1:4200/health || exit 1
CMD ["node", "dist/server.js"]

# Artifact host: one fixed page on its own origin, which runs whatever the app posts it. One file, no
# dependencies, nothing written. See apps/artifacts/server.mjs and compose.yaml.
FROM node:22-alpine AS artifacts
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY apps/artifacts/server.mjs ./server.mjs
USER node
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "server.mjs"]

# Warpcore's service app (warpcore-server): runs its updates and helper tooling. The engine is
# snds/app-updates' server-engine, built here at a pinned commit; the release key and config are
# built in (deploy/server/), so nothing on the server can change which releases it trusts. Based on
# the database's own image, so the nightly backup's pg_dump matches its server.
FROM rust:1.90-alpine@sha256:b4b54b176a74db7e5c68fdfe6029be39a02ccbcfe72b6e5a3e18e2c61b57ae26 AS service-app
RUN apk add --no-cache musl-dev git
ARG APP_UPDATES_REV=7138190a5763491b5c4bf0cebbd31e4d4dcb3d17
RUN git clone --filter=blob:none https://github.com/snds/app-updates /src \
    && cd /src && git checkout --detach "$APP_UPDATES_REV" \
    && rm -f rust-toolchain.toml \
    && cargo build --release --locked -p snds-server-engine \
    && cp target/release/service-app /service-app

FROM postgres:17-alpine@sha256:266d3c257594e195b309ae9d1805e54c788f1d7b375f56bf6c367aac6c917e7b AS server
# docker's CLI, for the first install only (setup.sh), through the service app's socket proxy.
RUN apk add --no-cache docker-cli ca-certificates
COPY --from=service-app /service-app /usr/local/bin/service-app
COPY deploy/backup /backup
# The notes volume's mount point (T2.3), owned like the API's (node, uid 1000): if this app mounts a new
# warpcore_brain first, the volume still starts owned by the API's user.
RUN install -d -o 1000 -g 1000 /brain
COPY deploy/server/app.toml deploy/server/setup.sh deploy/server/release.pub /etc/service-app/
RUN service-app check-config --config /etc/service-app/app.toml
# The backups read Warpcore's database as `warpcore`, with the password from libpq's own file (mode 600),
# written by setup.sh or by the move over, never a template field.
ENV SERVICE_APP_DATA=/data BACKUP_DIR=/backups PGHOST=db PGUSER=warpcore PGDATABASE=warpcore PGPASSFILE=/data/pgpass
EXPOSE 7490
HEALTHCHECK CMD service-app healthcheck || exit 1
ENTRYPOINT ["service-app"]
CMD ["serve", "--config", "/etc/service-app/app.toml"]
ARG WARPCORE_VERSION=""
LABEL org.opencontainers.image.version=${WARPCORE_VERSION}
