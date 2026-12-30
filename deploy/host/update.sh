#!/bin/bash
# Warpcore updates itself on Unraid (deploy/updates.md, "Updates on the server itself"). Runs on the server, not in a
# container, so nothing reachable from outside holds Docker. Settings → Updates talks to it through two folders:
#
#   updater/status/    written here, read-only to the API: `status`, one key=value a line
#   updater/requests/  written by the API: `request`, `policy` and `free`. Never trusted: each value is matched
#                      against a fixed pattern, and nothing in it is ever run or used as a path.
#
#   update.sh setup    once, from the Unraid terminal: installs the schedule and the newest ready version
#   update.sh tick     every minute, from cron
#
# A version is ready when CI has published it: every check passed on that commit of main. Only that commit is ever
# installed, and only when it's on main and ahead of what runs.
set -u -o pipefail
export PATH=/usr/local/sbin:/usr/sbin:/sbin:/usr/local/bin:/usr/bin:/bin HOME="${HOME:-/root}" GIT_TERMINAL_PROMPT=0 LC_ALL=C
[ -z "${WARPCORE_TEST_PATH:-}" ] || PATH="$WARPCORE_TEST_PATH:$PATH"

DATA="${WARPCORE_DATA:-/mnt/user/appdata/warpcore}"
SRC="${WARPCORE_SRC_DIR:-$DATA/src}"
FEED="${WARPCORE_FEED:-https://github.com/snds/releases/releases/download/warpcore-main/latest.json}"
CRON="${WARPCORE_CRON:-/boot/config/plugins/dynamix/warpcore-updates.cron}"
RUN="${WARPCORE_RUN:-/run/warpcore-update}"
PORT=$(sed -nE 's/^WARPCORE_WEB_PORT=([0-9]+)$/\1/p' "$SRC/deploy/.env" 2> /dev/null | tail -n 1)
PORT="${PORT:-8090}"
PAUSE="${WARPCORE_PAUSE:-3}"          # seconds between looks for a request
LOOKS="${WARPCORE_LOOKS:-16}"         # looks in one tick, so a tick ends before the next begins
CHECK_EVERY=300
HEALTH_TRIES="${WARPCORE_HEALTH_TRIES:-90}"
ROOM_KB=4000000                       # free space Docker needs before a build
UP="$DATA/updater"
STATUS="$UP/status/status"
REQ="$UP/requests"
LOG="$UP/update.log"
SERVICES="web api sandbox artifacts"

now() { date +%s; }
say() { echo "$(date '+%F %T') $*"; }

# ---- What's kept between ticks ----

KEYS="state version offered commit database checked error step previous previous_commit skip request want auto built base base_version hold ask started backup"
load() {
  local k
  for k in $KEYS; do printf -v "s_$k" '%s' "$(sed -n "s/^$k=//p" "$STATUS" 2>/dev/null | head -n 1)"; done
  mapfile -t history < <(grep '^history=' "$STATUS" 2>/dev/null | head -n 10)
}
save() {
  local k v tmp="$UP/status/.next"
  {
    echo "seen=$(now)"
    for k in $KEYS; do v="s_$k"; printf '%s=%s\n' "$k" "${!v}"; done
    [ ${#history[@]} -eq 0 ] || printf '%s\n' "${history[@]}"
  } > "$tmp" && chmod 644 "$tmp" && mv -f "$tmp" "$STATUS"
}
# at|from|to|result|backup|automatic|error, newest first.
record() {
  history=("history=${s_started:-$(now)}|$1|$2|$3|$s_backup|${s_auto:-0}|$4" "${history[@]:0:9}")
}
step() { s_step=$1; save; say "step: $1"; }

# One line of one file the API wrote, only if it matches. Never follows a link, never reads more than a little.
asked() {
  local f="$REQ/$1"
  [ -f "$f" ] && [ ! -L "$f" ] || return 0
  timeout 2 head -c 500 "$f" 2>/dev/null | sed -nE "s/^$2=($3)\$/\\1/p" | head -n 1
}

# ---- What runs ----

running_version() { docker inspect -f '{{index .Config.Labels "org.snds.update.version"}}' warpcore-api-1 2>/dev/null; }
exists() { docker inspect "warpcore-$1-1" > /dev/null 2>&1; }
newer() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]; }
compose() { docker compose -f "$SRC/deploy/warpcore.yaml" "$@"; }
gateway() { docker compose -f "$SRC/deploy/gateway/compose.yaml" "$@"; }

healthy() { # version, or empty for any
  local i up name
  for ((i = 0; i < HEALTH_TRIES; i++)); do
    if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -qF -- "$1" &&
       curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null; then
      up=1
      for name in $SERVICES; do
        exists "$name" || continue
        [ "$(docker inspect -f '{{.State.Running}} {{.State.Restarting}}' "warpcore-$name-1")" = "true false" ] || up=0
      done
      [ $up = 1 ] && return 0
    fi
    sleep 2
  done
  return 1
}

# The gateway's helpers run code straight from the checkout, so they start again when it changes.
sync_gateway() {
  [ -n "$(docker ps -q --filter label=com.docker.compose.project=warpcore-gateway)" ] || return 0
  gateway config -q && gateway up -d && gateway restart provider-admin ollama-repair
}
gateway_changed() { [ -n "$(git -C "$SRC" diff --name-only "$1" "$2" -- deploy/gateway apps/provider-admin apps/ollama-repair)" ]; }

# ---- Is there a newer version that's ready? ----

check() {
  local feed version commit from
  s_checked=$(now)
  s_version=$(running_version)
  feed=$(curl -fsSL --max-time 30 "$FEED") || { check_failed "Couldn't reach GitHub."; return 1; }
  version=$(sed -nE 's/^  "version": "([0-9]+\.[0-9]+\.[0-9]+-main\.[0-9]{14})",?$/\1/p' <<< "$feed" | head -n 1)
  commit=$(sed -nE 's/^  "commit": "([0-9a-f]{40})",?$/\1/p' <<< "$feed" | head -n 1)
  [ -n "$version" ] && [ -n "$commit" ] || { check_failed "Couldn't read the newest version."; return 1; }
  if [ -n "$s_version" ] && ! newer "$version" "$s_version"; then
    s_offered='' s_commit='' s_database=0 s_error='' s_step=''
    s_state=up_to_date
    save
    return 0
  fi
  if [ "$version" != "$s_offered" ]; then
    timeout 300 git -C "$SRC" fetch -q origin main || { check_failed "Couldn't download the newest version."; return 1; }
    from=${s_base:-$(git -C "$SRC" rev-parse HEAD)}
    # On main, and ahead of this server: anything else isn't installed, whoever published it.
    git -C "$SRC" merge-base --is-ancestor "$commit" origin/main && git -C "$SRC" merge-base --is-ancestor "$from" "$commit" ||
      { check_failed "The newest version doesn't follow from this one."; return 1; }
    s_database=0
    [ -z "$(git -C "$SRC" diff --name-only "$from" "$commit" -- apps/api/drizzle)" ] || s_database=1
    s_offered=$version s_commit=$commit
  fi
  # One that failed keeps saying so until something newer is ready.
  if [ "$s_skip" != "$version" ] || [ -z "$s_error" ]; then s_state=available s_error=''; fi
  save
}
check_failed() { say "check: $1"; if [ "$s_skip" != "$s_offered" ] || [ -z "$s_skip" ]; then s_state=failed s_error=$1; fi; save; }

# ---- Installing it ----

# Ends an update that changed nothing: what runs still runs.
stop_unchanged() {
  local kept=0
  ! docker image inspect warpcore-running-api > /dev/null 2>&1 || kept=1
  say "stopped: $1"
  [ -z "$s_base" ] || git -C "$SRC" reset -q --keep "$s_base"
  [ "$kept" = 0 ] || name_back running
  record "$s_version" "$s_offered" failed "$1"
  s_state=failed s_error=$1 s_skip=$s_offered s_want='' s_built='' s_base='' s_base_version='' s_hold=0 s_ask='' s_step=''
  save
  return 1
}

# Before anything restarts, so Warpcore runs as usual the whole time.
build() {
  [ "$s_built" = "$s_commit" ] && return 0
  s_state=updating s_error='' s_started=$(now) s_backup=''
  [ -n "$s_base" ] || { s_base=$(git -C "$SRC" rev-parse HEAD); s_base_version=$s_version; }
  step build
  local free
  free=$(df -Pk "$(docker info -f '{{.DockerRootDir}}')" 2>/dev/null | awk 'NR==2 {print $4}')
  [ "${free:-$ROOM_KB}" -ge $ROOM_KB ] || { stop_unchanged "Docker is almost out of space, so nothing changed."; return 1; }
  keep_running || { stop_unchanged "Couldn't keep the version that runs now, so nothing changed."; return 1; }
  git -C "$SRC" merge -q --ff-only "$s_commit" || { stop_unchanged "Warpcore's files on the server were edited by hand, so nothing changed."; return 1; }
  bash -n "$SRC/deploy/host/update.sh" && [ "$(sh "$SRC/deploy/version.sh")" = "$s_offered" ] ||
    { stop_unchanged "The new version didn't look right, so nothing changed."; return 1; }
  export WARPCORE_VERSION=$s_offered
  compose config -q || { stop_unchanged "The new version needs a setting this server doesn't have, so nothing changed."; return 1; }
  timeout 5400 docker compose -f "$SRC/deploy/warpcore.yaml" build || { stop_unchanged "It didn't build, so nothing changed."; return 1; }
  s_built=$s_commit
  save
}

# Asks Warpcore to hold new work, which it does only when none is running. 0: held. 1: work is running. 2: no answer.
hold() {
  local i answer
  s_ask="$(now)-$RANDOM"
  save
  for ((i = 0; i < 10; i++)); do
    sleep "$PAUSE"
    [ "$(asked free id '[0-9]+-[0-9]+')" = "$s_ask" ] || continue
    answer=$(asked free free '[01]')
    [ "$answer" = 1 ] && return 0
    s_ask=''
    return 1
  done
  s_ask=''
  return 2
}

# Names the images that run now before a build takes their name: Docker may drop an image the moment it has none.
keep_running() {
  local name
  for name in $SERVICES; do
    exists "$name" || continue
    docker tag "$(docker inspect -f '{{.Image}}' "warpcore-$name-1")" "warpcore-running-$name" || return 1
  done
  return 0
}

# As the update goes in, they become the version to go back to, and the one before that leaves.
keep_previous() {
  local name old
  for name in $SERVICES; do
    exists "$name" || continue
    old=$(docker image inspect -f '{{.Id}}' "warpcore-previous-$name" 2> /dev/null)
    docker tag "warpcore-running-$name" "warpcore-previous-$name" || return 1
    [ -z "$old" ] || docker image rm "$old" > /dev/null 2>&1
  done
  return 0
}

# Gives images their usual name back: `running` when an update stopped, `previous` to go back.
name_back() {
  local name
  for name in $SERVICES; do
    exists "$name" || continue
    docker tag "warpcore-$1-$name" "$(docker inspect -f '{{.Config.Image}}' "warpcore-$name-1")" || return 1
  done
  return 0
}

swap() { # version
  # Never --remove-orphans: warpcore-backup-1 looks like one, and it's the backup.
  WARPCORE_VERSION=$1 compose up -d --no-build && docker restart warpcore-web-1 > /dev/null # nginx keeps the API's old address
}

# Puts the kept images and files back, and starts them.
put_back() { # commit, version
  name_back previous && git -C "$SRC" reset -q --keep "$1" && swap "$2" && healthy "$2"
}

install() { # `now`: setup, which doesn't ask Warpcore first
  build || return 1
  if [ "${1:-}" != now ]; then
    hold
    case $? in
      1) say "waiting for running work"; if [ -n "$s_want" ]; then s_state=waiting; else s_state=available; fi; s_step=''; save; return 0 ;;
      2) if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then
           stop_unchanged "Warpcore didn't say whether work is running, so nothing changed."; return 1
         fi ;; # it's down, so there's nothing to interrupt
    esac
  fi
  local out from=$s_base from_version=$s_base_version database=$s_database
  s_state=updating s_hold=1 s_ask=''
  step before
  out=$(docker exec warpcore-backup-1 sh /backup/backup.sh once 2>&1) || { say "$out"; stop_unchanged "The backup didn't finish, so nothing changed."; return 1; }
  # Only the one just made: old backups it removed are named after it.
  s_backup=$(sed -nE 's/.*"backup":"done".*"name":"([0-9TZ-]+)".*/\1/p' <<< "$out" | tail -n 1)
  s_previous='' s_previous_commit='' # until the images kept are this version's
  save
  keep_previous || { stop_unchanged "Couldn't keep the version that runs now, so nothing changed."; return 1; }
  s_previous=$from_version s_previous_commit=$from
  step recreate
  if swap "$s_offered" && step after && healthy "$s_offered" && { ! gateway_changed "$from" "$s_commit" || sync_gateway; }; then
    finish "$database"
    return 0
  fi
  go_back
  return 1
}

finish() { # whether the database changed
  say "updated to $s_offered"
  record "$s_base_version" "$s_offered" updated ''
  # The older version may not read a changed database, so going back isn't offered.
  [ "$1" != 1 ] || s_previous='' s_previous_commit=''
  s_version=$s_offered s_state=up_to_date s_offered='' s_commit='' s_database=0 s_error='' s_skip=''
  s_want='' s_built='' s_base='' s_base_version='' s_hold=0 s_step=''
  save
  # Only Docker's build leftovers from over a week ago.
  docker builder prune -f --filter until=168h > /dev/null 2>&1
  return 0
}

go_back() {
  local failed=$s_offered
  say "the new version didn't start well"
  docker logs --tail 40 warpcore-api-1 2>&1
  s_state=rolling_back
  step recreate
  if put_back "$s_previous_commit" "$s_previous"; then
    ! gateway_changed "$s_previous_commit" "$s_commit" || sync_gateway
    s_error="The update didn't start, so Warpcore went back to the version before."
  else
    s_error="The update didn't start, and going back didn't work either."
  fi
  say "$s_error"
  record "$s_base_version" "$failed" rolled_back "$s_error"
  s_version=$(running_version) s_state=rolled_back s_skip=$failed s_previous='' s_previous_commit=''
  s_want='' s_built='' s_base='' s_base_version='' s_hold=0 s_step=''
  save
}

# Asked for in Settings: back to the version kept from before the last update.
roll_back() {
  [ -n "$s_previous" ] || { s_want=''; save; return 0; }
  hold
  case $? in 1) s_state=waiting; save; return 0 ;; esac
  local left=$s_version left_commit to=$s_previous to_commit=$s_previous_commit
  left_commit=$(git -C "$SRC" rev-parse HEAD)
  s_state=rolling_back s_hold=1 s_ask='' s_started=$(now) s_backup='' s_auto=0 s_want=''
  step recreate
  if put_back "$to_commit" "$to"; then
    ! gateway_changed "$to_commit" "$left_commit" || sync_gateway
    record "$left" "$to" rollback ''
    s_state=available s_error=''
  else
    s_error="Going back didn't work."
    record "$left" "$to" failed "$s_error"
    s_state=failed
  fi
  # The one it left doesn't come back by itself.
  s_version=$(running_version) s_skip=$left s_offered='' s_commit='' s_previous='' s_previous_commit='' s_built='' s_base='' s_base_version='' s_hold=0 s_step=''
  save
  [ "$s_state" = failed ] || check
}

# The server stopped part way through: nothing else holds the lock, so whatever was going on isn't any more.
recover() {
  [ -z "$s_ask" ] || { s_ask=''; save; }
  case $s_state in updating | rolling_back) ;; *) return 0 ;; esac
  say "picking up after an interruption"
  if [ "$s_hold" != 1 ]; then s_state=available s_step='' s_ask=''; save
  elif [ -n "$s_previous_commit" ] && [ -n "$s_offered" ]; then
    if [ "$(running_version)" = "$s_offered" ] && healthy "$s_offered"; then finish "$s_database"; else go_back; fi
  elif [ -n "$s_offered" ]; then stop_unchanged "The server restarted during the update, so nothing changed."
  else s_state=available s_hold=0 s_step=''; save
  fi
}

# ---- Every minute ----

automatic() {
  local from to at
  [ "$s_state" = available ] && [ "$s_database" != 1 ] && [ "$s_skip" != "$s_offered" ] || return 1
  case "$(asked policy mode 'manual|window|nothing_lost')" in
    manual) return 1 ;;
    window)
      from=$(asked policy from '[0-2][0-9]:[0-5][0-9]') to=$(asked policy to '[0-2][0-9]:[0-5][0-9]') at=$(date +%H:%M)
      [ -n "$from" ] && [ -n "$to" ] || return 1
      if [[ $from < $to ]]; then [[ ! $at < $from && $at < $to ]]; else [[ ! $at < $from || $at < $to ]]; fi ;;
    *) return 0 ;; # not chosen yet: by itself, when nothing would be lost (Sean, 2026-12-28)
  esac
}

look() {
  local id action
  id=$(asked request id '[0-9a-z-]{8,40}')
  if [ -n "$id" ] && [ "$id" != "$s_request" ]; then
    action=$(asked request action 'check|update|rollback')
    s_request=$id
    case $action in
      check) check ;;
      update) if check && [ -n "$s_offered" ]; then s_want=update s_auto=0 s_state=waiting; fi; save ;;
      rollback) s_want=rollback s_auto=0; save ;;
      *) save ;;
    esac
  fi
  case $s_want in
    update) install; return ;;
    rollback) roll_back; return ;;
  esac
  if [ "$(asked policy auto_check '[01]')" != 0 ] && [ $(($(now) - ${s_checked:-0})) -ge $CHECK_EVERY ]; then check; else save; fi
  if [ $tried = 0 ] && automatic; then tried=1 s_auto=1; install; fi
}

ready() { [ -d "$SRC/.git" ] && [ -d "$UP/status" ] && docker info > /dev/null 2>&1; }

tick() {
  # From memory, so a loop that's nearly always running never keeps Unraid's array from stopping.
  if [ "${WARPCORE_FROM_MEMORY:-}" != 1 ]; then
    mkdir -p "$RUN" && cp "$0" "$RUN/update.sh" && cd / && WARPCORE_FROM_MEMORY=1 exec bash "$RUN/update.sh" tick
  fi
  exec 9> "$RUN/lock"
  flock -n 9 || exit 0
  ready || exit 0
  [ "$(stat -c %s "$LOG" 2>/dev/null || echo 0)" -lt 2000000 ] || mv -f "$LOG" "$LOG.1"
  local i tried=0
  load
  recover >> "$LOG" 2>&1 9>&-
  for ((i = 0; i < LOOKS; i++)); do
    ready || exit 0
    look >> "$LOG" 2>&1 9>&-
    sleep "$PAUSE"
  done
}

# ---- Once, from the terminal ----

setup_run() {
  local tried=0
  mkdir -p "$RUN" "$UP/status" "$REQ"
  chmod 755 "$UP" "$UP/status"
  chown 1000:1000 "$REQ" && chmod 755 "$REQ" # `node`, in the API's container
  exec 9> "$RUN/lock"
  flock -w 7200 9 || { echo "An update is already running."; return 1; }
  ready || { echo "Docker or Warpcore's folder isn't there."; return 1; }
  load
  recover 9>&-
  s_skip='' s_error='' s_auto=0
  check 9>&- || { echo "$s_error"; return 1; }
  if [ -n "$s_offered" ]; then install now 9>&- || { echo "$s_error"; return 1; }; fi
  sync_gateway 9>&- || echo "NOTE: the model gateway didn't restart. Warpcore itself is fine."
  [ -f "$SRC/deploy/host/update.sh" ] || { echo "The newest ready version can't update itself yet."; return 1; }
  # /boot survives a restart; everything else outside /mnt is in memory.
  printf '# Warpcore updates itself (deploy/updates.md)\n* * * * * [ -f %s ] && bash %s tick > /dev/null 2>&1\n' \
    "$SRC/deploy/host/update.sh" "$SRC/deploy/host/update.sh" > "$CRON" && update_cron 9>&-
}

setup() {
  local out="$DATA/deploy.log" pid began i
  cp "$0" /tmp/warpcore-update-setup.sh 2> /dev/null
  # On its own, so closing the terminal doesn't stop it. With cron's bare environment, so what works here works there.
  WARPCORE_FROM_MEMORY='' setsid nohup env -i HOME=/root PATH="$PATH" ${WARPCORE_TEST_PATH:+$(env | grep '^WARPCORE_')} \
    bash /tmp/warpcore-update-setup.sh setup-run > "$out" 2>&1 < /dev/null &
  pid=$!
  echo "Updating. This takes a few minutes."
  while kill -0 $pid 2> /dev/null; do printf .; sleep "$PAUSE"; done
  echo
  if ! wait $pid; then tail -n 15 "$out"; echo; echo "FAILED: copy the lines above to Claude"; return 1; fi
  grep '^NOTE' "$out"
  echo "Waiting for the first automatic check."
  began=$(now)
  for ((i = 0; i < 40; i++)); do
    [ "$(sed -n 's/^seen=//p' "$STATUS")" -gt $((began + 1)) ] && { echo; echo "DONE: Warpcore is updated, and updates itself from now on"; return 0; }
    printf .; sleep "$PAUSE"
  done
  echo; echo "FAILED: Warpcore is updated, but the schedule didn't start. Copy this to Claude"
  return 1
}

main() {
  case "${1:-}" in
    tick) tick ;;
    setup) setup ;;
    setup-run) setup_run ;;
    *) echo "usage: update.sh setup | tick" >&2; return 2 ;;
  esac
}
# On one line, so bash has read all of this file before an update replaces it.
main "$@"; exit
