// `pnpm drift [--approve] [--compare-only] [shots options]`: has a screen drifted from its last approved look?
//
// Takes every scene in e2e/shots with its style fingerprint (e2e/shots/support/fingerprint.ts): the fonts, type
// steps, colours, fills, lines, radii, shadows, spacing and text edges it paints with. Then compares each with
// the approved fingerprint in design/drift-baseline/ and writes test-results/drift/report.md:
//
// - drift: values a screen gained or lost since it was approved, by category;
// - one-offs: values only one screen uses. Each is either drift, or a sign the design system lacks something
//   the screen needed. Either way it is worth a look, and a Unicron gap if the system is what's missing.
//
// Warn-only during the Ghost pilot (docs/ghost-pilot.md): it always exits 0 once the report is written.
// `--approve` makes this run's fingerprints the new baseline; do that only after a person has looked at the
// pictures. `--compare-only` skips taking the pictures and compares what is already in test-results/drift.
// Anything else goes to `pnpm shots` (`-g tasks`, `--sizes desktop`). Never on Windows, as with the shots.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const baseline = resolve(web, "../../design/drift-baseline");
const current = resolve(web, "test-results/drift/current");
const args = process.argv.slice(2);
const take = (name) => {
  const at = args.indexOf(name);
  if (at !== -1) args.splice(at, 1);
  return at !== -1;
};
const approve = take("--approve");
const compareOnly = take("--compare-only");

/** Every fingerprint under a folder, keyed by its path there: `<scene>-<size>-<light|dark>`. */
export function read(dir) {
  const out = {};
  if (!existsSync(dir)) return out;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".json") && !name.endsWith(".structure.json")) out[relative(dir, p).replace(/\.json$/, "")] = JSON.parse(readFileSync(p, "utf8"));
    }
  };
  walk(dir);
  return out;
}

/** What each screen gained and lost per category, and the values only one screen uses. */
export function compare(before, after) {
  const drift = [];
  for (const [screen, now] of Object.entries(after)) {
    const was = before[screen];
    if (!was) continue;
    for (const category of Object.keys(now)) {
      const gained = Object.keys(now[category]).filter((v) => !(v in (was[category] ?? {})));
      const lost = Object.keys(was[category] ?? {}).filter((v) => !(v in now[category]));
      if (gained.length || lost.length) drift.push({ screen, category, gained, lost });
    }
  }
  const users = {};
  for (const [screen, now] of Object.entries(after)) {
    for (const [category, values] of Object.entries(now)) {
      if (category === "edges") continue; // edges are per layout, so one-offs are normal
      for (const value of Object.keys(values)) ((users[category] ??= {})[value] ??= new Set()).add(screen.replace(/-(light|dark)$/, "").replace(/-(phone|desktop|medium|short)$/, ""));
    }
  }
  const oneOffs = [];
  for (const [category, values] of Object.entries(users)) {
    for (const [value, scenes] of Object.entries(values)) if (scenes.size === 1) oneOffs.push({ category, value, scene: [...scenes][0] });
  }
  const added = Object.keys(after).filter((s) => !(s in before));
  const removed = Object.keys(before).filter((s) => !(s in after));
  return { drift, oneOffs, added, removed };
}

export function report(result, screens) {
  const lines = [`# Style drift`, ``, `${screens} screen pictures compared with design/drift-baseline/.`, ``];
  lines.push(`## Drift since the approved look (${result.drift.length})`, ``);
  if (!result.drift.length) lines.push(`None.`);
  for (const d of result.drift) lines.push(`- **${d.screen}**, ${d.category}: ${d.gained.length ? `gained ${d.gained.map((v) => `\`${v}\``).join(", ")}` : ""}${d.gained.length && d.lost.length ? "; " : ""}${d.lost.length ? `lost ${d.lost.map((v) => `\`${v}\``).join(", ")}` : ""}`);
  lines.push(``, `## Values only one screen uses (${result.oneOffs.length})`, ``, `Each is drift, or something the design system lacks. If it's the system, write it up as a Unicron gap.`, ``);
  for (const o of result.oneOffs.sort((a, b) => a.category.localeCompare(b.category))) lines.push(`- ${o.category} \`${o.value}\` on ${o.scene}`);
  if (result.added.length) lines.push(``, `New screens with no approved look yet: ${result.added.length}. Approve them with \`pnpm drift --approve\` once looked at.`);
  if (result.removed.length) lines.push(``, `Approved screens not taken this run: ${result.removed.length}.`);
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!compareOnly) {
    rmSync(current, { recursive: true, force: true });
    const status = spawnSync("node", ["scripts/shots.mjs", "--out", current, ...args], { cwd: web, stdio: "inherit", env: { ...process.env, INIT_CWD: web, SHOTS_FINGERPRINT: "1" } }).status;
    if (status !== 0) {
      console.error("Some screens weren't taken; comparing the ones that were. Only screens that passed have a fingerprint, so --approve approves only those.");
    }
  }
  const after = read(current);
  if (approve) {
    mkdirSync(baseline, { recursive: true });
    for (const screen of Object.keys(after)) {
      mkdirSync(dirname(join(baseline, `${screen}.json`)), { recursive: true });
      cpSync(join(current, `${screen}.json`), join(baseline, `${screen}.json`));
    }
    console.log(`Approved ${Object.keys(after).length} fingerprints into design/drift-baseline/.`);
  }
  const result = compare(read(baseline), after);
  const text = report(result, Object.keys(after).length);
  mkdirSync(resolve(web, "test-results/drift"), { recursive: true });
  writeFileSync(resolve(web, "test-results/drift/report.md"), text);
  console.log(`${result.drift.length} drifted, ${result.oneOffs.length} one-off values, ${result.added.length} new screens. Report: apps/web/test-results/drift/report.md`);
}
