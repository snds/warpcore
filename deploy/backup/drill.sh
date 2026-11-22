#!/bin/sh
# The restore drill. Restores a backup into a throwaway Postgres with no network, checks it, and
# removes it. Never connects to the live database.
#
#   deploy/backup/drill.sh                 the newest backup in $WARPCORE_DATA/backups
#   deploy/backup/drill.sh <backup folder> that one
#
# Passes when the dump's checksums match, the restore succeeds, sessions, docs, tasks and messages
# come back within the counts taken just before and after the dump, every sample row comes back
# with the same hash, and docs.csv.gz has one row per doc. Exits non-zero otherwise.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
backups="${WARPCORE_DATA:-/mnt/user/appdata/warpcore}/backups"
dir="${1:-}"
if [ -z "$dir" ]; then
  name=$(ls -1 "$backups" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z$' | sort | tail -n 1)
  [ -n "$name" ] || { echo "no backups in $backups" >&2; exit 2; }
  dir="$backups/$name"
fi
dir=$(cd "$dir" && pwd)
manifest="$dir/manifest.txt"
name="warpcore-restore-drill-$$"
failures=0

cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM

pass() { printf 'ok    %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; failures=$((failures + 1)); }
get() { sed -n "s/^$1=//p" "$manifest" | head -n 1; }

echo "drill: $(get taken) from $dir"
# --network none: this database can't reach, or be reached by, anything else.
docker run -d --rm --name "$name" --network none \
  -e POSTGRES_USER=warpcore -e POSTGRES_DB=warpcore -e POSTGRES_PASSWORD=drill-only \
  -v "$dir:/restore:ro" -v "$here/restore.sh:/restore.sh:ro" \
  postgres:17-alpine >/dev/null

tries=0
until docker exec "$name" pg_isready -U warpcore -q 2>/dev/null && docker exec "$name" psql -U warpcore -XAtqc 'select 1' >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 60 ] || { echo "throwaway Postgres didn't start" >&2; exit 5; }
  sleep 1
done

started=$(date +%s)
if docker exec -e PGUSER=warpcore -e PGDATABASE=warpcore "$name" sh /restore.sh /restore; then
  pass "restore ($(($(date +%s) - started)) s)"
else
  fail "restore"
  exit 1
fi

q() { docker exec "$name" psql -U warpcore -XAtq -c "$1"; }

for table in projects sessions docs tasks messages task_events; do
  got=$(q "select count(*) from $table")
  lo=$(get "before.$table")
  hi=$(get "after.$table")
  # Rows can be added or deleted while the dump runs, so the restored count lies between the two.
  if [ "$lo" -gt "$hi" ]; then t=$lo; lo=$hi; hi=$t; fi
  if [ "$got" -ge "$lo" ] && [ "$got" -le "$hi" ]; then pass "$table: $got rows (taken: $lo..$hi)"; else fail "$table: $got rows, expected $lo..$hi"; fi
done

for table in sessions docs tasks messages; do
  expr=$(get "hash.$table")
  checked=0
  bad=0
  for line in $(sed -n "s/^sample\.$table=\([^ ]*\) \([0-9a-f]*\)$/\1:\2/p" "$manifest"); do
    id=${line%%:*}
    want=${line#*:}
    have=$(q "select md5($expr) from $table where id = '$id'")
    checked=$((checked + 1))
    [ "$have" = "$want" ] || bad=$((bad + 1))
  done
  if [ "$checked" = 0 ] && [ "$(get "before.$table")" != 0 ]; then fail "$table: no sample rows in the manifest"; continue; fi
  if [ "$bad" = 0 ]; then pass "$table: $checked sample rows match"; else fail "$table: $bad of $checked sample rows differ or are missing"; fi
done

csv_rows=$(($(gzip -dc "$dir/docs.csv.gz" | docker exec -i "$name" sh -c 'cat > /tmp/docs.csv && psql -U warpcore -XAtq -c "create temp table d (id uuid, session_id uuid, kind text, title text, updated_at timestamptz, state text)" -c "\copy d from /tmp/docs.csv with csv header" -c "select count(*) from d"' | tail -n 1)))
docs=$(q "select count(*) from docs")
if [ "$csv_rows" = "$docs" ]; then pass "docs.csv.gz: $csv_rows docs"; else fail "docs.csv.gz: $csv_rows rows for $docs docs"; fi

if [ "$failures" = 0 ]; then echo "drill passed"; else echo "drill failed: $failures check(s)"; exit 1; fi
