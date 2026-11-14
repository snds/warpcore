/**
 * What an artifact needs to look like the app: the ground, every Unicron token's current value, and
 * the app's own type. Read from the page itself, so it's always the Unicron version that's loaded.
 *
 * Unicron 1.0 has two axes: the app's theme (`data-theme="warpcore"` on <html>) and the ground (the
 * `dark` class is graphite, none is stone). An artifact needs neither attribute: each value is read
 * as the page computes it, so the roles (`--surface-ground`, `--text-body`, `--primary-fill`, and the
 * older names that now point at them, `--background`, `--foreground`, `--primary`) arrive already
 * resolved for Warpcore on the ground that is showing. `theme` only says which ground that is.
 */
export type ThemeSnapshot = {
  theme: "light" | "dark";
  tokens: Record<string, string>;
};

export type FontFile = { family: string; data: ArrayBuffer; descriptors: FontFaceDescriptors };

/**
 * Where tokens are defined: Unicron's `:root`, its two grounds (`.light`, `.dark`) and its app themes
 * (`[data-theme]`, `[data-theme="warpcore"]`), and Tailwind's `:root, :host` theme.
 */
const TOKEN_SCOPE = /(^|,)\s*(:root|:host|html|\.dark|\.light|\[data-theme(="[\w-]+")?\])\s*(,|$)/;
/** App-only component knobs and Tailwind's internals mean nothing to an artifact. */
const PRIVATE = /^--(c-|tw-)/;

let names: string[] | null = null;

function walk(rules: CSSRuleList, found: Set<string>) {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule && TOKEN_SCOPE.test(rule.selectorText)) {
      for (const property of Array.from(rule.style)) {
        if (property.startsWith("--") && !PRIVATE.test(property)) found.add(property);
      }
    }
    // Layers, media queries and nested rules.
    if ("cssRules" in rule) {
      try {
        walk((rule as CSSGroupingRule).cssRules, found);
      } catch {
        // Not readable; nothing of ours.
      }
    }
  }
}

/** The token names in the app's stylesheets. Found once; a theme change alters values, not names. */
export function tokenNames(): string[] {
  if (names) return names;
  const found = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules, found);
    } catch {
      // A stylesheet from another origin can't be read, and isn't Unicron's.
    }
  }
  names = [...found].sort();
  return names;
}

export function forgetTokenNames() {
  names = null;
}

export function themeSnapshot(): ThemeSnapshot {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const tokens: Record<string, string> = {};
  for (const name of tokenNames()) {
    const value = computed.getPropertyValue(name).trim();
    if (value) tokens[name] = value;
  }
  return { theme: root.classList.contains("dark") ? "dark" : "light", tokens };
}

const MAX_FONT_FILES = 8;
let fonts: Promise<FontFile[]> | null = null;

/**
 * The app's sans face, as files. An artifact can't load anything, so the bytes travel with the
 * message. Only the app's own files, and only for the face `--font-sans` names first.
 */
export function appFonts(): Promise<FontFile[]> {
  fonts ??= (async () => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").split(",")[0]?.trim().replace(/^["']|["']$/g, "");
    if (!family) return [];
    const faces: { url: string; descriptors: FontFaceDescriptors }[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of Array.from(rules)) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        if (rule.style.getPropertyValue("font-family").trim().replace(/^["']|["']$/g, "") !== family) continue;
        const src = /url\(["']?([^"')]+\.woff2)["']?\)/.exec(rule.style.getPropertyValue("src"))?.[1];
        if (!src) continue;
        const url = new URL(src, sheet.href ?? location.href);
        if (url.origin !== location.origin) continue;
        const descriptor = (name: string) => rule.style.getPropertyValue(name).trim() || undefined;
        faces.push({
          url: url.href,
          descriptors: { style: descriptor("font-style"), weight: descriptor("font-weight"), unicodeRange: descriptor("unicode-range"), display: "swap" },
        });
      }
    }
    const files = await Promise.all(
      faces.slice(0, MAX_FONT_FILES).map(async ({ url, descriptors }) => {
        try {
          const response = await fetch(url);
          return response.ok ? { family, data: await response.arrayBuffer(), descriptors } : null;
        } catch {
          return null;
        }
      }),
    );
    return files.filter((file): file is FontFile => file !== null);
  })();
  return fonts;
}
