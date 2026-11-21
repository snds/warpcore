#!/bin/sh
# Writes the `warpcore-server` channel's latest.json: the release Synapse's home-server update helper
# reads (Synapse docs/model/server-updates.md, "The release format"). One entry per service,
# `server-<service>`, each image pinned by digest and signed with Warpcore's server release key over
# the statement below, byte for byte. The key is a `tauri signer generate` key; only its public half
# is on any server, built into Synapse's relay.
#
#   TAURI_SIGNING_PRIVATE_KEY=… [TAURI_SIGNING_PRIVATE_KEY_PASSWORD=…] [BY_HAND=0|1] [BY_HAND_AT=version] \
#     sh deploy/release/server-channel.sh VERSION PUB_DATE OUT web=IMAGE api=IMAGE sandbox=IMAGE …
#
# The release's own signature covers whether it needs a step by hand (`sy-server-release-meta/1`), so
# the service app can't be tricked into installing a by-hand release by itself. BY_HAND defaults to 1:
# a release made by hand is accepted by hand unless it says otherwise.
#
# CI runs it from publish.sh. It can also be run by hand, to make the test releases X15e needs (a
# newer one, or one whose health check fails). Nothing here uploads; publish.sh does that.
set -eu
[ $# -ge 4 ] || { echo "usage: server-channel.sh VERSION PUB_DATE OUT service=image…" >&2; exit 2; }
: "${TAURI_SIGNING_PRIVATE_KEY:?the server release key}"
version=$1 pub_date=$2 out=$3
shift 3
tauri=${TAURI:-npx --yes @tauri-apps/cli@2.12.3}
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/server-channel.XXXXXX")
trap 'rm -rf "$work"' EXIT

platforms='{}'
for pair in "$@"; do
  service=${pair%%=*} image=${pair#*=}
  case $service in '' | *[!a-z0-9-]*) echo "not a service name: $service" >&2; exit 2 ;; esac
  # The helper refuses anything but registry/name@sha256:<64 hex>: a tag can move after it's signed.
  echo "$image" | grep -Eq '^[a-z0-9.-]+(:[0-9]+)?/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$' ||
    { echo "$service: $image isn't pinned by digest" >&2; exit 2; }
  # The statement, exactly as Synapse's `sy-relay --release-statement warpcore …` prints it.
  printf 'sy-server-release/1\napp=warpcore\nversion=%s\nservice=%s\nimage=%s\n' \
    "$version" "$service" "$image" > "$work/$service.txt"
  # shellcheck disable=SC2086
  $tauri signer sign -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" "$work/$service.txt" > /dev/null
  platforms=$(printf '%s' "$platforms" | jq -c --arg k "server-$service" --arg url "$image" \
    --rawfile sig "$work/$service.txt.sig" '. + {($k): {url: $url, signature: ($sig | rtrimstr("\n"))}}')
done

by_hand=${BY_HAND:-1} by_hand_at=${BY_HAND_AT:-}
case $by_hand in 0 | 1) ;; *) echo "BY_HAND is 0 or 1" >&2; exit 2 ;; esac
# The statement, exactly as `service-app meta-statement warpcore …` prints it.
printf 'sy-server-release-meta/1\napp=warpcore\nversion=%s\nby_hand=%s\nby_hand_at=%s\n' \
  "$version" "$by_hand" "$by_hand_at" > "$work/meta.txt"
# shellcheck disable=SC2086
$tauri signer sign -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" "$work/meta.txt" > /dev/null

jq -n --arg v "$version" --arg d "$pub_date" --argjson p "$platforms" --argjson bh "$([ "$by_hand" = 1 ] && echo true || echo false)" \
  --arg at "$by_hand_at" --rawfile sig "$work/meta.txt.sig" \
  '{version: $v, notes: "", pub_date: $d, platforms: $p, byHand: $bh, byHandAt: $at, signature: ($sig | rtrimstr("\n"))}' > "$out"
