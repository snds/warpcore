#!/usr/bin/env node
// T0.7 (threat TS8): the built browser bundle must not name a server secret setting or carry
// anything shaped like a key. Runs after `pnpm build` in `pnpm check` and CI.
//
//   node scripts/canary-bundle.mjs              scan apps/web/dist
//   node scripts/canary-bundle.mjs --self-test  prove it catches planted leaks
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** The secret setting names, read from the one list the API keeps. */
export function secretSettings() {
  const src = readFileSync(join(root, "apps/api/src/secret-settings.ts"), "utf8");
  const list = src.slice(src.indexOf("SECRET_SETTINGS"), src.indexOf("] as const"));
  return [...list.matchAll(/"([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1]);
}

const KEY_SHAPES = [
  ["a provider key", /\bsk-[A-Za-z0-9_-]{20,}/],
  ["a GitHub token", /\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["an AWS key id", /\bAKIA[0-9A-Z]{16}\b/],
];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(js|mjs|css|html|json|map|webmanifest|txt)$/.test(name)) yield path;
  }
}

export function scan(dir, names = secretSettings()) {
  const hits = [];
  for (const path of files(dir)) {
    const text = readFileSync(path, "utf8");
    for (const name of names) if (new RegExp(`\\b${name}\\b`).test(text)) hits.push(`${path}: names the secret setting ${name}`);
    for (const [what, shape] of KEY_SHAPES) if (shape.test(text)) hits.push(`${path}: has something shaped like ${what}`);
  }
  return hits;
}

function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), "canary-bundle-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "assets", "clean.js"), "const a = import.meta.env.VITE_APP_URL;");
  const clean = scan(dir);
  writeFileSync(join(dir, "assets", "leak.js"), 'fetch(x,{headers:{a:process.env.GITHUB_TOKEN}});const k="sk-abcdefghijklmnopqrstuvwxyz012345";');
  const dirty = scan(dir);
  const ok = clean.length === 0 && dirty.some((h) => h.includes("GITHUB_TOKEN")) && dirty.some((h) => h.includes("provider key")) && secretSettings().length > 5;
  console.log(ok ? "canary-bundle self-test: ok" : `canary-bundle self-test: FAILED ${JSON.stringify({ clean, dirty })}`);
  return ok ? 0 : 1;
}

if (process.argv.includes("--self-test")) process.exit(selfTest());
const dist = join(root, "apps/web/dist");
const hits = scan(dist);
if (hits.length) {
  console.error(`canary-bundle: ${hits.length} problem(s) in the built bundle (TS8):\n  ${hits.join("\n  ")}`);
  process.exit(1);
}
console.log(`canary-bundle: apps/web/dist is clean of ${secretSettings().length} secret setting names and ${KEY_SHAPES.length} key shapes`);
