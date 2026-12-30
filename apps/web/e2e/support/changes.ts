import { FIRST, message, NOW, proposal, taskOf } from "./panel-api";

/** A repo with one piece of work's changes in it: six files by hand and a lockfile, for the Changes and Files tabs. */
const css = [...Array.from({ length: 7 }, (_, at) => `.settings-row-${at + 1} { display: flex; }`), ".settings-label {", "  color: var(--text-faint);", "  font-size: var(--type-caption);", "}", ...Array.from({ length: 12 }, (_, at) => `.settings-gap-${at + 1} { gap: var(--space-2); }`), ".settings-hint { opacity: 0.5; }", ".settings-end { margin: 0; }"];
const page = Array.from({ length: 60 }, (_, at) => `const row${at + 1} = <SettingsRow key="${at + 1}" label={labels[${at + 1}]} />;`);

const edit = (path: string, was: string[], swaps: Record<number, string[]>) => {
  const hunks = Object.entries(swaps).map(([at, lines]) => {
    const line = Number(at);
    const [from, to] = [Math.max(1, line - 1), Math.min(was.length, line + 1)];
    return [`@@ -${from},${to - from + 1} +${from},${to - from + lines.length} @@`, ...was.slice(from - 1, line - 1).map((it) => ` ${it}`), `-${was[line - 1]}`, ...lines.map((it) => `+${it}`), ...was.slice(line, to).map((it) => ` ${it}`)].join("\n");
  });
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${hunks.join("\n")}\n`;
};
const fresh = (path: string, lines: string[]) => `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((it) => `+${it}`).join("\n")}\n`;
const lock = Array.from({ length: 80 }, (_, at) => `  dependency-${at + 1}: 1.0.${at}`);

export const REPO = { remote: "https://github.com/snds/dsa.git", baseRef: "main" };
export const FILES: Record<string, string> = {
  "src/settings/settings.css": css.join("\n") + "\n",
  "src/settings/settings-page.tsx": page.join("\n") + "\n",
  "src/ui/field-row.tsx": page.slice(0, 20).join("\n") + "\n",
  "src/theme/theme-dark.css": css.slice(0, 12).join("\n") + "\n",
  "pnpm-lock.yaml": lock.join("\n") + "\n",
  "public/icon.svg": "<svg />\n",
  "src/settings/pages.ts": "export const pages = [];\n",
  "src/settings/use-rows.ts": "export const useRows = () => [];\n",
  "package.json": '{\n  "name": "dsa"\n}\n',
  "README.md": "# DSA\n",
};
const cssNow = edit("src/settings/settings.css", css, { 9: ["  color: var(--text-secondary);"], 24: [".settings-hint { color: var(--text-secondary); }"] });
export const DIFF = [
  cssNow,
  edit("src/settings/settings-page.tsx", page, { 10: ["const row10 = <SettingsRow tone=\"plain\" key=\"10\" label={labels[10]} />;", "const note = labels.note;"], 40: ["const row40 = null;"] }),
  fresh("src/settings/labels.test.tsx", ["import { labels } from \"./labels\";", "", "it(\"reads every label\", () => {", "  expect(labels).toHaveLength(60);", "});"]),
  edit("src/ui/field-row.tsx", page.slice(0, 20), { 5: ["const row5 = null;"] }),
  edit("src/theme/theme-dark.css", css.slice(0, 12), { 3: [".settings-row-3 { display: grid; }"] }),
  edit("pnpm-lock.yaml", lock, { 10: lock.slice(20, 60).map((it) => it.replace("1.0", "1.1")) }),
].join("");
export const LATEST = edit("src/settings/settings.css", css, { 24: [".settings-hint { color: var(--text-secondary); }"] });

const WORK = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const changed = [...DIFF.matchAll(/^diff --git a\/(.+) b\/.+\n(new file)?/gm)].map((it) => ({ path: it[1]!, change: it[2] ? "added" : "modified" }));
/** The work, with its changes waiting. Give it more to have it asked again, sent, or stopped. */
export const work = (over: Record<string, unknown> = {}) =>
  taskOf(1, { title: "Make settings labels readable in dark theme", asked: true, state: "needs_you", stepsDone: 2, repo: REPO, waiting: { ...proposal(changed), applyAs: "pull_request" }, updatedAt: NOW, context: { state: "attached", skills: [], files: [{ path: "docs/design-tokens.md", tokens: 900 }], tokens: 900, left: [] }, ...over });
export const TALK = [
  message(FIRST, 1, "user", { content: "The labels on the settings page are too faint to read in dark theme. Fix them." }),
  message(FIRST, 2, "assistant", { content: "Done. The labels now use the lighter gray from the rest of the app." }),
];
/** Something said about a line, and what came back. */
export const ABOUT = [
  ...TALK,
  message(FIRST, 3, "user", { content: "Is this gray light enough on black?", about: { taskId: WORK, path: "src/settings/settings.css", line: 24, side: "new", code: ".settings-hint { color: var(--text-secondary); }" } }),
  message(FIRST, 4, "assistant", { content: "Yes. It's the same gray the rest of the app uses for small text." }),
];
const noteOn = (n: number, path: string, line: number, code: string, body: string, over: object = {}) => ({ id: `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`, place: { kind: "line", taskId: WORK, path, line, side: "new", code }, body, messageId: null, resolved: false, createdAt: new Date().toISOString(), ...over });
export const NOTES = [
  noteOn(1, "src/settings/settings.css", 9, "  color: var(--text-secondary);", "Look at how Unicron's own field does this before we ship."),
  noteOn(2, "src/settings/settings.css", 24, ".settings-hint { color: var(--text-secondary); }", "Is this gap right on small screens?"),
  noteOn(3, "src/settings/settings.css", 9, "  color: var(--text-secondary);", "Too light.", { resolved: true }),
];
export const withWork = { repo: REPO, files: FILES, tasks: [work()], diffs: { [WORK]: DIFF }, messages: TALK, me: "you@this-computer.local" };
