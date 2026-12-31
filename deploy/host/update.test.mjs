// The updater on the server (update.sh), run for real against real git repos, with stand-ins for docker, curl and
// update_cron that keep which version each container runs in files. `node --test deploy/host/update.test.mjs`
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "update.sh");
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

let root, data, env, src, work;
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const at = (...parts) => join(root, ...parts);
const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const status = () => Object.fromEntries(read(join(data, "updater/status/status")).split("\n").filter((l) => l && !l.startsWith("history=")).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const history = () => read(join(data, "updater/status/status")).split("\n").filter((l) => l.startsWith("history=")).map((l) => l.slice(8).split("|"));
const running = (name = "api") => read(at("state", name, "version")).trim();
const calls = () => read(at("calls"));
const request = (name, text) => writeFileSync(join(data, "updater/requests", name), text);

const DOCKER = `#!/bin/bash
S="$FAKE/state"
echo "docker $*" >> "$FAKE/calls"
last="\${!#}"; name=\${last#warpcore-}; name=\${name%-1}
case "$1" in
  info) [ -f "$FAKE/docker-down" ] && exit 1; echo "$FAKE" ;;
  ps) ;;
  logs) echo "api log" ;;
  builder) ;;
  restart) ;;
  exec) [ -f "$FAKE/backup-fails" ] && exit 1; echo '{"backup":"done","at":"x","name":"2026-12-29T010203Z","kb":1}'; echo '{"backup":"pruned","at":"x","name":"2026-12-15T010203Z"}' ;;
  tag) cp "$FAKE/images/$(basename "$2")" "$FAKE/images/$(basename "$3")" ;;
  image) [ "$2" = rm ] || { [ -f "$FAKE/images/$last" ] && cat "$FAKE/images/$last"; } ;;
  inspect)
    [ -d "$S/$name" ] || exit 1
    case "$3" in
      *Labels*) cat "$S/$name/version" ;;
      *State*) echo "true false" ;;
      *Config.Image*) echo "ghcr.io/snds/warpcore-$name:main" ;;
      *Image*) cat "$S/$name/image" ;;
    esac ;;
  compose)
    case " $* " in
      *" config "*) [ ! -f "$FAKE/config-fails" ] ;;
      *" build "*) [ -f "$FAKE/build-fails" ] && exit 1
        for n in web api sandbox; do echo "$WARPCORE_VERSION" > "$FAKE/images/warpcore-$n:main"; echo "$WARPCORE_VERSION" > "$FAKE/images/$WARPCORE_VERSION"; done ;;
      *" up "*) for n in web api sandbox; do cp "$FAKE/images/warpcore-$n:main" "$S/$n/image"; echo "$WARPCORE_VERSION" > "$S/$n/version"; done ;;
    esac ;;
esac
`;
const CURL = `#!/bin/bash
url="\${!#}"
case "$url" in
  https://feed/*) [ -f "$FAKE/feed" ] && cat "$FAKE/feed" ;;
  */api/health) v=$(cat "$FAKE/state/api/image"); [ "$v" = "$(cat "$FAKE/broken" 2>/dev/null)" ] && exit 22; echo "{\\"version\\":\\"$v\\"}" ;;
  *) ;;
esac
`;

/** A commit of main, one minute after the last. Returns its version. */
let minute = 0;
function commit(files = {}) {
  const when = `2026-12-28T10:${String(++minute).padStart(2, "0")}:00Z`;
  for (const [path, text] of Object.entries({ "note.txt": when, ...files })) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), text);
  }
  git(work, "add", "-A");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x"], { cwd: work, env: { ...process.env, GIT_COMMITTER_DATE: when } });
  git(work, "push", "-q", "origin", "HEAD:main");
  return `0.1.0-main.${when.replace(/\D/g, "")}`;
}
const publish = (version, sha = git(work, "rev-parse", "HEAD")) => writeFileSync(at("feed"), `${JSON.stringify({ app: "warpcore", version, commit: sha }, null, 2)}\n`);
/** Answers the script as the API does: free, or not. */
function answer(free) {
  writeFileSync(at("bin/sleep"), `#!/bin/bash
a=$(sed -n 's/^ask=//p' "$WARPCORE_DATA/updater/status/status" 2>/dev/null)
[ -z "$a" ] || printf 'id=%s\\nfree=%s\\n' "$a" "${free ? 1 : 0}" > "$WARPCORE_DATA/updater/requests/free"
exec /bin/sleep 0.01
`);
  chmodSync(at("bin/sleep"), 0o755);
}
function tick(extra = {}) {
  const r = spawnSync("bash", [SCRIPT, "tick"], { env: { ...env, ...extra }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
}

let first;
beforeEach(() => {
  minute = 0;
  root = mkdtempSync(join(tmpdir(), "warpcore-update-"));
  made.push(root);
  data = at("data");
  src = join(data, "src");
  work = at("work");
  for (const dir of ["bin", "state/web", "state/api", "state/sandbox", "images", "data/updater/status", "data/updater/requests", "run"]) mkdirSync(at(dir), { recursive: true });
  for (const [name, text] of [["docker", DOCKER], ["curl", CURL], ["update_cron", "#!/bin/bash\ntouch \"$FAKE/cron-loaded\"\n"], ["chown", "#!/bin/bash\n"]]) {
    writeFileSync(at("bin", name), text);
    chmodSync(at("bin", name), 0o755);
  }
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", at("origin.git")]);
  execFileSync("git", ["clone", "-q", at("origin.git"), work], { stdio: "ignore" });
  mkdirSync(join(work, "deploy/host"), { recursive: true });
  cpSync(SCRIPT, join(work, "deploy/host/update.sh"));
  cpSync(join(dirname(SCRIPT), "../version.sh"), join(work, "deploy/version.sh"));
  first = commit({ "package.json": '{\n  "version": "0.1.0",\n}\n', "deploy/warpcore.yaml": "name: warpcore\n" });
  execFileSync("git", ["clone", "-q", at("origin.git"), src], { stdio: "ignore" });
  for (const n of ["web", "api", "sandbox"]) {
    writeFileSync(at("state", n, "version"), `${first}\n`);
    writeFileSync(at("state", n, "image"), `${first}\n`);
    writeFileSync(at("images", `warpcore-${n}:main`), `${first}\n`);
  }
  writeFileSync(at("images", first), `${first}\n`);
  publish(first);
  env = { PATH: process.env.PATH, HOME: root, FAKE: root, WARPCORE_TEST_PATH: at("bin"), WARPCORE_DATA: data, WARPCORE_FEED: "https://feed/latest.json", WARPCORE_RUN: at("run"), WARPCORE_CRON: at("warpcore.cron"), WARPCORE_PAUSE: "0.01", WARPCORE_LOOKS: "3", WARPCORE_HEALTH_TRIES: "2" };
  answer(true);
});

test("up to date: nothing is touched", () => {
  tick();
  assert.equal(status().state, "up_to_date");
  assert.doesNotMatch(calls(), /compose|backup/);
});

test("a ready version goes in by itself: built, held, backed up, swapped, and the old one kept", () => {
  const next = commit();
  publish(next);
  tick();
  assert.equal(running(), next);
  assert.equal(git(src, "rev-parse", "HEAD"), git(work, "rev-parse", "HEAD"));
  const s = status();
  assert.deepEqual([s.state, s.version, s.previous, s.hold, s.ask], ["up_to_date", next, first, "0", ""]);
  assert.deepEqual(history()[0].slice(1), [first, next, "updated", "2026-12-29T010203Z", "1", ""]);
  const order = ["build", "exec warpcore-backup-1", "up -d --no-build", "restart warpcore-web-1"].map((c) => calls().indexOf(c));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order.every((i) => i > 0));
  assert.doesNotMatch(calls(), /remove-orphans/);
});

test("merged but not ready stays out, and so does a version that isn't on main", () => {
  commit();
  tick();
  assert.equal(running(), first);
  git(work, "checkout", "-qb", "other");
  writeFileSync(join(work, "x"), "x");
  git(work, "add", "-A");
  git(work, "commit", "-qm", "unmerged");
  git(work, "push", "-q", "origin", "other");
  git(src, "fetch", "-q", "origin", "other");
  publish("0.1.0-main.20270101000000");
  request("request", "id=aaaaaaaa-1\naction=update\n");
  tick();
  assert.equal(running(), first);
  assert.equal(status().error, "The newest version doesn't follow from this one.");
});

test("a database change waits for the owner, then goes in when asked, with no going back offered", () => {
  const next = commit({ "apps/api/drizzle/0001_x.sql": "alter table x" });
  publish(next);
  tick();
  assert.deepEqual([running(), status().state, status().database], [first, "available", "1"]);
  request("request", "id=aaaaaaaa-1\naction=update\n");
  tick();
  assert.deepEqual([running(), status().previous, history()[0][5]], [next, "", "0"]);
});

test("the owner's choice: by hand, or only in the window", () => {
  const next = commit();
  publish(next);
  request("policy", "auto_check=1\nmode=manual\n");
  tick();
  assert.equal(running(), first);
  const hour = new Date().getHours();
  const hh = (h) => `${String((h + 24) % 24).padStart(2, "0")}:00`;
  request("policy", `auto_check=1\nmode=window\nfrom=${hh(hour + 2)}\nto=${hh(hour + 4)}\n`);
  tick();
  assert.equal(running(), first);
  request("policy", `auto_check=1\nmode=window\nfrom=${hh(hour - 1)}\nto=${hh(hour + 2)}\n`);
  tick();
  assert.equal(running(), next);
});

test("while work is running it waits, and a build that's done isn't done again", () => {
  const next = commit();
  publish(next);
  answer(false);
  request("request", "id=aaaaaaaa-1\naction=update\n");
  tick();
  assert.deepEqual([running(), status().state, status().want], [first, "waiting", "update"]);
  answer(true);
  tick();
  assert.equal(running(), next);
  assert.equal(calls().match(/ build\n/g).length, 1);
});

test("a version that doesn't start goes back, says so, and isn't tried again by itself", () => {
  const next = commit();
  publish(next);
  writeFileSync(at("broken"), next);
  tick();
  assert.deepEqual([running(), read(at("state/api/image")).trim()], [first, first]);
  assert.equal(git(src, "rev-parse", "HEAD"), git(work, "rev-parse", "HEAD~1"));
  const s = status();
  assert.deepEqual([s.state, s.offered, s.skip], ["rolled_back", next, next]);
  assert.match(s.error, /went back to the version before/);
  rmSync(at("broken"));
  tick();
  assert.deepEqual([running(), status().state], [first, "rolled_back"]);
  // Asked for, it tries again; and a newer one goes in by itself.
  const newer = commit();
  publish(newer);
  writeFileSync(join(data, "updater/status/status"), read(join(data, "updater/status/status")).replace(/^checked=.*$/m, "checked=0"));
  tick();
  assert.equal(running(), newer);
});

for (const [what, file, says] of [
  ["the backup", "backup-fails", /backup didn't finish/],
  ["the build", "build-fails", /didn't build/],
  ["a missing setting", "config-fails", /setting this server doesn't have/],
]) {
  test(`${what} stops it before anything changes`, () => {
    const next = commit();
    publish(next);
    writeFileSync(at(file), "");
    tick();
    assert.equal(running(), first);
    assert.match(status().error, says);
    assert.equal(git(src, "rev-parse", "HEAD"), git(work, "rev-parse", "HEAD~1"));
    assert.equal(status().hold, "0");
    assert.doesNotMatch(calls(), / up -d/);
  });
}

test("Warpcore not saying whether work is running stops it too", () => {
  publish(commit());
  writeFileSync(at("bin/sleep"), "#!/bin/bash\nexit 0\n");
  tick();
  assert.equal(running(), first);
  assert.match(status().error, /didn't say whether work is running/);
});

test("Roll back goes to the kept version, and what it left doesn't come back by itself", () => {
  const next = commit();
  publish(next);
  tick();
  request("request", "id=aaaaaaaa-1\naction=rollback\n");
  tick();
  assert.deepEqual([running(), status().state, status().offered], [first, "available", next]);
  assert.equal(history()[0][3], "rollback");
  tick();
  assert.equal(running(), first);
  request("request", "id=aaaaaaaa-2\naction=update\n");
  tick();
  assert.equal(running(), next);
});

test("the server going down part way: picked up on the next look", () => {
  const next = commit();
  publish(next);
  request("policy", "mode=manual\n");
  tick();
  const old = git(src, "rev-parse", "HEAD");
  const set = (values) => {
    let s = read(join(data, "updater/status/status"));
    for (const [k, v] of Object.entries(values)) s = s.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`);
    writeFileSync(join(data, "updater/status/status"), s);
  };
  for (const n of ["web", "api", "sandbox"]) cpSync(at("images", first), at("images", `warpcore-previous-${n}`));
  git(src, "fetch", "-q");
  git(src, "merge", "-q", "--ff-only", "origin/main");
  set({ state: "updating", step: "recreate", hold: 1, base: old, base_version: first, previous: first, previous_commit: old, built: git(work, "rev-parse", "HEAD") });
  // Docker isn't up yet: it waits rather than guesses.
  writeFileSync(at("docker-down"), "");
  tick();
  assert.equal(status().state, "updating");
  rmSync(at("docker-down"));
  tick();
  assert.deepEqual([running(), status().state, status().hold], [first, "rolled_back", "0"]);
  assert.equal(git(src, "rev-parse", "HEAD"), old);
});

test("what the API writes is matched, never run or followed", () => {
  publish(commit());
  request("policy", "mode=manual\n");
  request("request", `id=$(touch ${at("owned")})\naction=update\n`);
  tick();
  request("request", "id=aaaaaaaa-1\naction=update; reboot\n");
  tick();
  rmSync(join(data, "updater/requests/request"));
  writeFileSync(at("elsewhere"), "id=aaaaaaaa-9\naction=update\n");
  symlinkSync(at("elsewhere"), join(data, "updater/requests/request"));
  tick();
  assert.equal(running(), first);
  assert.ok(!existsSync(at("owned")));
});

test("setup, once: a database change too, the schedule kept on /boot, and it can run twice", () => {
  const next = commit({ "apps/api/drizzle/0001_x.sql": "alter table x" });
  publish(next);
  rmSync(join(data, "updater"), { recursive: true });
  const r = spawnSync("bash", [SCRIPT, "setup-run"], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(running(), next);
  assert.match(read(at("warpcore.cron")), /^\* \* \* \* \* \[ -f .*update\.sh \] && bash .*update\.sh tick > \/dev\/null 2>&1$/m);
  assert.ok(existsSync(at("cron-loaded")));
  assert.equal(spawnSync("bash", [SCRIPT, "setup-run"], { env, encoding: "utf8" }).status, 0);
});
