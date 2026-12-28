#!/bin/sh
# Warpcore's first install, run by its service app when no Warpcore container is on the server yet
# (snds/app-updates server-engine, `[setup]` in app.toml). It brings up db, api, sandbox and web (and
# artifacts, once its hostname is set) from the newest signed release's images, by digest
# (SETUP_IMAGE_*), with the same limits deploy/warpcore.yaml sets.
#
# Through the service app's socket proxy, which allows only container, image and network calls. So it
# uses `docker run`, not compose: Docker makes a named volume itself when a container names it, and
# compose would ask the volume API, which the proxy refuses.
#
# It refuses to run beside an older Warpcore that isn't labelled yet: move that one over instead
# (deploy/updates.md, "Moving a server over").
set -eu
: "${SETUP_IMAGE_WEB:?}" "${SETUP_IMAGE_API:?}" "${SETUP_IMAGE_SANDBOX:?}" "${SETUP_VERSION:?}"
: "${CF_ACCESS_TEAM:?set Cloudflare Access team in the template}" "${CF_ACCESS_AUD:?set Cloudflare Access audience in the template}"
# Made by the service app at its first start; never typed or copied.
token=$(cat /data/token)
[ "${#token}" -ge 32 ] || { echo "the service app's token isn't there yet" >&2; exit 1; }
export DOCKER_HOST=tcp://docker-proxy:2375
data=${WARPCORE_DATA:-/mnt/user/appdata/warpcore}
secrets=/data/setup.env
log() { printf '{"setup":"%s"}\n' "$1"; }

if [ -n "$(docker ps -aq --filter label=com.docker.compose.project=warpcore)" ]; then
  log "a Warpcore from the old compose file is here; move it over instead of installing a second one"
  exit 1
fi

# The registry sign-in, for these pulls only, in a folder that lives only as long as this run.
DOCKER_CONFIG=$(mktemp -d /tmp/docker.XXXXXX)
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
if [ -n "${SERVICE_APP_REGISTRY_USER:-}" ] && [ -n "${SERVICE_APP_REGISTRY_TOKEN:-}" ]; then
  auth=$(printf '%s:%s' "$SERVICE_APP_REGISTRY_USER" "$SERVICE_APP_REGISTRY_TOKEN" | base64 | tr -d '\n')
  umask 077
  printf '{"auths":{"ghcr.io":{"auth":"%s"}}}\n' "$auth" > "$DOCKER_CONFIG/config.json"
fi

# The database password, made once, in libpq's own password file (mode 600), which the backups read too.
if [ ! -s /data/pgpass ]; then
  umask 077
  printf 'db:5432:warpcore:warpcore:%s\n' "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" > /data/pgpass
fi
PGPASSWORD=$(cut -d: -f5- /data/pgpass)

# The sandbox's token and the sources key, made once and kept with the service app's data (mode 600).
if [ ! -s "$secrets" ]; then
  umask 077
  {
    echo "SANDBOX_TOKEN=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    echo "SOURCES_KEY=$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
  } > "$secrets"
fi
# shellcheck disable=SC1090
. "$secrets"

net() { docker network inspect "$1" > /dev/null 2>&1 || docker network create "$@" > /dev/null; }
net warpcore_default
net warpcore_sandboxes
net warpcore_artifacts
labels() { printf -- '--label org.snds.update.app=warpcore --label org.snds.update.service=%s --label org.snds.update.version=%s' "$1" "$SETUP_VERSION"; }
started() { docker inspect "$1" > /dev/null 2>&1; }

if ! started warpcore-db-1; then
  docker run -d --name warpcore-db-1 --network warpcore_default --network-alias db --restart always \
    -e POSTGRES_USER=warpcore -e POSTGRES_DB=warpcore -e POSTGRES_PASSWORD="$PGPASSWORD" \
    -v "$data/postgres:/var/lib/postgresql/data" \
    --health-cmd 'pg_isready -U warpcore' --health-interval 10s \
    postgres:17-alpine@sha256:266d3c257594e195b309ae9d1805e54c788f1d7b375f56bf6c367aac6c917e7b > /dev/null
fi
for _ in $(seq 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' warpcore-db-1)" = healthy ] && break
  sleep 2
done

if ! started warpcore-sandbox-1; then
  # shellcheck disable=SC2046
  docker run -d --name warpcore-sandbox-1 --network warpcore_sandboxes --network-alias sandbox --restart always $(labels sandbox) \
    -e SANDBOX_TOKEN="$SANDBOX_TOKEN" -e SANDBOX_MAX_RUNNING=4 -e SANDBOX_MIN_RELEASE_AGE_HOURS=48 -e GATEWAY_URL=http://gateway:4000 \
    --device /dev/kvm --group-add "${KVM_GID:-100}" --cap-drop ALL --security-opt no-new-privileges:true --read-only --init \
    --tmpfs /tmp:size=256m -v warpcore_sandbox-disks:/var/lib/warpcore-sandboxes -v warpcore_sandbox-advisories:/var/lib/warpcore-advisories \
    --memory 12g --cpus 8 --pids-limit 2048 \
    "$SETUP_IMAGE_SANDBOX" > /dev/null
fi

if ! started warpcore-api-1; then
  # shellcheck disable=SC2046
  docker create --name warpcore-api-1 --network warpcore_default --network-alias api --restart always $(labels api) \
    -e CF_ACCESS_TEAM="$CF_ACCESS_TEAM" -e CF_ACCESS_AUD="$CF_ACCESS_AUD" \
    -e DATABASE_URL="postgres://warpcore:$PGPASSWORD@db:5432/warpcore" \
    -e GATEWAY_URL=http://gateway:4000 -e SANDBOX_URL=http://sandbox:4200 -e SANDBOX_TOKEN="$SANDBOX_TOKEN" -e SOURCES_KEY="$SOURCES_KEY" \
    -e WARPCORE_OWNERS="${WARPCORE_OWNERS:-}" -e SERVICE_APP_URL=http://warpcore-server:7490 -e SERVICE_APP_TOKEN="$token" \
    -e WARPCORE_BRAIN_DIR=/var/lib/warpcore-brain -v "$data/backups:/backups:ro" -v warpcore_brain:/var/lib/warpcore-brain -v warpcore_device:/home/node/.config/snds-workspace \
    "$SETUP_IMAGE_API" > /dev/null
  docker network connect warpcore_sandboxes warpcore-api-1
  docker start warpcore-api-1 > /dev/null
fi

if ! started warpcore-web-1; then
  # shellcheck disable=SC2046
  docker run -d --name warpcore-web-1 --network warpcore_default --network-alias web --restart always $(labels web) \
    -e WARPCORE_ARTIFACT_ORIGIN="${WARPCORE_ARTIFACT_ORIGIN:-}" \
    -p "127.0.0.1:${WARPCORE_WEB_PORT:-8090}:8080" -p "${WARPCORE_BRIDGE_IP:-172.17.0.1}:${WARPCORE_WEB_PORT:-8090}:8080" \
    "$SETUP_IMAGE_WEB" > /dev/null
fi

if [ -n "${WARPCORE_ARTIFACT_ORIGIN:-}" ] && [ -n "${SETUP_IMAGE_ARTIFACTS:-}" ] && ! started warpcore-artifacts-1; then
  # shellcheck disable=SC2046
  docker run -d --name warpcore-artifacts-1 --network warpcore_artifacts --restart always $(labels artifacts) \
    -e ARTIFACT_APP_ORIGINS="${WARPCORE_APP_ORIGIN:-}" \
    -p "127.0.0.1:${WARPCORE_ARTIFACTS_PORT:-8091}:8080" -p "${WARPCORE_BRIDGE_IP:-172.17.0.1}:${WARPCORE_ARTIFACTS_PORT:-8091}:8080" \
    --cap-drop ALL --security-opt no-new-privileges:true --read-only --memory 128m --pids-limit 64 \
    "$SETUP_IMAGE_ARTIFACTS" > /dev/null
fi

# The service app joins Warpcore's network, for the API's calls and the database backups.
docker network connect warpcore_default warpcore-server 2> /dev/null || true
log "Warpcore $SETUP_VERSION is up"
