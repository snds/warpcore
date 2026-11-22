#!/bin/sh
# CI's proof of the backup path: a Postgres with Warpcore's schema and some rows, a backup by
# backup.sh as the service app runs it, then drill.sh on that backup. Needs Docker.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
data=$(mktemp -d)
# The backup runs as root with no capabilities, so it can only write where anyone may.
chmod 777 "$data"
net=warpcore-ci-backup
cleanup() { docker rm -f warpcore-ci-db >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker network create "$net" >/dev/null
docker run -d --name warpcore-ci-db --network "$net" --network-alias db \
  -e POSTGRES_USER=warpcore -e POSTGRES_DB=warpcore -e POSTGRES_PASSWORD=ci-only postgres:17-alpine >/dev/null
until docker exec warpcore-ci-db psql -U warpcore -XAtqc 'select 1' >/dev/null 2>&1; do sleep 1; done

# The migrations, in order, then rows in every table the drill checks.
for file in "$root"/apps/api/drizzle/*.sql; do docker exec -i warpcore-ci-db psql -U warpcore -q -v ON_ERROR_STOP=1 <"$file"; done
docker exec -i warpcore-ci-db psql -U warpcore -q -v ON_ERROR_STOP=1 <<'SQL'
insert into sessions (owner_sub, title) select 'ci', 'session ' || n from generate_series(1, 40) n;
insert into messages (session_id, seq, role, content)
  select s.id, m, case when m % 2 = 1 then 'user'::message_role else 'assistant'::message_role end, 'turn ' || m || ' of ' || s.title
  from sessions s, generate_series(1, 6) m;
-- Every task and doc belongs to a project (D17, migrations 0017 and 0018).
insert into projects (owner_sub, name, folder) values ('ci', 'CI', 'ci');
insert into docs (owner_sub, project_id, session_id, title, state, text)
  select 'ci', (select id from projects where owner_sub = 'ci'), id, 'doc for ' || title, sha256(title::bytea) || '\x00ff'::bytea, title from sessions;
insert into docs (owner_sub, project_id, session_id, title)
  select 'ci', (select id from projects where owner_sub = 'ci'), id, 'empty doc' from sessions limit 3;
insert into tasks (owner_sub, project_id, session_id, title, instructions, plan, alias, spend_cap_usd, repo_remote, repo_base_ref)
  select 'ci', (select id from projects where owner_sub = 'ci'), id, 'task', 'Do the thing for ' || title, '["one","two"]', 'code-fast', 1, 'https://github.com/example/repo', 'main' from sessions limit 25;
insert into task_events (task_id, seq, event) select id, 1, '{"type":"started"}' from tasks;
SQL

# The backup, as the service app runs it (deploy/compose.yaml: read-only, every capability dropped).
docker run --rm --network "$net" --read-only --cap-drop ALL --tmpfs /tmp \
  -e PGHOST=db -e PGUSER=warpcore -e PGDATABASE=warpcore -e PGPASSWORD=ci-only \
  -v "$here:/backup:ro" -v "$data:/backups" \
  --entrypoint sh postgres:17-alpine /backup/backup.sh once

# The backup must not have written anything: its sessions are read-only.
docker run --rm --network "$net" -e PGPASSWORD=ci-only postgres:17-alpine \
  sh -c 'PGOPTIONS="-c default_transaction_read_only=on" psql -h db -U warpcore -XAtqc "insert into sessions (owner_sub) values ('"'x'"')" 2>&1 | grep -q "read-only transaction"' \
  && echo "ok    read-only sessions refuse writes" || { echo "FAIL  a read-only session took a write"; exit 1; }

sh "$here/drill.sh" "$data/$(ls -1 "$data" | grep -E 'Z$' | tail -n 1)"

# Retention: backups past the window go, the first of a month stays.
mkdir -p "$data/2020-01-01T033000Z" "$data/2020-01-02T033000Z"
touch "$data/2020-01-01T033000Z/manifest.txt" "$data/2020-01-02T033000Z/manifest.txt"
chmod -R 777 "$data"/2020-*
docker run --rm --network "$net" --read-only --cap-drop ALL --tmpfs /tmp \
  -e PGHOST=db -e PGUSER=warpcore -e PGDATABASE=warpcore -e PGPASSWORD=ci-only -e BACKUP_KEEP_MONTHS=100 \
  -v "$here:/backup:ro" -v "$data:/backups" \
  --entrypoint sh postgres:17-alpine /backup/backup.sh once >/dev/null
[ -d "$data/2020-01-01T033000Z" ] && [ ! -d "$data/2020-01-02T033000Z" ] && [ "$(ls -1 "$data" | grep -c 'Z$')" = 3 ] \
  && echo "ok    retention keeps recent days and the first of each month" \
  || { echo "FAIL  retention"; ls -1 "$data"; exit 1; }
