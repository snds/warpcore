// `pnpm structure [--compare-only] [shots options]`: does each screen show the groups it has?
//
// Takes every scene in e2e/shots with what it visibly groups (e2e/shots/support/structure.ts), then writes
// test-results/structure/report.md and findings.json. Three findings, all about what a person sees, not what the
// DOM holds (Sean, 2026-12-10: phone screens read as masses of text with odd spacing even where the parent box is
// right, because the box has no fill or matches the page):
//
// - structure.mass: lots of text on one surface with nothing visible splitting it: no fill, line or shadow round
//   any of it. Group it: rows in a list group, cards, or field rows with dividers.
// - structure.edges: text on one surface starting at left edges a few pixels apart. Usually an unseen box pads
//   some of it; either show the box or line the text up.
// - structure.heading: a heading no nearer its own content than the block above it. Space above a heading
//   should be clearly bigger (1.5x or more) than the space below it.
//
// Warn-only during the pilot: it always exits 0 once the report is written. The design harness reads
// findings.json as measured evidence for VD-17 (visible grouping). `--compare-only` skips taking the pictures and
// scores what is already in test-results/structure/current. Anything else goes to `pnpm shots`.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(web, "test-results/structure");
const current = join(root, "current");
const args = process.argv.slice(2);
const compareOnly = args.includes("--compare-only");
if (compareOnly) args.splice(args.indexOf("--compare-only"), 1);

/** Lines a surface may hold before it is a mass: a phone shows about 20 lines of body text. */
export const MASS = { items: 10, lines: 20, share: 0.5 };
/** Two left edges this close (px) read as a misalignment, not an indent. */
export const NEAR = { min: 3, max: 16 };

/** The findings for one screen's structure. */
export function score(screen, data) {
  const out = [];
  const vh = data.viewport.height;
  for (const s of data.surfaces) {
    const loose = s.items - (s.fields ?? 0);
    if (s.kind !== "divider" && (loose >= MASS.items || s.lines >= MASS.lines) && s.span >= MASS.share * vh) {
      out.push({ screen, id: "structure.mass", severity: "high", at: s.at, says: `${loose} pieces of text (${s.lines} lines) over ${s.span}px with nothing visible grouping them`, sample: s.sample });
    }
    const edges = Object.entries(s.edges)
      .filter(([, n]) => n >= 2)
      .map(([x]) => Number(x))
      .sort((a, b) => a - b);
    for (let i = 1; i < edges.length; i++) {
      const d = edges[i] - edges[i - 1];
      if (d >= NEAR.min && d <= NEAR.max) {
        out.push({ screen, id: "structure.edges", severity: "medium", at: s.at, says: `text starts at ${edges[i - 1]}px and ${edges[i]}px, ${d}px apart`, sample: s.sample });
      }
    }
    for (const h of s.loose) {
      out.push({ screen, id: "structure.heading", severity: "medium", at: s.at, says: `"${h.text}" has ${h.above}px above and ${h.below}px below`, sample: s.sample });
    }
  }
  return out;
}

function read(dir) {
  const out = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) if (name.endsWith(".structure.json")) out[name.replace(/\.structure\.json$/, "")] = JSON.parse(readFileSync(join(dir, name), "utf8"));
  return out;
}

const scene = (screen) => screen.replace(/-(light|dark)$/, "").replace(/-(phone|desktop|medium|short)$/, "");

export function report(findings, screens) {
  const by = {};
  for (const f of findings) (by[scene(f.screen)] ??= []).push(f);
  const lines = [`# Visible structure`, ``, `${screens} screen pictures. ${findings.length} findings on ${Object.keys(by).length} scenes.`, ``];
  const count = (id) => findings.filter((f) => f.id === id).length;
  lines.push(`| Finding | Count |`, `|---|---|`, `| Mass of text with no visible grouping | ${count("structure.mass")} |`, `| Near-miss left edges | ${count("structure.edges")} |`, `| Heading not nearer its content | ${count("structure.heading")} |`, ``);
  for (const [name, list] of Object.entries(by).sort((a, b) => b[1].filter((f) => f.severity === "high").length - a[1].filter((f) => f.severity === "high").length || a[0].localeCompare(b[0]))) {
    lines.push(`## ${name}`, ``);
    const seen = new Set();
    for (const f of list) {
      const key = `${f.id} ${f.says}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sizes = list.filter((g) => `${g.id} ${g.says}` === key).map((g) => g.screen.slice(name.length + 1));
      lines.push(`- **${f.id.split(".")[1]}** (${sizes.join(", ")}): ${f.says}. On \`${f.at}\`, "${f.sample}"`);
    }
    lines.push(``);
  }
  return `${lines.join("\n")}\n`;
}

/** One short note per scene, for the review canvas (workspace 09-tools/shots-canvas.py --notes). */
export function notes(findings) {
  const by = {};
  for (const f of findings) (by[scene(f.screen)] ??= new Set()).add(f.id.split(".")[1]);
  const words = { mass: "wall of text, nothing visibly grouped", edges: "near-miss left edges", heading: "heading floats between sections" };
  return Object.fromEntries(Object.entries(by).map(([name, ids]) => [name, `Structure: ${[...ids].map((id) => words[id]).join("; ")}.`]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!compareOnly) {
    rmSync(current, { recursive: true, force: true });
    const status = spawnSync("node", ["scripts/shots.mjs", "--out", current, ...args], { cwd: web, stdio: "inherit", env: { ...process.env, INIT_CWD: web, SHOTS_STRUCTURE: "1" } }).status;
    if (status !== 0) console.error("Some screens weren't taken; scoring the ones that were.");
  }
  const data = read(current);
  const findings = Object.entries(data).flatMap(([screen, d]) => score(screen, d));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "report.md"), report(findings, Object.keys(data).length));
  writeFileSync(join(root, "findings.json"), `${JSON.stringify({ checked: Object.keys(data).length, findings }, null, 1)}\n`);
  writeFileSync(join(root, "notes.json"), `${JSON.stringify(notes(findings), null, 1)}\n`);
  const high = findings.filter((f) => f.severity === "high").length;
  console.log(`${findings.length} structure findings (${high} high) on ${Object.keys(data).length} screens. Report: apps/web/test-results/structure/report.md`);
}
