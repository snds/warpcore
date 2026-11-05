#!/bin/sh
# Issues the gateway's per-alias keys and stores them in deploy/.env. Run on the server, from the repo
# root. Run it again after changing caps in the workspace registry. It never prints a key.
set -eu

line=$(docker compose -f deploy/gateway/compose.yaml exec -T gateway python - < deploy/gateway/keys.py)
case "$line" in
  GATEWAY_KEYS=*) ;;
  *) echo "keys.py gave no keys" >&2; exit 1 ;;
esac

umask 077
grep -v '^GATEWAY_KEYS=' deploy/.env > deploy/.env.new || true
printf '%s\n' "$line" >> deploy/.env.new
chmod --reference=deploy/.env deploy/.env.new
mv deploy/.env.new deploy/.env
echo "keys stored in deploy/.env"
