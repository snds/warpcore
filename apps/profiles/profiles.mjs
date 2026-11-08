// Switches Claude Code and Codex between "gateway" (Warpcore's model gateway) and "direct" (the provider itself).
//
// It owns a few settings and nothing else:
//   Claude Code, settings.json: apiKeyHelper, and in env: ANTHROPIC_BASE_URL, ANTHROPIC_MODEL and the three
//     ANTHROPIC_DEFAULT_*_MODEL keys.
//   Codex, config.toml: the top-level `profile` line, [profiles.warpcore-gateway] and [model_providers.warpcore].
// What those settings held before "gateway" is kept in the state file, and "direct" puts it back.
//
// It never holds a key. A key source is a name: `env:NAME` or `file:/path`. Claude Code is given an apiKeyHelper
// that reads the source when it needs the key; Codex is given the env var's name (`env_key`), which it reads itself.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export const TOOLS = ["claude", "codex"];
const CLAUDE_ENV_KEYS = ["ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL"];
/** Set elsewhere, these beat apiKeyHelper, so the gateway would get the wrong key. */
const CLAUDE_KEY_OVERRIDES = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];
const CODEX_PROFILE = "warpcore-gateway";
const CODEX_PROVIDER = "warpcore";
const BLOCK_START = "# >>> warpcore profiles (managed: edit with warpcore-profile) >>>";
const BLOCK_END = "# <<< warpcore profiles <<<";
const PROFILE_LINE = /^profile\s*=.*$/m;
const MANAGED_MARK = " # warpcore-profile";
const KEEP_BACKUPS = 5;

/** Where each tool keeps its settings, honouring the tools' own overrides. */
export function locations({ home = homedir(), env = process.env } = {}) {
  const claudeDir = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  const codexDir = env.CODEX_HOME || join(home, ".codex");
  const warpcoreDir = join(home, ".warpcore");
  return {
    claude: join(claudeDir, "settings.json"),
    codex: join(codexDir, "config.toml"),
    config: join(warpcoreDir, "profiles.json"),
    state: join(warpcoreDir, "profiles-state.json"),
  };
}

/** `env:NAME` or `file:/path`. Throws on anything else, so a pasted key is refused rather than stored. */
export function parseKeySource(source) {
  const match = /^(env|file):(.+)$/.exec(source ?? "");
  if (!match) throw new UsageError(`A key source is env:NAME or file:/path, never the key itself. Got ${source ? "something else" : "nothing"}.`);
  const [, kind, ref] = match;
  if (kind === "env" && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) throw new UsageError(`Not an environment variable name: ${ref}`);
  return { kind, ref };
}

/** Reads a key for Claude Code's apiKeyHelper. Only that helper calls this. */
export function readKey(source, env = process.env) {
  const { kind, ref } = parseKeySource(source);
  const value = kind === "env" ? env[ref] : existsSync(ref) ? readFileSync(ref, "utf8") : undefined;
  if (!value?.trim()) throw new UsageError(kind === "env" ? `${ref} isn't set.` : `No key in ${ref}.`);
  return value.trim();
}

export class UsageError extends Error {
  name = "UsageError";
}

const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback);
const readText = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
const quoteShell = (value) => (/^[A-Za-z0-9_./:\\-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, "\\$1")}"`);
const tomlString = (value) => JSON.stringify(value);

/** The gateway's settings, from flags over what was saved before. */
export function gatewaySettings(saved, flags) {
  const settings = {
    url: flags.url ?? saved.url,
    key: flags.key ?? saved.key,
    model: flags.model ?? saved.model ?? "coding",
    smallModel: flags.smallModel ?? saved.smallModel ?? "general",
    strongModel: flags.strongModel ?? saved.strongModel ?? "strongest",
  };
  if (!settings.url) throw new UsageError("Give the gateway's address once with --url, such as --url https://gateway.example.ts.net.");
  if (!/^https?:\/\/[^\s]+$/.test(settings.url)) throw new UsageError(`Not an http(s) address: ${settings.url}`);
  settings.url = settings.url.replace(/\/+$/, "");
  if (!settings.key) throw new UsageError("Name where the key is once with --key env:NAME or --key file:/path.");
  parseKeySource(settings.key);
  return settings;
}

// ---------- Claude Code ----------

/** Claude Code's settings with the gateway's keys in, and what they held before. */
export function claudeGateway(current, settings, helper) {
  const next = structuredClone(current);
  const before = { apiKeyHelper: current.apiKeyHelper ?? null, env: Object.fromEntries(CLAUDE_ENV_KEYS.map((key) => [key, current.env?.[key] ?? null])) };
  next.apiKeyHelper = `${helper} ${quoteShell(settings.key)}`;
  next.env = {
    ...(current.env ?? {}),
    ANTHROPIC_BASE_URL: settings.url,
    ANTHROPIC_MODEL: settings.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: settings.strongModel,
    ANTHROPIC_DEFAULT_SONNET_MODEL: settings.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: settings.smallModel,
  };
  return { next, before };
}

/** Claude Code's settings as they were before the gateway, keeping everything changed since in other keys. */
export function claudeDirect(current, before) {
  const next = structuredClone(current);
  const restore = before ?? { apiKeyHelper: null, env: Object.fromEntries(CLAUDE_ENV_KEYS.map((key) => [key, null])) };
  if (restore.apiKeyHelper === null) delete next.apiKeyHelper;
  else next.apiKeyHelper = restore.apiKeyHelper;
  next.env = { ...(next.env ?? {}) };
  for (const key of CLAUDE_ENV_KEYS) {
    if (restore.env[key] === null) delete next.env[key];
    else next.env[key] = restore.env[key];
  }
  if (Object.keys(next.env).length === 0) delete next.env;
  return next;
}

const claudeMode = (settings) => (settings.env?.ANTHROPIC_BASE_URL && /warpcore-profile|profiles[\\/]cli\.mjs/.test(settings.apiKeyHelper ?? "") ? "gateway" : "direct");

// ---------- Codex ----------

const stripBlock = (text) => {
  const start = text.indexOf(BLOCK_START);
  const end = text.indexOf(BLOCK_END);
  if (start < 0 || end < start) return text;
  return (text.slice(0, start).replace(/\n+$/, "\n") + text.slice(end + BLOCK_END.length).replace(/^\n+/, "")).replace(/^\n+$/, "");
};

/** Top-level keys sit before the first table. Returns [head, rest]. */
const splitTop = (text) => {
  const at = text.search(/^\s*\[/m);
  return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at)];
};

/** Codex's config with the gateway profile in and selected, and the `profile` line it replaced. */
export function codexGateway(current, settings) {
  const keyEnv = parseKeySource(settings.key);
  const text = stripBlock(current ?? "");
  let [head, rest] = splitTop(text);
  const existing = PROFILE_LINE.exec(head)?.[0] ?? null;
  const before = existing && !existing.endsWith(MANAGED_MARK) ? existing : null;
  const line = `profile = ${tomlString(CODEX_PROFILE)}${MANAGED_MARK}`;
  head = existing ? head.replace(PROFILE_LINE, line) : `${line}\n${head}`;
  const block = [
    BLOCK_START,
    `[profiles.${CODEX_PROFILE}]`,
    `model = ${tomlString(settings.model)}`,
    `model_provider = ${tomlString(CODEX_PROVIDER)}`,
    "",
    `[model_providers.${CODEX_PROVIDER}]`,
    `name = "Warpcore gateway"`,
    `base_url = ${tomlString(`${settings.url}/v1`)}`,
    // Codex reads the key from this variable itself. A key file has no Codex equivalent: see the README.
    `env_key = ${tomlString(keyEnv.kind === "env" ? keyEnv.ref : "WARPCORE_GATEWAY_KEY")}`,
    `wire_api = "chat"`,
    BLOCK_END,
  ].join("\n");
  const body = `${head}${rest}`.replace(/\n*$/, "\n");
  return { next: `${body}\n${block}\n`, before: { profile: before }, keyFromFile: keyEnv.kind === "file" };
}

/** Codex's config without the gateway: the block gone and the `profile` line as it was. */
export function codexDirect(current, before) {
  if (current === null) return null;
  const text = stripBlock(current);
  const [head, rest] = splitTop(text);
  const existing = PROFILE_LINE.exec(head)?.[0];
  let nextHead = head;
  if (existing?.endsWith(MANAGED_MARK)) {
    nextHead = before?.profile ? head.replace(PROFILE_LINE, before.profile) : head.replace(/^profile\s*=.*\n?/m, "");
  }
  return `${nextHead}${rest}`.replace(/\n*$/, "\n").replace(/^\n+/, "");
}

const codexMode = (text) => (text && text.includes(BLOCK_START) && PROFILE_LINE.exec(splitTop(text)[0])?.[0]?.endsWith(MANAGED_MARK) ? "gateway" : "direct");

// ---------- files ----------

/** A copy beside the file, keeping the newest few. */
function backup(path, now) {
  if (!existsSync(path)) return null;
  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
  const copy = `${path}.warpcore-backup-${stamp}`;
  copyFileSync(path, copy);
  const prefix = `${basename(path)}.warpcore-backup-`;
  const old = readdirSync(dirname(path)).filter((name) => name.startsWith(prefix)).sort();
  for (const name of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) rmSync(join(dirname(path), name));
  return copy;
}

const wasMissing = (before) => before?.existed === false;

const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

/**
 * Plans a switch and, unless dryRun, makes it. Returns what changed per tool, for the CLI to print.
 * `helper` is the command Claude Code runs to read the key, without the source.
 */
export function switchTo(mode, { home, env, tools = TOOLS, flags = {}, dryRun = false, helper, now = Date.now() } = {}) {
  const at = locations({ home, env });
  const saved = readJson(at.config, {});
  const state = readJson(at.state, {});
  const previous = structuredClone(state);
  const settings = mode === "gateway" ? gatewaySettings(saved, flags) : null;
  const changes = [];
  const notes = [];

  if (tools.includes("claude")) {
    const current = readJson(at.claude, {});
    let next;
    if (mode === "gateway") {
      const planned = claudeGateway(current, settings, helper);
      next = planned.next;
      // Only the first switch records what was there; switching again keeps the original.
      if (claudeMode(current) !== "gateway") state.claude = { ...planned.before, existed: existsSync(at.claude) };
      const overriding = CLAUDE_KEY_OVERRIDES.filter((key) => current.env?.[key] || env?.[key]);
      if (overriding.length) notes.push(`Claude Code: ${overriding.join(" and ")} is set, and wins over the gateway's key. Unset it for the gateway profile.`);
    } else {
      // Never switched, and not on the gateway: these are the person's own settings, so leave them be.
      next = state.claude || claudeMode(current) === "gateway" ? claudeDirect(current, state.claude) : current;
      delete state.claude;
    }
    const changed = JSON.stringify(current) !== JSON.stringify(next);
    changes.push({ tool: "claude", path: at.claude, changed, keys: diffKeys(current, next) });
    // A file the gateway created goes again, rather than staying as an empty {}.
    const remove = mode === "direct" && wasMissing(previous.claude) && Object.keys(next).length === 0;
    if (changed && !dryRun) {
      backup(at.claude, now);
      if (remove) rmSync(at.claude);
      else write(at.claude, `${JSON.stringify(next, null, 2)}\n`);
    }
  }

  if (tools.includes("codex")) {
    const current = readText(at.codex);
    let next;
    if (mode === "gateway") {
      const planned = codexGateway(current, settings);
      next = planned.next;
      if (codexMode(current) !== "gateway") state.codex = { ...planned.before, existed: current !== null };
      if (planned.keyFromFile) notes.push(`Codex reads its key only from an environment variable. Set WARPCORE_GATEWAY_KEY from ${parseKeySource(settings.key).ref} in your shell's profile.`);
    } else {
      next = codexDirect(current, state.codex);
      delete state.codex;
    }
    const changed = (current ?? "") !== (next ?? "");
    changes.push({ tool: "codex", path: at.codex, changed, keys: changed ? ["profile", `profiles.${CODEX_PROFILE}`, `model_providers.${CODEX_PROVIDER}`] : [] });
    const remove = mode === "direct" && wasMissing(previous.codex) && !next?.trim();
    if (changed && !dryRun && next !== null) {
      backup(at.codex, now);
      if (remove) rmSync(at.codex);
      else write(at.codex, next);
    }
  }

  if (!dryRun) {
    if (settings) write(at.config, `${JSON.stringify(settings, null, 2)}\n`);
    write(at.state, `${JSON.stringify(state, null, 2)}\n`);
  }
  return { mode, dryRun, changes, notes };
}

/** Which profile each tool is on. */
export function status({ home, env } = {}) {
  const at = locations({ home, env });
  const saved = readJson(at.config, {});
  return {
    claude: { path: at.claude, mode: claudeMode(readJson(at.claude, {})) },
    codex: { path: at.codex, mode: codexMode(readText(at.codex)) },
    gateway: saved.url ? { url: saved.url, key: saved.key, model: saved.model, smallModel: saved.smallModel } : null,
  };
}

/** Dotted paths whose values differ. Values are never returned, so nothing secret can be printed from here. */
export function diffKeys(a, b, prefix = "") {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  const out = [];
  for (const key of keys) {
    const x = a?.[key];
    const y = b?.[key];
    const path = prefix ? `${prefix}.${key}` : key;
    const isMap = (value) => value && typeof value === "object" && !Array.isArray(value);
    if ((isMap(x) || isMap(y)) && (isMap(x) || x === undefined) && (isMap(y) || y === undefined)) out.push(...diffKeys(x ?? {}, y ?? {}, path));
    else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(path);
  }
  return out;
}
