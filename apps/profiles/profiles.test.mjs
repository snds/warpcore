// Every test works in its own temporary home folder and passes an env of its own, so nothing here can reach the
// real ~/.claude or ~/.codex.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { main } from "./cli.mjs";
import { codexDirect, codexGateway, diffKeys, locations, parseKeySource, readKey, status, switchTo } from "./profiles.mjs";

const SECRET = "sk-test-3f9c1a-never-written-anywhere";
const HELPER = '"node" "/opt/warpcore/apps/profiles/cli.mjs" key';
const URL = "https://gateway.example.ts.net";
const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.mjs");

let home;
let env;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "warpcore-profiles-"));
  env = { WARPCORE_GATEWAY_KEY: SECRET };
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const at = () => locations({ home, env });
const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const everythingWritten = () => {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, name.name);
      if (name.isDirectory()) walk(path);
      else out.push(readFileSync(path, "utf8"));
    }
  };
  walk(home);
  return out.join("\n");
};
const gateway = (extra = {}) => switchTo("gateway", { home, env, helper: HELPER, flags: { url: URL, key: "env:WARPCORE_GATEWAY_KEY", ...extra }, now: Date.parse("2026-11-08T12:00:00Z") });
const direct = () => switchTo("direct", { home, env, helper: HELPER, now: Date.parse("2026-11-08T13:00:00Z") });

const CLAUDE_BEFORE = { model: "opus", permissions: { allow: ["Bash(git status)"] }, env: { DISABLE_TELEMETRY: "1", ANTHROPIC_MODEL: "claude-opus-5-5" }, apiKeyHelper: "~/bin/my-own-helper" };
const CODEX_BEFORE = `model = "gpt-5.5"
profile = "work"
approval_policy = "on-request"

[profiles.work]
model = "gpt-5.5"

[mcp_servers.docs]
command = "docs-mcp"
`;

describe("gateway", () => {
  it("sets only the keys it owns in Claude Code's settings", () => {
    put(at().claude, JSON.stringify(CLAUDE_BEFORE));
    gateway();
    const after = JSON.parse(readFileSync(at().claude, "utf8"));
    assert.deepEqual(after.permissions, CLAUDE_BEFORE.permissions);
    assert.equal(after.model, "opus");
    assert.equal(after.env.DISABLE_TELEMETRY, "1");
    assert.equal(after.env.ANTHROPIC_BASE_URL, URL);
    assert.equal(after.env.ANTHROPIC_MODEL, "coding");
    assert.equal(after.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, "general");
    assert.equal(after.env.ANTHROPIC_DEFAULT_OPUS_MODEL, "strongest");
    assert.equal(after.apiKeyHelper, `${HELPER} env:WARPCORE_GATEWAY_KEY`);
    assert.deepEqual(diffKeys(CLAUDE_BEFORE, after).sort(), ["apiKeyHelper", "env.ANTHROPIC_BASE_URL", "env.ANTHROPIC_DEFAULT_HAIKU_MODEL", "env.ANTHROPIC_DEFAULT_OPUS_MODEL", "env.ANTHROPIC_DEFAULT_SONNET_MODEL", "env.ANTHROPIC_MODEL"]);
  });

  it("adds a Codex profile and provider, and selects it, leaving the rest of the file", () => {
    put(at().codex, CODEX_BEFORE);
    gateway();
    const after = readFileSync(at().codex, "utf8");
    assert.match(after, /^profile = "warpcore-gateway" # warpcore-profile$/m);
    assert.doesNotMatch(after, /^profile = "work"$/m);
    assert.match(after, /\[profiles\.work\]\nmodel = "gpt-5\.5"/);
    assert.match(after, /\[mcp_servers\.docs\]/);
    assert.match(after, /\[model_providers\.warpcore\][\s\S]*base_url = "https:\/\/gateway\.example\.ts\.net\/v1"[\s\S]*env_key = "WARPCORE_GATEWAY_KEY"/);
    // The top-level line stays above every table, or TOML would read it as part of one.
    assert.ok(after.indexOf("profile = ") < after.indexOf("["));
  });

  it("never writes the key, only where it comes from", () => {
    put(at().claude, JSON.stringify(CLAUDE_BEFORE));
    put(at().codex, CODEX_BEFORE);
    gateway();
    gateway();
    direct();
    assert.ok(!everythingWritten().includes(SECRET));
  });

  it("refuses something that looks like a key instead of a source", () => {
    assert.throws(() => gateway({ key: SECRET }), /never the key itself/);
    assert.throws(() => parseKeySource("env:not a name"), /Not an environment variable/);
    assert.equal(existsSync(at().claude), false);
  });

  it("remembers the address and source, so the next switch needs no flags", () => {
    gateway();
    direct();
    switchTo("gateway", { home, env, helper: HELPER });
    assert.equal(JSON.parse(readFileSync(at().claude, "utf8")).env.ANTHROPIC_BASE_URL, URL);
    assert.throws(() => switchTo("gateway", { home: mkdtempSync(join(tmpdir(), "warpcore-empty-")), env, helper: HELPER }), /--url/);
  });

  it("warns when an API key in Claude Code's env would win over the gateway's", () => {
    put(at().claude, JSON.stringify({ env: { ANTHROPIC_API_KEY: "x" } }));
    const result = gateway();
    assert.match(result.notes.join("\n"), /ANTHROPIC_API_KEY is set/);
  });
});

describe("direct", () => {
  it("puts back exactly what was there, after any number of switches", () => {
    put(at().claude, `${JSON.stringify(CLAUDE_BEFORE, null, 2)}\n`);
    put(at().codex, CODEX_BEFORE);
    gateway();
    gateway({ model: "general" });
    direct();
    assert.deepEqual(JSON.parse(readFileSync(at().claude, "utf8")), CLAUDE_BEFORE);
    assert.equal(readFileSync(at().codex, "utf8"), CODEX_BEFORE);
  });

  it("keeps what changed meanwhile in keys it doesn't own", () => {
    put(at().claude, JSON.stringify(CLAUDE_BEFORE));
    gateway();
    const during = JSON.parse(readFileSync(at().claude, "utf8"));
    during.permissions.allow.push("Bash(ls)");
    writeFileSync(at().claude, JSON.stringify(during));
    direct();
    const after = JSON.parse(readFileSync(at().claude, "utf8"));
    assert.deepEqual(after.permissions.allow, ["Bash(git status)", "Bash(ls)"]);
    assert.equal(after.env.ANTHROPIC_MODEL, "claude-opus-5-5");
    assert.equal(after.env.ANTHROPIC_BASE_URL, undefined);
  });

  it("removes files the gateway created", () => {
    gateway();
    assert.ok(existsSync(at().claude) && existsSync(at().codex));
    direct();
    assert.equal(existsSync(at().claude), false);
    assert.equal(existsSync(at().codex), false);
  });

  it("does nothing to settings that were never switched", () => {
    put(at().claude, JSON.stringify(CLAUDE_BEFORE));
    put(at().codex, CODEX_BEFORE);
    const result = direct();
    assert.deepEqual(result.changes.map((change) => change.changed), [false, false]);
  });
});

describe("safety", () => {
  it("--dry-run writes nothing", () => {
    put(at().claude, JSON.stringify(CLAUDE_BEFORE));
    const result = switchTo("gateway", { home, env, helper: HELPER, dryRun: true, flags: { url: URL, key: "env:WARPCORE_GATEWAY_KEY" } });
    assert.equal(result.changes[0].changed, true);
    assert.deepEqual(JSON.parse(readFileSync(at().claude, "utf8")), CLAUDE_BEFORE);
    assert.equal(existsSync(at().codex), false);
    assert.equal(existsSync(at().state), false);
  });

  it("backs each file up before changing it, keeping the newest five", () => {
    put(at().claude, JSON.stringify(CLAUDE_BEFORE));
    for (let i = 0; i < 7; i++) {
      switchTo(i % 2 ? "direct" : "gateway", { home, env, helper: HELPER, flags: { url: URL, key: "env:WARPCORE_GATEWAY_KEY" }, now: Date.UTC(2026, 10, 8, 12, i) });
    }
    const backups = readdirSync(dirname(at().claude)).filter((name) => name.includes(".warpcore-backup-"));
    assert.equal(backups.length, 5);
    // Each holds the file as it was just before a switch: alternately on the gateway and not.
    const urls = backups.sort().map((name) => JSON.parse(readFileSync(join(dirname(at().claude), name), "utf8")).env?.ANTHROPIC_BASE_URL);
    assert.deepEqual(urls, [undefined, URL, undefined, URL, undefined]);
  });

  it("follows CLAUDE_CONFIG_DIR and CODEX_HOME", () => {
    env.CLAUDE_CONFIG_DIR = join(home, "elsewhere", "claude");
    env.CODEX_HOME = join(home, "elsewhere", "codex");
    gateway();
    assert.ok(existsSync(join(home, "elsewhere", "claude", "settings.json")));
    assert.ok(existsSync(join(home, "elsewhere", "codex", "config.toml")));
    assert.equal(existsSync(join(home, ".claude")), false);
  });

  it("switches one tool with --only", () => {
    switchTo("gateway", { home, env, helper: HELPER, tools: ["codex"], flags: { url: URL, key: "env:WARPCORE_GATEWAY_KEY" } });
    assert.equal(existsSync(at().claude), false);
    assert.equal(status({ home, env }).codex.mode, "gateway");
  });
});

describe("Codex config text", () => {
  it("adds a profile line to a file without one, and takes it away again", () => {
    const { next, before } = codexGateway('model = "x"\n', { url: URL, key: "env:K", model: "coding" });
    assert.match(next, /^profile = "warpcore-gateway" # warpcore-profile\nmodel = "x"/);
    assert.equal(codexDirect(next, before), 'model = "x"\n');
  });

  it("tells a key file apart, since Codex only reads env vars", () => {
    const { next, keyFromFile } = codexGateway("", { url: URL, key: "file:/keys/gateway", model: "coding" });
    assert.equal(keyFromFile, true);
    assert.match(next, /env_key = "WARPCORE_GATEWAY_KEY"/);
    assert.doesNotMatch(next, /\/keys\/gateway/);
  });
});

describe("the key helper", () => {
  it("reads from an env var or a file", () => {
    const file = join(home, "key");
    writeFileSync(file, `${SECRET}\n`);
    assert.equal(readKey("env:WARPCORE_GATEWAY_KEY", env), SECRET);
    assert.equal(readKey(`file:${file}`, env), SECRET);
    assert.throws(() => readKey("env:MISSING", env), /MISSING isn't set/);
  });

  it("prints only into a pipe, for Claude Code", () => {
    const piped = execFileSync(process.execPath, [cli, "key", "env:WARPCORE_GATEWAY_KEY"], { env: { ...env, PATH: process.env.PATH }, encoding: "utf8" });
    assert.equal(piped, SECRET);
    const lines = [];
    assert.equal(main(["key", "env:WARPCORE_GATEWAY_KEY"], { out: (l) => lines.push(l), err: (l) => lines.push(l), env, stdoutIsTTY: true }), 2);
    assert.ok(!lines.join("\n").includes(SECRET));
  });
});

describe("the command", () => {
  const run = (...argv) => {
    const lines = [];
    const code = main([...argv, "--home", home], { out: (l) => lines.push(l), err: (l) => lines.push(l), env });
    return { code, text: lines.join("\n") };
  };

  it("switches with one command and says what it did, never the key", () => {
    const first = run("gateway", "--url", URL, "--key", "env:WARPCORE_GATEWAY_KEY");
    assert.equal(first.code, 0);
    assert.match(first.text, /Claude Code: changed .*ANTHROPIC_BASE_URL/);
    assert.match(first.text, /Codex: changed/);
    assert.match(run("status").text, /Claude Code\s+gateway[\s\S]*Codex\s+gateway[\s\S]*key from env:WARPCORE_GATEWAY_KEY/);
    assert.match(run("direct").text, /Claude Code: changed/);
    assert.match(run("status").text, /Claude Code\s+direct/);
    assert.ok(!`${first.text}${run("status").text}`.includes(SECRET));
  });

  it("explains bad input", () => {
    assert.equal(run("gateway").code, 2);
    assert.equal(run("gateway", "--only", "cursor").code, 2);
    assert.equal(run("teleport").code, 2);
  });
});
