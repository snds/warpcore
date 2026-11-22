#!/bin/sh
# Publishes one build of main (D12), after CI passed on it:
#   1. pushes what this run built, and tags every image with the version (api gets the version stamped in);
#   2. writes latest.json from the registry's own digests, refusing to go back (manifest.mjs);
#   3. moves `:main` to those digests, and only then replaces latest.json on the warpcore-main pre-release;
#   4. with the server release key, the same digests, signed, on the warpcore-server channel (server-channel.sh).
# Without RELEASES_TOKEN the images still go up; the run's summary says latest.json didn't.
set -eu
: "${REGISTRY:?}" "${VERSION:?}" "${PUB_DATE:?}" "${FEED:?}" "${RELEASES_REPO:?}"
summary=${GITHUB_STEP_SUMMARY:-/dev/stderr}
work=${RUNNER_TEMP:-/tmp}/publish
mkdir -p "$work"

# A wrong server key or password fails here, before anything is pushed, rather than after `:main`
# and warpcore-main moved (a re-run then stops at "Already published" and never signs).
if [ -n "${GH_TOKEN:-}" ] && [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  echo "key check" > "$work/key-check.txt"
  # shellcheck disable=SC2086
  ${TAURI:-npx --yes @tauri-apps/cli@2.12.3} signer sign -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" \
    "$work/key-check.txt" > /dev/null ||
    { echo "::error::the server release key didn't sign: WARPCORE_SERVER_KEY_PASSWORD must match WARPCORE_SERVER_KEY. Nothing was pushed."; exit 1; }
fi

digest() { docker buildx imagetools inspect "$1" --format '{{json .Manifest}}' | jq -r .digest; }
# The same manifest under another tag: no new digest, nothing pulled.
retag() { docker buildx imagetools create --prefer-index=false -t "$2" "$1"; }

set --
server_images=
for name in web api sandbox artifacts server; do
  upper=$(echo "$name" | tr a-z A-Z)
  eval "hash=\$HASH_$upper built=\$BUILD_$upper"
  repo="$REGISTRY/warpcore-$name"
  if [ "$built" = true ]; then docker push "$repo:inputs-$hash"; fi
  if [ "$name" = api ]; then
    # The API reports its version from here, so it gets a one-line image of its own.
    printf 'FROM %s\nENV WARPCORE_VERSION=%s\n' "$repo:inputs-$hash" "$VERSION" |
      docker buildx build --provenance=false --sbom=false --push -t "$repo:$VERSION" -
  elif [ "$name" = server ]; then
    # The service app reads its own version from its label.
    printf 'FROM %s\nLABEL org.opencontainers.image.version=%s\n' "$repo:inputs-$hash" "$VERSION" |
      docker buildx build --provenance=false --sbom=false --push -t "$repo:$VERSION" -
  else
    retag "$repo:inputs-$hash" "$repo:$VERSION"
  fi
  ref="$repo@$(digest "$repo:$VERSION")"
  # warpcore-main (the old D12 channel, retired after this release) names the three it always has.
  case $name in web | api | sandbox) set -- "$@" --image "$name=$ref" ;; esac
  server_images="$server_images $name=$ref"
done

# What's published now decides the order, and what changed since it decides `byHand`.
code=$(curl -sSL --retry 3 -o "$work/previous.json" -w '%{http_code}' "$FEED" || true)
case "$code" in
  200) set -- "$@" --previous "$work/previous.json"
    prev=$(jq -r '.commit // empty' "$work/previous.json")
    if [ -n "$prev" ] && git cat-file -e "$prev^{commit}" 2> /dev/null; then
      git diff --name-only "$prev" HEAD > "$work/changed.txt"
      set -- "$@" --changed "$work/changed.txt"
    fi ;;
  404) echo "nothing published yet" ;;
  *) echo "::error::couldn't read $FEED (HTTP $code), so the order can't be checked"; exit 1 ;;
esac

status=0
node deploy/release/manifest.mjs --version "$VERSION" --commit "$(git rev-parse HEAD)" --pub-date "$PUB_DATE" \
  "$@" --out "$work/latest.json" || status=$?
case $status in
  0) ;;
  3) echo "Already published: $VERSION." >> "$summary"; exit 0 ;;
  4) echo "::warning::a newer build is published; $VERSION stays off :main"; exit 0 ;;
  *) exit "$status" ;;
esac

for name in web api sandbox artifacts server; do retag "$REGISTRY/warpcore-$name:$VERSION" "$REGISTRY/warpcore-$name:main"; done

if [ -z "${GH_TOKEN:-}" ]; then
  { echo "Images pushed as \`$VERSION\` and \`:main\`. **latest.json not published:** set RELEASES_TOKEN (Contents: write on $RELEASES_REPO)."
    echo; echo '```json'; cat "$work/latest.json"; echo '```'; } >> "$summary"
  exit 0
fi
tag=warpcore-main
title="warpcore main ($VERSION)"
notes="The newest build of Warpcore's main branch ($VERSION). Servers update from here. Not a release."
if gh release view "$tag" --repo "$RELEASES_REPO" > /dev/null 2>&1; then
  gh release edit "$tag" --repo "$RELEASES_REPO" --prerelease --latest=false --title "$title" --notes "$notes"
else
  gh release create "$tag" --repo "$RELEASES_REPO" --prerelease --latest=false --title "$title" --notes "$notes"
fi
gh release upload "$tag" --repo "$RELEASES_REPO" --clobber "$work/latest.json"
echo "Published $VERSION to [\`$tag\`](https://github.com/$RELEASES_REPO/releases/tag/$tag)." >> "$summary"

# The warpcore-server channel, for Warpcore's service app: the same digests, each signed with the server
# release key, and the by-hand flags signed too. Only a build that went on warpcore-main gets here, so it
# never goes back.
if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  echo "**warpcore-server not published:** set WARPCORE_SERVER_KEY (and WARPCORE_SERVER_KEY_PASSWORD, if it has one)." >> "$summary"
  exit 0
fi
mkdir -p "$work/server"
# shellcheck disable=SC2086
BY_HAND=$(jq -r 'if .byHand then 1 else 0 end' "$work/latest.json") BY_HAND_AT=$(jq -r '.byHandAt // ""' "$work/latest.json") \
  sh deploy/release/server-channel.sh "$VERSION" "$PUB_DATE" "$work/server/latest.json" $server_images
tag=warpcore-server
title="warpcore server ($VERSION)"
notes="Warpcore's server images ($VERSION), signed for its service app (warpcore-server). Not a release."
if gh release view "$tag" --repo "$RELEASES_REPO" > /dev/null 2>&1; then
  gh release edit "$tag" --repo "$RELEASES_REPO" --prerelease --latest=false --title "$title" --notes "$notes"
else
  gh release create "$tag" --repo "$RELEASES_REPO" --prerelease --latest=false --title "$title" --notes "$notes"
fi
gh release upload "$tag" --repo "$RELEASES_REPO" --clobber "$work/server/latest.json"
echo "Published $VERSION to [\`$tag\`](https://github.com/$RELEASES_REPO/releases/tag/$tag)." >> "$summary"
