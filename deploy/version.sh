#!/bin/sh
# Prints this checkout's version: package.json's x.y.z, then `-main.` and the commit's time in UTC.
# CI publishes images under it, and the API compares it with the newest published build:
#   WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/warpcore.yaml up -d --build
set -eu
cd "$(dirname "$0")/.."
base=$(sed -n 's/^  "version": "\([0-9]*\.[0-9]*\.[0-9]*\)",$/\1/p' package.json | head -n 1)
[ -n "$base" ] || { echo "package.json has no x.y.z version" >&2; exit 1; }
when=$(TZ=UTC git log -1 --format=%cd --date=format-local:%Y%m%d%H%M%S)
echo "$base-main.$when"
