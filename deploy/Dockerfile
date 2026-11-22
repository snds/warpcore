# One build stage, four runtime images: `api`, `web`, `sandbox` and `artifacts`.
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

# API: a single bundled file plus its runtime dependencies.
FROM node:22-alpine AS api
WORKDIR /app
RUN corepack enable
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
COPY --from=build /src/apps/api/package.json ./package.json
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
# Contracts are bundled in, so drop the workspace link before installing.
RUN sed -i '/@warpcore\//d' package.json && npm install --omit=dev --no-package-lock
# T2.3: the notes volume's mount point, so a new volume starts owned by node.
RUN install -d -o node -g node /var/lib/warpcore-brain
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
