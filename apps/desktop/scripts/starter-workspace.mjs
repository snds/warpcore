/**
 * Remakes `src-tauri/starter-workspace.json`, the workspace "Start a new workspace" makes: Synapse's blank one (D18),
 * so Synapse opens it as its own later. Needs the `sy` program, from snds/synapse:
 *
 *   sy create --persona blank --name "{{name}}" --handle me --out <new folder>
 *   node apps/desktop/scripts/starter-workspace.mjs <that folder>
 *
 * The app fills in `{{name}}` and `{{date}}`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const from = process.argv[2];
if (!from) throw new Error("usage: starter-workspace.mjs <the folder sy create made>");
const made = JSON.parse(readFileSync(join(from, "workspace.json"), "utf8")).seed.date;
const files = readdirSync(from, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name))
  .map((file) => [relative(from, file).split(sep).join("/"), file])
  .filter(([path]) => !path.startsWith(".git/"))
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([path, file]) => [path, readFileSync(file, "utf8").replaceAll(made, "{{date}}")]);
writeFileSync(fileURLToPath(new URL("../src-tauri/starter-workspace.json", import.meta.url)), `${JSON.stringify(Object.fromEntries(files), null, 1)}\n`);
console.log(`starter-workspace: ${files.length} files`);
