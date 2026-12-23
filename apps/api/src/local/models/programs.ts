import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/** Where installers put a program that an app opened from the Dock or the Start menu isn't told about. */
function usualPlaces(name: string): string[] {
  const home = homedir();
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    const roaming = process.env.APPDATA ?? join(home, "AppData", "Roaming");
    return [join(home, ".local", "bin", `${name}.exe`), join(local, "Programs", name, `${name}.exe`), join(roaming, "npm", `${name}.cmd`)];
  }
  return [join(home, ".local/bin", name), join(home, `.${name}/local`, name), join("/opt/homebrew/bin", name), join("/usr/local/bin", name), join(home, ".npm-global/bin", name), join(home, ".bun/bin", name), join(home, ".volta/bin", name)];
}

const runs = (file: string) =>
  access(file, process.platform === "win32" ? constants.F_OK : constants.X_OK).then(
    () => true,
    () => false,
  );

/** How to start a program. npm's `.cmd` files on Windows only start through cmd.exe, so those are quoted for it. */
export function command(file: string, args: string[]): { file: string; args: string[]; options: { windowsHide: true; windowsVerbatimArguments?: true } } {
  if (!/\.cmd$/i.test(file)) return { file, args, options: { windowsHide: true } };
  const quoted = [file, ...args].map((it) => `"${it.replace(/"/g, '""')}"`).join(" ");
  return { file: "cmd.exe", args: ["/d", "/s", "/c", `"${quoted}"`], options: { windowsHide: true, windowsVerbatimArguments: true } };
}

/**
 * What a program started from here may see: never this server's own keys, nor what would send Claude Code's or
 * Codex's calls elsewhere, or tell one that it's inside another run.
 */
const NOT_PASSED = /^(WARPCORE_|SOURCES_KEY$|DATABASE_URL$|CLAUDECODE$|CLAUDE_CODE_|ANTHROPIC_|OPENAI_|CODEX_)/;
export const environment = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !NOT_PASSED.test(name)));

/** What a program printed, or null if it failed. */
export function ask(file: string, args: string[], timeout = 10_000): Promise<string | null> {
  const it = command(file, args);
  return new Promise((resolve) => {
    execFile(it.file, it.args, { ...it.options, env: environment(), timeout, maxBuffer: 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout));
  });
}

/** Runs a program to its end with something to read, and gives back all it said. Null: it couldn't be started. */
export function run(file: string, args: string[], { input = "", env = {}, timeout = 10_000, most = 1024 * 1024 }: { input?: string; env?: Record<string, string>; timeout?: number; most?: number } = {}): Promise<{ ok: boolean; out: string; err: string } | null> {
  const it = command(file, args);
  return new Promise((resolve) => {
    const child = execFile(it.file, it.args, { ...it.options, env: { ...environment(), ...env }, timeout, maxBuffer: most }, (err, out, said) =>
      resolve(err && typeof err.code === "string" ? null : { ok: !err, out, err: said }),
    );
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input);
  });
}

/** Asks the person's own shell where a program is, for version managers that only it knows (nvm, asdf, mise). */
async function fromShell(name: string): Promise<string | null> {
  if (process.platform === "win32") return null;
  const said = await ask(process.env.SHELL ?? (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh"), ["-lic", `command -v ${name}`], 8_000);
  const line = said?.trim().split("\n").at(-1) ?? "";
  return line.startsWith("/") && (await runs(line)) ? line : null;
}

/** A program's file, or null. `name` is one of ours, never a person's text. */
export async function findProgram(name: string): Promise<string | null> {
  const names = process.platform === "win32" ? [`${name}.exe`, `${name}.cmd`] : [name];
  const onPath = (process.env.PATH ?? "").split(delimiter).filter(Boolean).flatMap((dir) => names.map((it) => join(dir, it)));
  for (const file of [...onPath, ...usualPlaces(name)]) if (await runs(file)) return file;
  return fromShell(name);
}
