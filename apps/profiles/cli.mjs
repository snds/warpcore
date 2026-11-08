#!/usr/bin/env node
// warpcore-profile: one command to point Claude Code and Codex at Warpcore's gateway, or straight at their providers.
//
//   warpcore-profile status
//   warpcore-profile gateway [--url URL] [--key env:NAME|file:/path] [--model A] [--small-model B] [--strong-model C]
//                            [--only claude|codex] [--dry-run]
//   warpcore-profile direct  [--only claude|codex] [--dry-run]
//   warpcore-profile key <env:NAME|file:/path>     Claude Code's apiKeyHelper runs this; it won't print to a terminal.
//
// --home DIR uses another home folder (tests, or a second account).
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readKey, status, switchTo, TOOLS, UsageError } from "./profiles.mjs";

const HELP = `warpcore-profile status | gateway | direct | key

  gateway   Claude Code and Codex use Warpcore's gateway. The first time, give
            --url https://… and --key env:NAME (or file:/path). Never the key itself.
  direct    Both go back to their own providers, with your settings as they were.
  status    Which profile each one is on.

  --only claude|codex   just one of them
  --dry-run             say what would change, and change nothing`;

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  const names = { "--url": "url", "--key": "key", "--model": "model", "--small-model": "smallModel", "--strong-model": "strongModel", "--only": "only", "--home": "home" };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (names[arg]) {
      if (rest[i + 1] === undefined) throw new UsageError(`${arg} needs a value.`);
      flags[names[arg]] = rest[++i];
    } else if (arg.startsWith("--")) throw new UsageError(`Unknown option ${arg}.`);
    else positional.push(arg);
  }
  if (flags.only && !TOOLS.includes(flags.only)) throw new UsageError(`--only takes ${TOOLS.join(" or ")}.`);
  return { command, flags, positional };
}

/** The command Claude Code runs for the key: this file, by absolute path, under the same Node. */
const helperCommand = () => `"${process.execPath}" "${realpathSync(fileURLToPath(import.meta.url))}" key`;

export function main(argv, { out = console.log, err = console.error, env = process.env, stdoutIsTTY = process.stdout.isTTY } = {}) {
  try {
    const { command, flags, positional } = parseArgs(argv);
    if (!command || flags.help || command === "help") {
      out(HELP);
      return 0;
    }
    const home = flags.home;
    if (command === "key") {
      // The one place a key is printed: to Claude Code, which reads it from a pipe. Never to a person's screen.
      if (stdoutIsTTY) throw new UsageError("This is for Claude Code's apiKeyHelper, so it won't print a key to a terminal.");
      process.stdout.write(readKey(positional[0], env));
      return 0;
    }
    if (command === "status") {
      const now = status({ home, env });
      out(`Claude Code  ${now.claude.mode}   ${now.claude.path}`);
      out(`Codex        ${now.codex.mode}   ${now.codex.path}`);
      if (now.gateway) out(`Gateway      ${now.gateway.url}  key from ${now.gateway.key}  models ${now.gateway.model} / ${now.gateway.smallModel}`);
      return 0;
    }
    if (command !== "gateway" && command !== "direct") throw new UsageError(`Unknown command ${command}.\n\n${HELP}`);
    const result = switchTo(command, { home, env, tools: flags.only ? [flags.only] : TOOLS, flags, dryRun: flags.dryRun, helper: helperCommand() });
    for (const change of result.changes) {
      const name = change.tool === "claude" ? "Claude Code" : "Codex";
      if (!change.changed) out(`${name}: already ${command}.`);
      else out(`${name}: ${result.dryRun ? "would change" : "changed"} ${change.keys.join(", ")} in ${change.path}`);
    }
    for (const note of result.notes) err(`Note: ${note}`);
    if (result.dryRun) out("Dry run: nothing was written.");
    else if (result.changes.some((change) => change.changed)) out("Start a new Claude Code or Codex session to use it. A backup of each file is beside it.");
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      err(error.message);
      return 2;
    }
    // A settings file that isn't valid JSON or can't be written: say which, never its contents.
    err(`warpcore-profile: ${error instanceof Error ? error.message.split("\n")[0] : "failed"}`);
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
