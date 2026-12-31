import { readFileSync } from "node:fs";
import tokens from "@unicron/tokens";
import type { Plugin } from "vite";
import colors from "./colors.json" with { type: "json" };

/**
 * How VS Code looks and starts in code mode: built with the app, into `dist/editor/`, from the same tokens the app is
 * drawn with. Warpcore's own server adds it to its copy of VS Code (apps/api/src/local/editor/look.ts).
 */
type Mode = "light" | "dark";
type Token = { value: string; dark?: string };
const all = tokens.tokens as Record<string, Token>;
const read = (file: string) => readFileSync(new URL(file, import.meta.url));

/** Warpcore's own accent, over the one Unicron comes with. */
const theme = Object.fromEntries([...read("../src/warpcore-theme.css").toString().matchAll(/(--g-theme-[\w-]+):\s*(#\w+)/g)].map((it) => [it[1]!, it[2]!]));

/** A token's color in this mode, by following what it points at. VS Code takes only hex. */
export function hex(name: string, mode: Mode): string {
  const token = all[name];
  let value = mode === "dark" ? (token?.dark ?? token?.value) : token?.value;
  for (let link; (link = /^var\((--[\w-]+)\)$/.exec(value ?? "")); ) value = theme[link[1]!] ?? all[link[1]!]?.value;
  if (!value || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(value)) throw new Error(`${name} has no hex color to give VS Code: ${value}`);
  return value.toUpperCase();
}

const parts = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
const light = (color: string) => {
  const [r, g, b] = parts(color).map((it) => (it / 255 <= 0.04045 ? it / 255 / 12.92 : ((it / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
export const contrast = (a: string, b: string) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};
/** Some of Unicron's colors are for marks. As words in code they're moved toward the ink until they read easily (WCAG AA). */
export function asText(name: string, mode: Mode): string {
  const [color, ink] = [parts(hex(name, mode)), parts(hex("--text-body", mode))];
  const grounds = [hex("--surface-ground", mode), hex("--surface-sunken", mode)];
  for (let share = 0; ; share += 0.05) {
    const mixed = `#${color.map((it, i) => Math.round(it + (ink[i]! - it) * share).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    if (share >= 1 || grounds.every((it) => contrast(mixed, it) >= 4.5)) return mixed;
  }
}

/** The names colors.json uses. One with a `/` there is that color, at that much of its strength in hex. */
const roles = (mode: Mode): Record<string, string> => ({
  none: "#00000000",
  shadow: "#00000033",
  ground: hex("--surface-ground", mode),
  sunken: hex("--surface-sunken", mode),
  popover: hex("--surface-popover", mode),
  hover: hex("--surface-hover", mode),
  selected: hex("--surface-selected", mode),
  rule: hex("--line-rule", mode),
  line: hex("--line-strong", mode),
  focus: hex("--line-focus", mode),
  body: hex("--text-body", mode),
  secondary: hex("--text-secondary", mode),
  label: hex("--text-label", mode),
  faint: asText("--text-faint", mode),
  accent: hex("--primary-fill", mode),
  onAccent: hex("--primary-on-fill", mode),
  accentText: hex("--primary-text", mode),
  accentSoft: hex("--primary-soft", mode),
  critical: hex("--critical-text", mode),
  done: hex("--status-done", mode),
  work: hex("--status-working", mode),
  added: `${hex("--status-done", mode)}24`,
  removed: `${hex("--critical-text", mode)}24`,
  blue: asText("--label-blue", mode),
  teal: asText("--label-teal", mode),
  purple: asText("--label-purple", mode),
  pink: asText("--label-pink", mode),
  amber: asText("--label-amber", mode),
  green: asText("--label-green", mode),
  orange: asText("--label-orange", mode),
});

export function colorTheme(mode: Mode) {
  const role = roles(mode);
  const color = (name: string) => {
    const [base, strength = ""] = name.split("/");
    if (!role[base!]) throw new Error(`colors.json names a color there isn't: ${name}`);
    return role[base!] + strength;
  };
  const places: Record<string, string> = {
      ...Object.fromEntries(Object.entries(colors.interface).flatMap(([name, ids]) => ids.map((place) => [place, color(name)]))),
      "terminal.ansiBlack": role[mode === "light" ? "body" : "sunken"]!,
  };
  return {
    name: THEMES[mode],
    type: mode,
    semanticHighlighting: false,
    colors: places,
    tokenColors: colors.code.map((it) => ({ scope: it.scopes, settings: { foreground: color(it.color) } })),
  };
}

export const THEMES = { light: "Unicron Light", dark: "Unicron Dark" };

/**
 * What VS Code starts with here. They're defaults, so a person's own choice always wins. Some are Unicron's look; the rest
 * turn off what Warpcore does itself (its chat, updates, sending code) or what would send something out.
 */
export const DEFAULTS = {
  "workbench.iconTheme": "unicron-files",
  "workbench.productIconTheme": "unicron",
  "workbench.experimental.modernUIEditorTabStyle": "pill",
  "workbench.startupEditor": "none",
  "workbench.tips.enabled": false,
  "workbench.editor.empty.hint": "hidden",
  "workbench.layoutControl.enabled": false,
  "workbench.secondarySideBar.showLabels": true,
  "workbench.secondarySideBar.defaultVisibility": "hidden",
  "window.commandCenter": false,
  "window.menuBarVisibility": "compact",
  "window.customTitleBarVisibility": "never",
  "editor.fontFamily": "'Geist Mono Variable', ui-monospace, Menlo, monospace",
  "editor.fontSize": 13,
  "editor.lineHeight": 22,
  "editor.minimap.enabled": false,
  "editor.scrollBeyondLastLine": false,
  "breadcrumbs.enabled": false,
  "scm.defaultViewMode": "list",
  "files.autoSave": "afterDelay",
  "comments.openView": "never",
  "chat.disableAIFeatures": true,
  "telemetry.telemetryLevel": "off",
  "extensions.ignoreRecommendations": true,
  "security.workspace.trust.enabled": false,
  "task.allowAutomaticTasks": "off",
  "remote.autoForwardPorts": false,
  "git.autofetch": false,
  "git.openRepositoryInParentFolders": "never",
  "git.showActionButton": { commit: false, publish: false, sync: false },
};

/** Unicron's corners and typefaces, for workbench.css. The font files are the app's own: VS Code's door hands them on by these names. */
function shapes(): string {
  const value = (name: string) => {
    let it = all[name]?.value;
    for (let link; (link = /^var\((--[\w-]+)\)$/.exec(it ?? "")); ) it = all[link[1]!]?.value;
    if (!it) throw new Error(`Unicron has no ${name}`);
    return it;
  };
  const names = ["--radius-xs", "--radius-control", "--radius-md", "--radius-lg", "--radius-xl", "--radius-round", "--font-sans"];
  const face = (family: string, file: string) => `@font-face { font-family: "${family}"; src: url("/_warpcore/${file}.woff2") format("woff2"); font-weight: 100 900; font-display: block; }`;
  return [face("Geist Variable", "geist-latin"), face("Geist Mono Variable", "geist-mono-latin"), `:root { ${names.map((name) => `${name}: ${value(name)};`).join(" ")} }`, ""].join("\n");
}

/** The manifest of the extension that brings the themes, a chat's changes, and its comments. VS Code reads it as `package.json`. */
const manifest = {
  name: "warpcore",
  publisher: "snds",
  displayName: "Warpcore",
  version: "1.0.0",
  engines: { vscode: "^1.100.0" },
  // In VS Code's page, where the app can reach it. It runs nothing from the folder, so it works in a copy nobody has trusted.
  browser: "./main.js",
  extensionKind: ["web"],
  activationEvents: ["onStartupFinished"],
  capabilities: { untrustedWorkspaces: { supported: true }, virtualWorkspaces: true },
  contributes: {
    commands: [
      { command: "warpcore.comment.send", title: "Send to agent" },
      { command: "warpcore.comment.note", title: "Save note" },
      { command: "warpcore.comment.resolve", title: "Resolve", icon: "$(pass)" },
      { command: "warpcore.comment.delete", title: "Delete", icon: "$(trash)" },
    ],
    menus: {
      commandPalette: ["send", "note", "resolve", "delete"].map((it) => ({ command: `warpcore.comment.${it}`, when: "false" })),
      "comments/commentThread/context": [
        { command: "warpcore.comment.send", group: "inline@1", when: "commentController == warpcore && warpcore.canSend" },
        { command: "warpcore.comment.note", group: "inline@2", when: "commentController == warpcore" },
      ],
      "comments/commentThread/title": [{ command: "warpcore.comment.resolve", group: "navigation", when: "commentController == warpcore && !commentThreadIsEmpty" }],
      "comments/comment/title": [{ command: "warpcore.comment.delete", group: "inline@1", when: "commentController == warpcore && comment == note" }],
    },
    themes: [
      { id: THEMES.light, label: THEMES.light, uiTheme: "vs", path: "./light.json" },
      { id: THEMES.dark, label: THEMES.dark, uiTheme: "vs-dark", path: "./dark.json" },
    ],
    iconThemes: [{ id: "unicron-files", label: "Unicron", path: "./icons/files.json" }],
    productIconThemes: [{ id: "unicron", label: "Unicron", path: "./icons/ui.json" }],
  },
};

export function editorLook(): Plugin {
  return {
    name: "warpcore-editor-look",
    apply: "build",
    generateBundle() {
      const add = (fileName: string, source: string | Uint8Array) => this.emitFile({ type: "asset", fileName: `editor/${fileName}`, source });
      add("extension/package.json", JSON.stringify(manifest));
      for (const mode of ["light", "dark"] as const) add(`extension/${mode}.json`, JSON.stringify(colorTheme(mode)));
      for (const file of ["files.json", "ui.json", "ms.woff2", "msf.woff2"]) add(`extension/icons/${file}`, read(`./icons/${file}`));
      add("extension/main.js", read("./extension.cjs"));
      add("code.js", read("./code.js"));
      add("defaults.json", JSON.stringify(DEFAULTS));
      add("workbench.css", shapes() + read("./workbench.css").toString());
    },
  };
}
