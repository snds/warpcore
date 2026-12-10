#!/usr/bin/env node
// Generic-look lint (design harness G2, warn-only pilot): finds the habits unsteered models fall
// into (hover lifts, default indigo accents, gradient and glass backgrounds, stock copy …) in the
// app's own source. The tells come from Ghost's measured list (300 generations across
// three models); design/tells.json says where they come from and which hits are declared choices.
// Each allow names the .ghost/ node that makes it a choice, so the reason can be reviewed.
//
// It scans app-authored source, not the built bundle: the bundle also holds third-party CSS (the
// editor's own styles, Tailwind's font fallbacks) whose hits are not ours to fix.
//
//   node scripts/lint-tells.mjs            list every hit, exit 0 (warn-only during the pilot)
//   node scripts/lint-tells.mjs --strict   exit 1 when there is any hit that is not allowed
//   node scripts/lint-tells.mjs --json     the same result as JSON
//   node scripts/lint-tells.mjs --self-test
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function loadConfig(file = path.join(repo, "design/tells.json")) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function* files(root, scan, base) {
  for (const name of fs.readdirSync(root)) {
    const p = path.join(root, name);
    const rel = path.relative(base, p).split(path.sep).join("/");
    if (fs.statSync(p).isDirectory()) yield* files(p, scan, base);
    else if (scan.extensions.some((e) => name.endsWith(e)) && !scan.skip.some((s) => new RegExp(s).test(rel))) yield [p, rel];
  }
}

/** Every match of one tell in one text, with its line number. Text tells are plain substrings. */
function matches(text, tell) {
  const re = tell.kind === "text"
    ? new RegExp(tell.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gu")
    : new RegExp(tell.pattern, "giu"); // the flags Ghost's scorer uses
  return [...text.matchAll(re)].map((m) => ({ line: text.slice(0, m.index).split("\n").length, text: m[0].slice(0, 80) }));
}

export function lint(config, base = repo) {
  const hits = [];
  for (const [file, rel] of files(path.join(base, config.scan.root), config.scan, base)) {
    const text = fs.readFileSync(file, "utf8");
    for (const tell of config.tells) {
      for (const m of matches(text, tell)) {
        const allow = config.allow.find((a) => a.tell === tell.id && new RegExp(a.path).test(rel));
        hits.push({ tell: tell.id, weight: tell.weight, file: rel, line: m.line, match: m.text, allowed: allow ? { node: allow.node, reason: allow.reason } : null });
      }
    }
  }
  const open = hits.filter((h) => !h.allowed);
  return { hits, open, score: open.reduce((s, h) => s + h.weight, 0) };
}

function report(result) {
  const lines = [];
  for (const h of result.open) lines.push(`warn  ${h.file}:${h.line}  ${h.tell}  "${h.match}"`);
  const allowed = result.hits.length - result.open.length;
  lines.push(`${result.open.length} generic-look hit(s), weighted score ${result.score}; ${allowed} allowed as declared choices (design/tells.json).`);
  return lines.join("\n");
}

function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lint-tells-"));
  fs.mkdirSync(path.join(dir, "src/chat"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src/shell"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src/chat/a.css"), ".card:hover { transform: translateY(-2px); }\n.hero { background: linear-gradient(red, blue); }\n");
  fs.writeFileSync(path.join(dir, "src/theme.css"), ":root { --accent: #4f46e5; }\n");
  fs.writeFileSync(path.join(dir, "src/chat/b.tsx"), "export const T = () => <h1>Welcome back</h1>;\n");
  fs.writeFileSync(path.join(dir, "src/shell/c.tsx"), "const initials = 'SS';\n");
  fs.writeFileSync(path.join(dir, "src/chat/c.test.tsx"), "const t = 'Welcome back';\n");
  const config = {
    ...loadConfig(),
    scan: { root: "src", extensions: [".css", ".tsx"], skip: ["\\.(test|e2e)\\."] },
    allow: [
      { tell: "indigo-blue-default-accent", path: "^src/theme\\.css$", node: "foundation.color", reason: "declared" },
      { tell: "chat-bubble-avatar", path: "^src/shell/", node: "context.conversation", reason: "profile" },
    ],
  };
  const r = lint(config, dir);
  const open = r.open.map((h) => h.tell).sort().join(",");
  const want = "gradient-background,hover-lift-family,welcome-back-copy";
  const ok = open === want && r.hits.length === 5 && r.hits.find((h) => h.tell === "hover-lift-family").line === 1;
  fs.rmSync(dir, { recursive: true, force: true });
  if (!ok) {
    console.error(`self-test failed: open tells were "${open}", wanted "${want}"; ${r.hits.length} hits`);
    process.exit(1);
  }
  console.log("lint-tells self-test passed");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) selfTest();
  else {
    const result = lint(loadConfig());
    console.log(args.includes("--json") ? JSON.stringify(result, null, 2) : report(result));
    if (args.includes("--strict") && result.open.length) process.exit(1);
  }
}
