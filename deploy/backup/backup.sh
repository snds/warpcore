#!/bin/sh
# Nightly backup of Warpcore's database, run by Warpcore's service app (warpcore-server, deploy/server/app.toml).
# Reads only: every session it opens is read-only, so a mistake here can't change the live database.
#
#   backup.sh          loop: back up once a day at BACKUP_AT, and at start when the newest is over 26 h old
#   backup.sh once     back up now and exit
#
# Each backup is a folder in BACKUP_DIR named by its UTC time:
#   warpcore.dump   pg_dump custom format: every table, doc state included
#   docs.csv.gz     each doc's Yjs state as base64, for getting one doc back without a full restore
#   manifest.txt    row counts before and after the dump, sample rows with hashes, and checksums
#   brain.tar.gz    each person's notes (T2.3), when BRAIN_DIR is mounted: plain files, not in the database
# A folder only gets its name once all three are written and the dump reads back, so a half-written
# backup is never mistaken for a good one.
set -eu
# busybox ash and bash both have it; without it a failed psql inside a pipe would pass.
set -o pipefail

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_AT="${BACKUP_AT:-03:30}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
KEEP_MONTHS="${BACKUP_KEEP_MONTHS:-6}"
BRAIN_DIR="${BRAIN_DIR:-/brain}"
# Every psql and pg_dump session is read-only.
export PGOPTIONS="${PGOPTIONS:-} -c default_transaction_read_only=on"

# The tables the drill checks, with the columns whose hash a sample row must keep.
SAMPLES="sessions:coalesce(title,'')||owner_sub
docs:coalesce(encode(state,'base64'),'')||title
tasks:instructions||state
messages:content"

log() { printf '{"backup":"%s","at":"%s"%s}\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${2:-}"; }

counts() {
  for table in projects sessions docs tasks messages task_events; do
    printf '%s=%s\n' "$table" "$(psql -XAtq -c "select count(*) from $table")"
  done
}

backup_once() {
  stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
  work="$BACKUP_DIR/.partial-$stamp"
  rm -rf "$work"
  mkdir -p "$work"
  started=$(date +%s)

  {
    echo "taken=$stamp"
    echo "server=$(psql -XAtq -c 'show server_version')"
    counts | sed 's/^/before./'
    # Rows that exist before the dump starts, so they must be in it unless deleted meanwhile.
    echo "$SAMPLES" | while IFS=: read -r table expr; do
      echo "hash.$table=$expr"
      psql -XAtq -F ' ' -c "select id, md5($expr) from $table order by random() limit 5" | sed "s/^/sample.$table=/"
    done
  } >"$work/manifest.txt"

  pg_dump -Fc --no-owner --no-acl -f "$work/warpcore.dump"
  psql -XAtq -c "copy (select id, session_id, kind, title, updated_at, encode(state, 'base64') from docs order by created_at) to stdout with csv header" | gzip -9 >"$work/docs.csv.gz"
  counts | sed 's/^/after./' >>"$work/manifest.txt"

  # A dump that can't be listed can't be restored.
  pg_restore --list "$work/warpcore.dump" >/dev/null
  if [ -d "$BRAIN_DIR" ]; then
    # The workspace repo's history and spare copies are left out: GitHub has them.
    tar -czf "$work/brain.tar.gz" -C "$BRAIN_DIR" --exclude=./workspace/.git --exclude=./workspace.next --exclude=./workspace.before .
    tar -tzf "$work/brain.tar.gz" >/dev/null
  fi
  (cd "$work" && sha256sum warpcore.dump docs.csv.gz $(test -f brain.tar.gz && echo brain.tar.gz) | sed 's/^\([0-9a-f]*\)  \(.*\)$/sha256.\2=\1/') >>"$work/manifest.txt"

  mv "$work" "$BACKUP_DIR/$stamp"
  size=$(du -sk "$BACKUP_DIR/$stamp" | cut -f1)
  log "done" ",\"name\":\"$stamp\",\"kb\":$size,\"seconds\":$(($(date +%s) - started))"
}

# Keeps the last KEEP_DAYS days, and the first backup of each of the last KEEP_MONTHS months.
prune() {
  cutoff_days=$(date -u -d "@$(($(date +%s) - KEEP_DAYS * 86400))" +%Y-%m-%d)
  cutoff_months=$(date -u -d "@$(($(date +%s) - KEEP_MONTHS * 31 * 86400))" +%Y-%m)
  last_month=""
  for dir in $(ls -1 "$BACKUP_DIR" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z$' | sort); do
    day=${dir%%T*}
    month=${day%-*}
    keep=no
    if [ "$day" \> "$cutoff_days" ] || [ "$day" = "$cutoff_days" ]; then keep=yes; fi
    if [ "$month" != "$last_month" ] && { [ "$month" \> "$cutoff_months" ] || [ "$month" = "$cutoff_months" ]; }; then keep=yes; fi
    last_month=$month
    if [ "$keep" = no ]; then
      rm -rf "${BACKUP_DIR:?}/$dir"
      log "pruned" ",\"name\":\"$dir\""
    fi
  done
  # Left by a run that was killed part way.
  find "$BACKUP_DIR" -maxdepth 1 -name '.partial-*' -mmin +360 -exec rm -rf {} + 2>/dev/null || true
}

newest_age_minutes() {
  newest=$(ls -1 "$BACKUP_DIR" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z$' | sort | tail -n 1)
  if [ -z "$newest" ]; then echo 999999; return; fi
  echo $((($(date +%s) - $(stat -c %Y "$BACKUP_DIR/$newest")) / 60))
}

# The backup runs as its own process: `set -e` is ignored inside an `if`, and every step must stop it.
run() {
  if sh "$0" __backup; then prune; else log "failed"; rm -rf "$BACKUP_DIR"/.partial-*; return 1; fi
}

mkdir -p "$BACKUP_DIR"
case "${1:-}" in
  __backup) backup_once; exit 0 ;;
  once) run; exit $? ;;
esac

log "started" ",\"at_local\":\"$BACKUP_AT\",\"keep_days\":$KEEP_DAYS,\"keep_months\":$KEEP_MONTHS"
# The local day of the last scheduled run, kept on disk so a restart doesn't run it twice.
marker="$BACKUP_DIR/.last-scheduled-day"
while true; do
  today=$(date +%Y-%m-%d)
  now=$(date +%H:%M)
  last_day=$(cat "$marker" 2>/dev/null || true)
  due=no
  # Once a day at BACKUP_AT, local time (TZ), or as soon as possible when the newest is over 26 h old.
  if [ "$today" != "$last_day" ] && { [ "$now" \> "$BACKUP_AT" ] || [ "$now" = "$BACKUP_AT" ]; }; then due=yes; fi
  if [ "$(newest_age_minutes)" -gt 1560 ]; then due=yes; fi
  if [ "$due" = yes ]; then
    # A failure is logged and tried again in 30 minutes; the healthcheck shows it if it keeps failing.
    if run; then echo "$today" >"$marker"; else sleep 1800; fi
  fi
  sleep 60
done
