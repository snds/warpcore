import { access, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { OFF, RUNNERS } from "../models/chatgpt";

/**
 * What Codex may do in a repo on the person's own computer: the same limits a task's Claude Code gets, in Codex's own
 * words. A command reads only the system's own files, the tools below, and the task's folder; it writes only in that
 * folder and the scratch one; and it reaches only npm. Everything else, the person's home folder and Codex's sign-in
 * with it, isn't there for it at all. Checked against Codex 0.179.0 on Linux (2026-12-26).
 */
const PROFILE = "warpcore";
const text = (value: string) => JSON.stringify(value);
const table = (entries: [string, string][]) => `{${entries.map(([key, value]) => `${text(key)}=${value}`).join(",")}}`;
const flags = (settings: [string, string][]) => settings.flatMap(([key, value]) => ["-c", `${key}=${value}`]);

/** Where a computer keeps programs for everyone who uses it, which Codex doesn't count as the system's own. */
const SHARED = ["/opt", "/usr/local", "/Library/Developer", "/Applications/Xcode.app"];

/** Of the folders a repo's tools can be in, the ones that are here: Codex won't start with a path that isn't. */
export async function readable(program: string, toolchains: string[], home = homedir()): Promise<string[]> {
  const places = [...SHARED, ...toolchains.map((it) => join(home, it))];
  const here = await Promise.all(places.map((it) => access(it).then(() => true, () => false)));
  // Codex starts itself again inside its sandbox, so its own folder has to be there too.
  return [dirname(await realpath(program).catch(() => program)), ...places.filter((_, at) => here[at])];
}

export const profileFlags = ({ read, scratch }: { read: string[]; scratch: string }) =>
  flags([
    ["default_permissions", text(PROFILE)],
    [`permissions.${PROFILE}.filesystem`, table([[":minimal", text("read")], ...read.map((it): [string, string] => [it, text("read")]), [scratch, text("write")], [":workspace_roots", table([[".", text("write")]])]])],
    [`permissions.${PROFILE}.network`, `{enabled=true,domains=${table([["registry.npmjs.org", text("allow")]])}}`],
    // Without it, the list of addresses above isn't held to.
    ["features.network_proxy", "true"],
  ]);

const off = (features: string[]) => features.map((it): [string, string] => [`features.${it}`, "false"]);
const SETTINGS: [string, string][] = [
  // Nobody is there to ask, so what the limits refuse stays refused.
  ["approval_policy", text("never")],
  ["allow_login_shell", "false"],
  // The pass for Warpcore's own door to a model is Codex's to use, not a command's.
  ["shell_environment_policy.exclude", '["WARPCORE_*"]'],
  ["web_search", text("disabled")],
  // The task carries the repo's guide (engines/repo-guide.ts), the same for every engine.
  ["project_doc_max_bytes", "0"],
  ["check_for_update_on_startup", "false"],
  ["history.persistence", text("none")],
  ["analytics.enabled", "false"],
  ["feedback.enabled", "false"],
  ["agents.enabled", "false"],
  ["skills.include_instructions", "false"],
  ["skills.bundled.enabled", "false"],
  ...off(OFF),
];

/** `--ignore-user-config`: none of the settings beside the sign-in. A repo's own aren't trusted, so they're never read. */
const EXEC = ["exec", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules"];

/** Where the pass for the person's connected apps is. Named so the setting above keeps it from commands. */
export const APPS_PASS = "WARPCORE_APPS_PASS";
/** Only these tools, and none of them asked about here: Warpcore keeps each app's own rules at each use. */
const appSettings = ({ url, names }: { url: string; names: string[] }): [string, string][] =>
  (
    [
      ["url", text(url)],
      ["bearer_token_env_var", text(APPS_PASS)],
      ["enabled_tools", JSON.stringify(names)],
      ["default_tools_approval_mode", text("approve")],
      ["tool_timeout_sec", "300"],
    ] as const
  ).map(([key, value]) => [`mcp_servers.${PROFILE}.${key}`, value]);

/** `model`: whose model, when it isn't the ChatGPT plan's own. */
export const workArgs = ({ limits, note, effort, model = [], apps = null }: { limits: string[]; note: string; effort: string; model?: string[]; apps?: { url: string; names: string[] } | null }) => [...EXEC, "--json", ...model, ...limits, ...flags([...SETTINGS, ...(apps ? appSettings(apps) : []), ["model_reasoning_effort", text(effort)], ["developer_instructions", text(note)]]), "-"];

/** Reads and answers, with nothing it can run. */
export const judgeArgs = ({ limits, system, model = [] }: { limits: string[]; system: string; model?: string[] }) => [
  ...EXEC,
  ...model,
  ...limits,
  ...flags([...SETTINGS, ...off(RUNNERS), ["model_reasoning_effort", text("low")], ["developer_instructions", text(system)]]),
  "-",
];

/**
 * Tries the limits before any work starts, with the sign-in they have to keep a command from. It says "held" only if
 * a command runs, writes in the scratch folder, can't read the sign-in, and can't write beside the task's folder.
 */
export const HELD = "held";
export const tryArgs = ({ limits, scratch, signIn, outside }: { limits: string[]; scratch: string; signIn: string; outside: string }) => [
  "sandbox",
  ...limits,
  "-P",
  PROFILE,
  "--",
  "/bin/sh",
  "-c",
  `echo x > "$0/try" || exit 1; if cat "$1" >/dev/null 2>&1; then exit 1; fi; if (echo x > "$2") 2>/dev/null; then exit 1; fi; echo ${HELD}`,
  scratch,
  signIn,
  outside,
];
