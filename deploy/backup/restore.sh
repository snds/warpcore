#!/bin/sh
# Restores one backup folder made by backup.sh into the database the PG* variables point at.
# Run it where pg_restore 17 is, such as inside a postgres:17-alpine container.
#
#   restore.sh <backup folder>              into an empty database; refuses one that has tables
#   restore.sh <backup folder> --replace    drops what's there first (stop the API before this)
#
# The checksums in manifest.txt are checked before anything is written.
set -eu

dir="${1:?usage: restore.sh <backup folder> [--replace]}"
mode="${2:-}"
manifest="$dir/manifest.txt"
[ -f "$manifest" ] || { echo "no manifest.txt in $dir" >&2; exit 2; }

for file in warpcore.dump docs.csv.gz; do
  want=$(sed -n "s/^sha256\.$file=//p" "$manifest")
  have=$(sha256sum "$dir/$file" | cut -d' ' -f1)
  [ -n "$want" ] && [ "$want" = "$have" ] || { echo "checksum mismatch: $file" >&2; exit 3; }
done

tables=$(psql -XAtq -c "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')")
if [ "$tables" != 0 ] && [ "$mode" != "--replace" ]; then
  echo "the target database already has $tables tables; pass --replace to drop them first" >&2
  exit 4
fi

if [ "$mode" = "--replace" ]; then
  pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error --single-transaction -d "${PGDATABASE:-warpcore}" "$dir/warpcore.dump"
else
  pg_restore --no-owner --no-acl --exit-on-error --single-transaction -d "${PGDATABASE:-warpcore}" "$dir/warpcore.dump"
fi
echo "restored $(sed -n 's/^taken=//p' "$manifest") into ${PGDATABASE:-warpcore}"
