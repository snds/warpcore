#!/bin/sh
# Decides what CI builds (D12): the version, and for each published image a hash of its inputs. An image
# whose inputs were built before is already in the registry as `inputs-<hash>`, so it isn't built again.
# Writes `version`, `hash-<name>` and `build-<name>` to $GITHUB_OUTPUT.
set -eu
registry=${REGISTRY:?}
out=${GITHUB_OUTPUT:-/dev/stdout}
version=$(sh deploy/version.sh)
echo "version=$version" >> "$out"
echo "pub-date=$(TZ=UTC git log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)" >> "$out"

# Everything the shared build stage reads, then each image's own.
common="deploy/Dockerfile .dockerignore package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json .nvmrc packages vendor"
for name in web api sandbox artifacts server; do
  case $name in
    web) own="apps/web deploy/nginx.conf" ;;
    api) own="apps/api apps/monitor" ;;
    sandbox) own="apps/sandbox" ;;
    artifacts) own="apps/artifacts" ;;
    # The service app: its config, setup, key and the backup scripts it runs.
    server) own="deploy/server deploy/backup" ;;
  esac
  # shellcheck disable=SC2086
  hash=$({ echo "$name"; git ls-tree HEAD -- $common $own; } | sha256sum | cut -c1-20)
  build=true
  if docker buildx imagetools inspect "$registry/warpcore-$name:inputs-$hash" > /dev/null 2>&1; then build=false; fi
  echo "hash-$name=$hash" >> "$out"
  echo "build-$name=$build" >> "$out"
  echo "$name: inputs-$hash, build $build" >&2
done
