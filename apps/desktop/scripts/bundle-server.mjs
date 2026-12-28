/**
 * Puts Warpcore's own server together for the desktop app to ship, in `src-tauri/server/`, laid out as in the repo:
 *
 *   api/dist/server.js, api/dist/vendor/ (Linux), api/drizzle/, api/node_modules/@electric-sql/pglite/, artifacts/server.mjs, web/dist/
 *
 * And Node itself as `src-tauri/bin/warpcore-server-<target>`, which Tauri signs and puts beside the app's program.
 *
 *   node apps/desktop/scripts/bundle-server.mjs [--target <rust target>] [--no-node]
 *
 * `--no-node` leaves Node out, for a development run that uses the machine's own.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const shell = join(root, "apps/desktop/src-tauri");
const out = join(shell, "server");

/** From https://nodejs.org/dist/v22.24.0/SHASUMS256.txt. A new version means new sums here. */
const NODE = "v22.24.0";
const NODE_FILES = {
  "aarch64-apple-darwin": { file: `node-${NODE}-darwin-arm64.tar.gz`, sha256: "3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b" },
  "x86_64-apple-darwin": { file: `node-${NODE}-darwin-x64.tar.gz`, sha256: "c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741" },
  "x86_64-unknown-linux-gnu": { file: `node-${NODE}-linux-x64.tar.gz`, sha256: "041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463" },
  "x86_64-pc-windows-msvc": { file: "win-x64/node.exe", sha256: "f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825" },
};

const args = process.argv.slice(2);
const windows = process.platform === "win32";
const pnpm = (...rest) => execFileSync("pnpm", rest, { cwd: root, stdio: "inherit", shell: windows });
const hostTarget = () => /host: (\S+)/.exec(execFileSync("rustc", ["-vV"], { encoding: "utf8" }))[1];

async function addNode(target) {
  const wanted = NODE_FILES[target];
  if (!wanted) throw new Error(`No Node build is listed for ${target}`);
  const exe = target.includes("windows") ? ".exe" : "";
  const program = join(shell, "bin", `warpcore-server-${target}${exe}`);
  const stamp = `${program}.from`;
  if (existsSync(program) && existsSync(stamp) && readFileSync(stamp, "utf8") === wanted.sha256) return;
  const answer = await fetch(`https://nodejs.org/dist/${NODE}/${wanted.file}`);
  if (!answer.ok) throw new Error(`nodejs.org answered ${answer.status} for ${wanted.file}`);
  const body = Buffer.from(await answer.arrayBuffer());
  const sum = createHash("sha256").update(body).digest("hex");
  if (sum !== wanted.sha256) throw new Error(`${wanted.file} isn't the file its checksum names (${sum})`);
  mkdirSync(dirname(program), { recursive: true });
  if (exe) {
    writeFileSync(program, body);
  } else {
    const folder = basename(wanted.file, ".tar.gz");
    const work = mkdtempSync(join(tmpdir(), "warpcore-node-"));
    try {
      writeFileSync(join(work, "node.tar.gz"), body);
      execFileSync("tar", ["-xzf", "node.tar.gz", `${folder}/bin/node`], { cwd: work });
      cpSync(join(work, folder, "bin/node"), program);
      chmodSync(program, 0o755);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  writeFileSync(stamp, wanted.sha256);
}

pnpm("--filter", "@warpcore/web", "build");
pnpm("--filter", "@warpcore/api", "exec", "tsup", "--config", "tsup.desktop.config.ts");

// Built beside the old one and swapped in whole, so a failed copy never leaves half a server to ship.
const next = `${out}.next`;
rmSync(next, { recursive: true, force: true });
const copy = (from, to, filter) => cpSync(join(root, from), join(next, to), { recursive: true, dereference: true, filter });
copy("apps/api/dist-desktop/server.js", "api/dist/server.js");
copy("apps/api/drizzle", "api/drizzle");
copy("apps/artifacts/server.mjs", "artifacts/server.mjs");
copy("apps/web/dist", "web/dist");
// PGlite's code and its database, without the add-ons Warpcore doesn't use.
const pglite = "apps/api/node_modules/@electric-sql/pglite";
const lite = "api/node_modules/@electric-sql/pglite";
copy(`${pglite}/package.json`, `${lite}/package.json`);
copy(`${pglite}/LICENSE`, `${lite}/LICENSE`);
copy(`${pglite}/dist`, `${lite}/dist`, (path) => !/\/(contrib|live|vector|worker|age|pg_[a-z]+)$/.test(path.replaceAll("\\", "/")) && ["", ".js", ".wasm", ".data"].includes(extname(path)));
// On Linux, commands Warpcore runs for an agent start through this small program (apps/api/src/local/tasks/commands.ts).
if (process.platform === "linux") copy("apps/api/node_modules/@anthropic-ai/sandbox-runtime/vendor/seccomp", "api/dist/vendor/seccomp", (path) => !path.endsWith(".ts"));
writeFileSync(join(next, "api/package.json"), '{ "type": "module" }\n');
rmSync(out, { recursive: true, force: true });
renameSync(next, out);

if (!args.includes("--no-node")) await addNode(args.includes("--target") ? args[args.indexOf("--target") + 1] : (process.env.TAURI_ENV_TARGET_TRIPLE ?? hostTarget()));
console.log(`bundle-server: ${out}`);
