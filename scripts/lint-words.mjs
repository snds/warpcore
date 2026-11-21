#!/usr/bin/env node
// Word lint (T0.3; teardown A.1): on-screen text uses the glossary's words, never the system's own
// names for its mechanisms (coordinator, claim, baton …). The list is MECHANISM_WORDS in
// packages/contracts/src/glossary.ts. Text inside an element marked `data-details` is allowed,
// since Details is where mechanisms belong.
//
// What counts as on-screen text in a .tsx file: JSX text between tags, and string literals that
// read as a sentence (start with a capital, contain a space). Tests are skipped.
//
//   node scripts/lint-words.mjs [dir]       exit 1 with every hit listed, 0 when clean
//   node scripts/lint-words.mjs --self-test
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function mechanismWords() {
  const src = fs.readFileSync(path.join(repo, "packages/contracts/src/glossary.ts"), "utf8");
  const list = src.slice(src.indexOf("export const MECHANISM_WORDS"), src.indexOf("] as const", src.indexOf("export const MECHANISM_WORDS")));
  return [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/** Drops the contents of any element that carries data-details, however deeply nested. */
function withoutDetails(text) {
  let out = text;
  for (let guard = 0; guard < 50; guard++) {
    const open = out.match(/<([A-Za-z][\w.]*)\b[^>]*\bdata-details\b[^>]*>/);
    if (!open) break;
    const tag = open[1];
    const start = open.index;
    const close = out.indexOf(`</${tag}>`, start);
    out = out.slice(0, start) + (close === -1 ? "" : out.slice(close + tag.length + 3));
  }
  return out;
}

export function lint(file, words = mechanismWords()) {
  const text = withoutDetails(fs.readFileSync(file, "utf8"));
  const pattern = new RegExp(`\\b(${words.map((w) => w.replace(/[-\s]/g, "[-\\s]?")).join("|")})(e?s)?\\b`, "i");
  const shown = [
    ...[...text.matchAll(/>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)].map((m) => m[1]),
    ...[...text.matchAll(/(["'`])((?:(?!\1)[^\n]){1,300}?)\1/g)].map((m) => m[2]).filter((s) => /^[A-Z][a-z]/.test(s) && /\s/.test(s)),
  ];
  return shown.filter((s) => pattern.test(s)).map((s) => `${path.relative(repo, file)}: "${s.trim().slice(0, 90)}" uses "${s.match(pattern)[0]}"`);
}

function* tsx(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) yield* tsx(p);
    else if (name.endsWith(".tsx") && !/\.(test|e2e)\./.test(name)) yield p;
  }
}

function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lint-words-"));
  const f = path.join(dir, "a.tsx");
  fs.writeFileSync(f, `export const A = () => <p>Your helper is working.</p>;\nconst t = "The engine is paused";\nconst B = () => <div data-details><span>Engine: Claude Code, lease 4</span></div>;\nconst c = "Comments in this thread";\nconst id = "engineId";`);
  const hits = lint(f);
  const ok = hits.length === 1 && hits[0].includes("The engine is paused") && mechanismWords().includes("coordinator");
  console.log(ok ? "lint-words self-test: ok" : `lint-words self-test: FAILED ${JSON.stringify(hits)}`);
  return ok ? 0 : 1;
}

if (process.argv.includes("--self-test")) process.exit(selfTest());
const root = path.resolve(process.argv[2] ?? path.join(repo, "apps/web/src"));
const hits = [...tsx(root)].flatMap((f) => lint(f));
if (hits.length) {
  console.error(`lint-words: ${hits.length} on-screen use(s) of a system word. Use the glossary's word, or move it behind Details (data-details):\n  ${hits.join("\n  ")}`);
  process.exit(1);
}
console.log(`lint-words: on-screen text in ${path.relative(repo, root)} uses none of the ${mechanismWords().length} system words`);
