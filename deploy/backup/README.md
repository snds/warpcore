# Backups

The `backup` service in `deploy/compose.yaml` backs up Warpcore's database once a night, at
`BACKUP_AT` in `TZ` (03:30 by default), and as soon as it starts when the newest backup is over
26 hours old. It only reads: every session it opens is read-only.

Backups stay on the server, in `$WARPCORE_DATA/backups` (`/mnt/user/appdata/warpcore/backups`).
Nothing copies them anywhere else, so a lost array loses them too.

| In each folder | What it is |
|---|---|
| `warpcore.dump` | `pg_dump -Fc` of the whole database: sessions, messages, docs with their Yjs state, tasks, sources |
| `docs.csv.gz` | each doc's Yjs state as base64, to get one doc back without a full restore |
| `brain.tar.gz` | each person's notes (T2.3): the `brain` volume's files. To get them back, stop the API and untar into the volume |
| `manifest.txt` | row counts before and after the dump, five sample rows per table with hashes, checksums |

Folders are named by UTC time, such as `2026-11-08T032636Z`. A folder is only named once the
dump has been written and read back; a half-written one is `.partial-…` and is cleaned up.

**Kept:** every backup from the last `BACKUP_KEEP_DAYS` (14), and the first of each month for
`BACKUP_KEEP_MONTHS` (6).

**Health:** the container is unhealthy when the newest backup is over 26 hours old.
`docker logs warpcore-backup-1` has one JSON line per backup, prune and failure.

## Back up now

```sh
docker compose -f deploy/compose.yaml exec backup sh /backup/backup.sh once
```

## Drill

Restores a backup into a throwaway Postgres with no network, checks that sessions, docs, tasks,
messages and task events come back by count and by sample, and removes it. It never connects to
the live database. Run it on the server after each deploy that changes the schema, and monthly.

```sh
deploy/backup/drill.sh                     # the newest backup
deploy/backup/drill.sh /mnt/user/appdata/warpcore/backups/2026-11-08T032636Z
```

CI runs `ci-drill.sh` on every push: a seeded database, a backup exactly as the service takes it,
the drill, a check that the backup's sessions refuse writes, and retention.

## Restore for real

This replaces the live database. Ask first, and take a fresh backup before it.

```sh
cd /mnt/user/appdata/warpcore/src
docker compose -f deploy/compose.yaml exec backup sh /backup/backup.sh once
docker compose -f deploy/compose.yaml stop api web
B=/mnt/user/appdata/warpcore/backups/<folder>
docker run --rm --network warpcore_default -v "$B:/restore:ro" -v "$PWD/deploy/backup:/backup:ro" \
  -e PGHOST=db -e PGUSER=warpcore -e PGDATABASE=warpcore \
  -e PGPASSWORD="$(sed -n 's/^POSTGRES_PASSWORD=//p' deploy/.env)" \
  postgres:17-alpine sh /backup/restore.sh /restore --replace
docker compose -f deploy/compose.yaml start api web
```

`restore.sh` checks the manifest's checksums first, restores in one transaction (so a failure
leaves the database as it was), and refuses a database that has tables unless given `--replace`.
The API brings the schema forward when it starts, so an older backup works with newer code.

To get one doc's state back, take its row from `docs.csv.gz` and decode the last column from base64.
