#!/usr/bin/env node
// Token lint: app code uses Unicron tokens, never raw values (AGENTS.md). Unicron's own lint only
// checks Unicron's files, so these are its rules restated for a consumer:
//
//   (a) No colour literals in any .ts, .tsx or .css file: hex, rgb(), hsl(), oklch() and friends.
//   (b) No Tailwind palette classes (bg-blue-500). Colours come from semantic tokens.
//   (c) No raw lengths in Tailwind arbitrary values (w-[12px]) or inline styles. Arbitrary values
//       that reference a token, such as h-[var(--c-shell-bar-height)], are fine.
//   (d) No raw lengths in CSS, except on app-only component knobs (--c-*), which exist to hold them
//       (see app-extension.css).
//   (e) The one place raw colours belong: the app's own theme, its 28 theme slots (--g-theme-graphite-*,
//       --g-theme-stone-*), as Unicron 1.1 asks each app to declare them (warpcore-theme.css). Only a slot's
//       value may be a colour literal; any other declaration in that file, or anywhere, still may not.
//
// Tests are skipped. Run: pnpm lint:tokens [dir] · exit 1 with every violation listed, 0 when clean.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(process.argv[2] ?? path.join(repo, "apps/web/src"));

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/g;
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide|shadow|accent|caret|decoration|placeholder)-(?:(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}|black|white)\b/g;
const LENGTH = /(?<![\w.-])-?\d*\.?\d+(?:px|rem|em|ch|vh|vw|dvh|dvw)\b/;
const ARBITRARY_LENGTH = /[\w-]+-\[[^\]\s]*\]/g;
const INLINE_STYLE = /style=\{\{[^}]*\}\}/g;
const DECLARATION = /([\w-]+)\s*:\s*([^;{}]+);/g;
/** Unicron's 28 theme slots (@unicron/tokens dist/tokens.json `themeSlots`), 14 per ground. */
const THEME_SLOT = /^--g-theme-(?:graphite|stone)-(?:ground|raised|rule|grid-dot|faint|label|secondary|body|primary-fill|primary-on-fill|primary-text|primary-soft|primary-display|live)$/;
/** The spans of a CSS file that are a theme slot's value: the only place (e) lets a colour literal stand. */
const slotValues = (text) => [...text.matchAll(DECLARATION)].filter((m) => THEME_SLOT.test(m[1])).map((m) => [m.index, m.index + m[0].length]);

const violations = [];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    if (!/\.(ts|tsx|css)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
    return [full];
  });
}

/** Blanks comments but keeps newlines, so a match's line number stays true. */
function stripComments(text) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|\s)\/\/.*$/gm, blank);
}

function report(file, text, index, message) {
  const line = text.slice(0, index).split("\n").length;
  violations.push(`${path.relative(repo, file).replaceAll("\\", "/")}:${line}: ${message}`);
}

for (const file of walk(root)) {
  const text = stripComments(fs.readFileSync(file, "utf8"));

  const slots = file.endsWith(".css") ? slotValues(text) : [];
  for (const m of text.matchAll(COLOR_LITERAL)) {
    if (slots.some(([from, to]) => m.index >= from && m.index < to)) continue;
    report(file, text, m.index, `colour literal "${m[0]}"; use a token`);
  }

  if (file.endsWith(".css")) {
    for (const m of text.matchAll(DECLARATION)) {
      if (!m[1].startsWith("--c-") && LENGTH.test(m[2])) report(file, text, m.index, `raw length in "${m[0].trim()}"; use a token or a --c-* knob`);
    }
    continue;
  }

  for (const m of text.matchAll(PALETTE_CLASS)) report(file, text, m.index, `palette class "${m[0]}"; use a semantic token`);
  for (const m of text.matchAll(ARBITRARY_LENGTH)) {
    if (LENGTH.test(m[0].slice(m[0].indexOf("[")))) report(file, text, m.index, `raw length in "${m[0]}"; use a token`);
  }
  for (const m of text.matchAll(INLINE_STYLE)) {
    if (/:\s*["'`]?-?\d/.test(m[0])) report(file, text, m.index, `raw value in "${m[0]}"; use a token`);
  }
}

if (violations.length > 0) {
  console.error(`Token lint: ${violations.length} violation(s)\n`);
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log("Token lint: clean");
