// The @unicron/ui modules this app uses, for the lean stylesheet entry (src/unicron.css, Unicron 103).
//
//   node scripts/unicron-modules.mjs          lists them
//   node scripts/unicron-modules.mjs write    writes src/unicron.css with Unicron's own `unicron-sources`
//
// The lean entry makes Tailwind classes only for the modules it names, and a module left off loses its classes. So
// the list is never typed by hand: it is every name the app's code imports from @unicron/ui, each mapped to the
// module that exports it (the package's dist/index.d.ts says which). scripts/unicron-modules.test.mjs fails when the file
// and the code disagree, and says to run `write`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(web, "src");
export const CSS_FILE = join(src, "unicron.css");

/** The package's dist folder, as the app resolves it. */
function dist() {
  const require = createRequire(join(web, "package.json"));
  return join(dirname(require.resolve("@unicron/ui/package.json")), "dist");
}

/** Every .ts and .tsx file of the app that ships: tests and their helpers left out. */
function appFiles(dir = src) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return appFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "test-setup.ts" ? [path] : [];
  });
}

/** Every name a d.ts file exports, following its own `export * from` lines (app-frame re-exports its phone and desktop parts). */
function namesIn(base, seen = new Set()) {
  const file = existsSync(`${base}.d.ts`) ? `${base}.d.ts` : join(base, "index.d.ts");
  if (seen.has(file)) return [];
  seen.add(file);
  const text = readFileSync(file, "utf8");
  const names = [];
  const listed = (list) => list.split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop()).filter(Boolean);
  for (const [, name] of text.matchAll(/export\s+(?:declare\s+)?(?:function|const|class|interface|type|enum)\s+(\w+)/g)) names.push(name);
  for (const [, list] of text.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) names.push(...listed(list));
  for (const [, from] of text.matchAll(/export\s+\*\s+from\s+"([^"]+)"/g)) names.push(...namesIn(join(dirname(file), from), seen));
  return names;
}

/**
 * What each name exported from the package root comes from, as a module of sources.json ("Button" → "button",
 * "SecretField" → "security/secret-field"), or null for a name with no classes of its own (`cn`, the icon registry).
 */
function rootExports(distDir, sources) {
  const index = readFileSync(join(distDir, "index.d.ts"), "utf8");
  const owner = new Map();
  /** "./components/ui/button" → "button"; "./lib/motion" → "motion"; anything not in sources.json → null. */
  const moduleOf = (from) => {
    const name = from.replace(/^\.\/(components\/(ui\/)?|lib\/|icons\/)/, "");
    return name in sources ? name : null;
  };
  const listed = (names) => names.split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop()).filter(Boolean);
  for (const [, names, from] of index.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g)) {
    for (const name of listed(names)) owner.set(name, moduleOf(from));
  }
  for (const [, from] of index.matchAll(/export\s+\*\s+from\s+"([^"]+)"/g)) {
    const module = moduleOf(from);
    for (const name of namesIn(join(distDir, from.replace(/^\.\//, "")))) if (!owner.has(name)) owner.set(name, module);
  }
  return owner;
}

/** Every module the app's code reaches, sorted. Throws on a name the package root doesn't export. */
export function usedModules(distDir = dist()) {
  const sources = JSON.parse(readFileSync(join(distDir, "styles", "sources.json"), "utf8")).modules;
  const owner = rootExports(distDir, sources);
  const modules = new Set();
  const unknown = [];
  for (const file of appFiles()) {
    const text = readFileSync(file, "utf8");
    // A module fetched later (`import("@unicron/ui/sonner")`) still needs its classes in the one stylesheet.
    for (const [, sub] of text.matchAll(/import\(\s*"@unicron\/ui\/([^"]+)"\s*\)/g)) modules.add(sub);
    for (const [, names, sub] of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"@unicron\/ui(\/[^"]+)?"/g)) {
      if (sub) {
        modules.add(sub.slice(1));
        continue;
      }
      for (const raw of names.split(",")) {
        const name = raw.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (!name) continue;
        if (!owner.has(name)) unknown.push(`${name} (${relative(web, file)})`);
        else if (owner.get(name)) modules.add(owner.get(name));
      }
    }
  }
  if (unknown.length) throw new Error(`not exported by @unicron/ui: ${unknown.join(", ")}`);
  return [...modules].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const modules = usedModules();
  if (process.argv[2] === "write") {
    const bin = join(dist(), "..", "bin", "unicron-sources.mjs");
    execFileSync(process.execPath, [bin, CSS_FILE, ...modules], { cwd: web, stdio: "inherit" });
    console.log(`src/unicron.css: ${modules.length} modules`);
  } else console.log(modules.join(" "));
}
