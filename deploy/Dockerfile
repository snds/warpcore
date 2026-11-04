# One build stage, two runtime images: `api` and `web`.
# Build from the repo root:  docker build -f deploy/Dockerfile --target api .
FROM node:22-alpine AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

# API: a single bundled file plus its runtime dependencies.
FROM node:22-alpine AS api
WORKDIR /app
RUN corepack enable
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
COPY --from=build /src/apps/api/package.json ./package.json
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
# Contracts are bundled in, so drop the workspace link before installing.
RUN sed -i '/@warpcore\/contracts/d' package.json && npm install --omit=dev --no-package-lock
USER node
EXPOSE 8787
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "dist/server.js"]

# Web: static files behind nginx, which also forwards /api to the API container.
FROM nginx:1.27-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
