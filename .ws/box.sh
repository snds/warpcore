#!/bin/sh
# Runs one of Warpcore's checks in the workspace's sealed Linux box (.ws/checks.json).
# `setup` prepares the box once; every other call runs its arguments with the same Node as CI.
set -eu
node_dir=$HOME/node22
pg_data=$HOME/pg
PATH=$node_dir/node_modules/.bin:$(ls -d /usr/lib/postgresql/*/bin | tail -1):$PATH
export PATH TEST_DATABASE_URL=postgres://postgres:ci-only@127.0.0.1:5432/postgres
if [ "${1:-}" = setup ]; then
  # The perf ratchet compares with the commit before this one, and on a merge reads the messages of every commit merged.
  git fetch --quiet --unshallow origin "$(git rev-parse HEAD)" || echo "no earlier commit to compare budgets with"
  mkdir -p "$node_dir" && npm install --silent --no-audit --no-fund --prefix "$node_dir" "node@$(cat .nvmrc)"
  echo ci-only > "$HOME/pgpass"
  initdb -D "$pg_data" -U postgres --auth=scram-sha-256 --pwfile="$HOME/pgpass" > /dev/null
  pg_ctl -D "$pg_data" -o "-c listen_addresses=127.0.0.1 -c unix_socket_directories=$HOME" -l "$HOME/pg.log" -w start
  node --version
  exec pnpm install --frozen-lockfile
fi
exec "$@"
