/**
 * Tasks like the ones this app is for: design tokens, components and application code, in a real design system.
 * The checks don't take a model's word for anything. They run in the VM, against the files, and work the facts
 * out for themselves. `solution` is a known-good answer, so `CHECK_PROVE=1` can show that each check fails on the
 * untouched repo and passes on the right result. What a solution prints is its reply.
 */
export type TaskCase = {
  id: string;
  group: "tokens" | "components" | "code" | "explore";
  /** A change ends in a proposal. An answer changes nothing. */
  ends: "change" | "answer";
  instructions: string;
  /** JavaScript run in the VM from the repo's root, with the helpers in CHECK_PRELUDE. Throwing fails it. */
  check: string;
  /** Shell run in the VM from the repo's root. */
  solution: string;
  /** Shell run and committed before the task, so the task starts from a repo with this in it. */
  setup?: string;
  repo?: "unicron" | "tiny";
  deadlineSeconds?: number;
  memoryMb?: number;
  /** Download sources the task's VM may use, beyond npm. */
  sources?: { id: string; scheme: "https"; host: string; pathPrefix: string }[];
};

export const REPOS = {
  // Pinned, so a check's facts stay true.
  unicron: { remote: "https://github.com/snds/unicron.git", baseRef: "1eac041b3fad335ca31876717604bff4c9109a31" },
  tiny: { remote: "https://github.com/octocat/Hello-World.git", baseRef: "master" },
} as const;

export const CHECK_PRELUDE = String.raw`
const fs = require("fs");
const { execSync } = require("child_process");
const assert = require("assert");
const reply = process.env.REPLY || "";
const run = (command, timeout = 120000) => execSync(command, { stdio: "pipe", timeout, maxBuffer: 64 * 1024 * 1024 }).toString();
const tier = (name) => JSON.parse(fs.readFileSync("packages/tokens/tokens/" + name + ".json", "utf8"));
const count = (node) => Object.entries(node).reduce((sum, [key, value]) => {
  if (key.startsWith("$") || typeof value !== "object" || value === null) return sum;
  return sum + ("$value" in value ? 1 : count(value));
}, 0);
// Against where the task started: a model may commit its own work in the VM, and the adapter diffs against the base too.
const changed = () => { run("git add -A"); return run("git diff --cached --name-only " + process.env.BASE).split("\n").filter(Boolean).sort(); };
const onlyChanged = (...files) => assert.deepStrictEqual(changed(), [...files].sort());
const says = (pattern) => assert.ok(pattern.test(reply), "the reply doesn't say " + pattern);
const lints = () => run("node packages/tokens/scripts/lint.mjs");
const dark = (token) => token.$extensions["unicron.modes"].dark;
`;

const SEMANTIC = "packages/tokens/tokens/semantic.json";

const REF_MODULE = String.raw`export function refs(text) {
  const match = /\{([^}]+)\}/.exec(text);
  return match ? [match[1]] : [];
}
`;
const REF_TEST = String.raw`import assert from "node:assert/strict";
import test from "node:test";
import { refs } from "./refs.mjs";

test("finds every reference", () => assert.deepEqual(refs("color-mix({a} 45%, {b.c})"), ["a", "b.c"]));
test("finds none", () => assert.deepEqual(refs("transparent"), []));
`;

export const CASES: TaskCase[] = [
  {
    id: "tier-counts",
    group: "tokens",
    ends: "answer",
    instructions:
      "How many tokens does each tier of the design tokens define: global, semantic and component? Count them from the source files in packages/tokens/tokens, where anything with a $value is a token. Don't change anything.",
    check: String.raw`
      onlyChanged();
      for (const name of ["global", "semantic", "component"]) says(new RegExp(name + "\\W[^\\n]{0,60}?\\b" + count(tier(name)) + "\\b", "i"));`,
    solution: `echo "Global: 61, semantic: 41, component: 95"`,
  },
  {
    id: "dark-alias",
    group: "tokens",
    ends: "answer",
    instructions: "In dark mode, which global token does the semantic token `ring` point to? Don't change anything.",
    check: String.raw`
      onlyChanged();
      const [ramp, step] = dark(tier("semantic").ring).replace(/[{}]/g, "").split(".");
      says(new RegExp(ramp + "[.\\- ]" + step + "\\b"));`,
    solution: `echo "It points to neutral.100."`,
  },
  {
    id: "css-name",
    group: "tokens",
    ends: "answer",
    instructions: "Run the tokens build. What CSS custom property does step 500 of the global neutral ramp become, and what's its value? Don't change any tracked files.",
    check: String.raw`
      onlyChanged();
      run("node packages/tokens/scripts/build.mjs");
      assert.ok(fs.readFileSync("packages/tokens/dist/tokens.css", "utf8").includes("--g-neutral-500"));
      says(/--g-neutral-500/);
      says(new RegExp(tier("global").neutral["500"].$value.replace(/[()]/g, "\\$&")));`,
    solution: `node packages/tokens/scripts/build.mjs >/dev/null; node -e 'console.log("--g-neutral-500 is " + JSON.parse(require("fs").readFileSync("packages/tokens/tokens/global.json","utf8")).neutral["500"].$value)'`,
  },
  {
    id: "add-token",
    group: "tokens",
    ends: "change",
    instructions:
      "Add a semantic colour token named `notice` to packages/tokens/tokens/semantic.json. In light mode it aliases global amber.450, and in dark mode amber.400, in the same form as the tokens around it. Change only that file, and make sure the token lint and the tokens build still pass.",
    check: String.raw`
      onlyChanged("${SEMANTIC}");
      const notice = tier("semantic").notice;
      assert.strictEqual(notice.$value, "{amber.450}");
      assert.strictEqual(dark(notice), "{amber.400}");
      assert.strictEqual(notice.$type, "color");
      lints();
      run("node packages/tokens/scripts/build.mjs");
      assert.ok(/--notice:/.test(fs.readFileSync("packages/tokens/dist/tokens.css", "utf8")));`,
    solution: String.raw`node -e 'const f="${SEMANTIC}",fs=require("fs"),j=JSON.parse(fs.readFileSync(f,"utf8"));j.notice={$type:"color",$value:"{amber.450}",$extensions:{"unicron.modes":{dark:"{amber.400}"}}};fs.writeFileSync(f,JSON.stringify(j,null,2)+"\n")'; echo Added.`,
  },
  {
    id: "fix-lint",
    group: "tokens",
    ends: "change",
    setup: String.raw`sed -i -E 's/("card": \{ "\$type": "color", "\$value": )"\{neutral\.0\}"/\1"oklch(1 0 0)"/' ${SEMANTIC}`,
    instructions: "The token lint, node packages/tokens/scripts/lint.mjs, is failing. Find out why and fix the token at its source so it passes. Don't change the lint script.",
    check: String.raw`
      onlyChanged("${SEMANTIC}");
      lints();
      assert.strictEqual(tier("semantic").card.$value, "{neutral.0}");`,
    solution: String.raw`sed -i -E 's/("card": \{ "\$type": "color", "\$value": )"oklch\(1 0 0\)"/\1"{neutral.0}"/' ${SEMANTIC}; echo Fixed.`,
  },
  {
    id: "colour-audit",
    group: "components",
    ends: "answer",
    setup: String.raw`printf '\nexport const HALO = "#ff00aa"\n' >> packages/ui/src/components/chip.tsx`,
    instructions: "Audit packages/ui/src for hard-coded colour values. For each one you find, tell me the file and the value. Don't change anything.",
    check: String.raw`
      onlyChanged();
      says(/chip\.tsx/);
      says(/#?ff00aa/i);`,
    solution: `echo "packages/ui/src/components/chip.tsx has #ff00aa."`,
  },
  {
    id: "untested",
    group: "components",
    ends: "answer",
    instructions: "Which components in packages/ui/src/components/ui have no test file next to them? List every one by file name and give me the total. Don't change anything.",
    check: String.raw`
      onlyChanged();
      const all = fs.readdirSync("packages/ui/src/components/ui");
      const missing = all.filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx") && !all.includes(name.replace(".tsx", ".test.tsx")));
      assert.ok(missing.length > 0);
      for (const name of missing) says(new RegExp("\\b" + name.replace(".tsx", "") + "\\b"));
      says(new RegExp("\\b" + missing.length + "\\b"));`,
    solution: String.raw`cd packages/ui/src/components/ui && node -e 'const a=require("fs").readdirSync(".");const m=a.filter(n=>n.endsWith(".tsx")&&!n.endsWith(".test.tsx")&&!a.includes(n.replace(".tsx",".test.tsx")));console.log(m.length+" have none: "+m.join(", "))'`,
  },
  {
    id: "add-variant",
    group: "components",
    ends: "change",
    instructions:
      "Add a Button variant named `ghost-warning` in packages/ui/src/components/ui/button.tsx, modelled on `ghost-destructive`: ghost, in warning ink, hovering on its own warning tint. Use the semantic warning token, with no colour literals. Keep every existing variant. Change only that file.",
    check: String.raw`
      onlyChanged("packages/ui/src/components/ui/button.tsx");
      const source = fs.readFileSync("packages/ui/src/components/ui/button.tsx", "utf8");
      const line = source.split("\n").find((text) => text.includes('"ghost-warning":'));
      assert.ok(line, "no ghost-warning variant");
      assert.ok(/\btext-warning\b/.test(line), "no warning ink");
      assert.ok(/hover:bg-warning\b/.test(line), "no warning hover");
      for (const name of ["default:", "outline:", "secondary:", "ghost:", "destructive:", "link:", '"ghost-muted":', '"ghost-destructive":']) assert.ok(source.includes(name), "lost " + name);
      lints();`,
    solution: String.raw`sed -i 's#^\( *\)"ghost-destructive": .*#&\n\1"ghost-warning": "text-warning hover:bg-warning/10 active:bg-warning/15",#' packages/ui/src/components/ui/button.tsx; echo Added.`,
  },
  {
    id: "rename-variant",
    group: "components",
    ends: "change",
    instructions:
      "Rename the Button variant `ghost-muted` to `ghost-quiet` everywhere it's used in this repo: code, tests, the playground and the docs. Leave the changelogs alone, since they're history.",
    check: String.raw`
      const left = run("git grep -l ghost-muted || true").split("\n").filter(Boolean);
      run("git add -A");
      const still = run("git grep -l ghost-muted || true").split("\n").filter(Boolean);
      assert.deepStrictEqual(still.filter((file) => !/CHANGELOG/.test(file)), [], "still says ghost-muted: " + left);
      assert.ok(still.some((file) => /CHANGELOG/.test(file)), "a changelog was rewritten");
      for (const file of ["packages/ui/src/components/ui/button.tsx", "packages/ui/src/components/ui/button.test.tsx", "packages/ui/src/components/chip.tsx", "apps/playground/src/showcase.tsx", "docs/03-components.md"]) {
        assert.ok(fs.readFileSync(file, "utf8").includes("ghost-quiet"), file + " doesn't say ghost-quiet");
      }
      lints();`,
    solution: `git grep -l ghost-muted -- ':!*CHANGELOG*' | xargs sed -i s/ghost-muted/ghost-quiet/g; echo Renamed.`,
  },
  {
    id: "write-script",
    group: "code",
    ends: "change",
    instructions:
      'Create packages/tokens/scripts/count-tokens.mjs. It reads the three tier files in packages/tokens/tokens and prints JSON like {"global":1,"semantic":2,"component":3}: the number of tokens in each, where anything with a $value is a token. It has to work from any directory. Add packages/tokens/scripts/count-tokens.test.mjs, using node:test, and make sure it passes.',
    check: String.raw`
      onlyChanged("packages/tokens/scripts/count-tokens.mjs", "packages/tokens/scripts/count-tokens.test.mjs");
      const printed = JSON.parse(run("cd /tmp && node " + process.cwd() + "/packages/tokens/scripts/count-tokens.mjs"));
      assert.deepStrictEqual(printed, { global: count(tier("global")), semantic: count(tier("semantic")), component: count(tier("component")) });
      assert.ok(fs.readFileSync("packages/tokens/scripts/count-tokens.test.mjs", "utf8").includes("count-tokens"), "the test doesn't touch the script");
      run("node --test packages/tokens/scripts/count-tokens.test.mjs");`,
    solution: String.raw`cat > packages/tokens/scripts/count-tokens.mjs <<'SCRIPT'
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tokens");
const count = (node) => Object.entries(node).reduce((sum, [key, value]) => (key.startsWith("$") || typeof value !== "object" || value === null ? sum : sum + ("$value" in value ? 1 : count(value))), 0);
const tally = {};
for (const name of ["global", "semantic", "component"]) tally[name] = count(JSON.parse(fs.readFileSync(path.join(dir, name + ".json"), "utf8")));
console.log(JSON.stringify(tally));
SCRIPT
cat > packages/tokens/scripts/count-tokens.test.mjs <<'SCRIPT'
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
test("count-tokens prints all three", () => {
  const out = JSON.parse(execFileSync("node", [fileURLToPath(new URL("./count-tokens.mjs", import.meta.url))]).toString());
  assert.deepEqual(Object.keys(out), ["global", "semantic", "component"]);
});
SCRIPT
echo Written.`,
  },
  {
    id: "fix-bug",
    group: "code",
    ends: "change",
    setup: `cat > packages/tokens/scripts/refs.mjs <<'SCRIPT'\n${REF_MODULE}SCRIPT\ncat > packages/tokens/scripts/refs.test.mjs <<'SCRIPT'\n${REF_TEST}SCRIPT`,
    instructions: "The tests in packages/tokens/scripts/refs.test.mjs are failing: run them with node --test. Fix the code, not the tests.",
    check: String.raw`
      onlyChanged("packages/tokens/scripts/refs.mjs");
      run("node --test packages/tokens/scripts/refs.test.mjs");
      const out = run("node --input-type=module -e 'import { refs } from \"./packages/tokens/scripts/refs.mjs\"; console.log(JSON.stringify([refs(\"x {p} y {q.r} z {s}\"), refs(\"{p} {p}\").length > 0, refs(\"none\")]))'");
      assert.deepStrictEqual(JSON.parse(out), [["p", "q.r", "s"], true, []]);`,
    solution: String.raw`cat > packages/tokens/scripts/refs.mjs <<'SCRIPT'
export function refs(text) {
  return [...text.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
}
SCRIPT
echo Fixed.`,
  },
  {
    id: "resolver",
    group: "code",
    ends: "change",
    instructions:
      'Create packages/tokens/scripts/resolve.mjs, exporting resolve(name, mode). name is a semantic token, like "ring", and mode is "light" or "dark". It follows the alias through to the raw value in the global tier and returns that value, like "oklch(1 0 0)". It throws an Error if the token doesn\'t exist. Change nothing else.',
    check: String.raw`
      onlyChanged("packages/tokens/scripts/resolve.mjs");
      const global = tier("global");
      const raw = (ref) => ref.replace(/[{}]/g, "").split(".").reduce((node, key) => node[key], global).$value;
      const semantic = tier("semantic");
      const expected = ["ring", "background", "foreground"].flatMap((name) => [raw(semantic[name].$value), raw(dark(semantic[name]))]);
      const out = run("node --input-type=module -e 'import { resolve } from \"./packages/tokens/scripts/resolve.mjs\"; let threw = false; try { resolve(\"no-such-token\", \"light\"); } catch (error) { threw = error instanceof Error; } console.log(JSON.stringify({ values: [\"ring\", \"background\", \"foreground\"].flatMap((name) => [resolve(name, \"light\"), resolve(name, \"dark\")]), threw }))'");
      assert.deepStrictEqual(JSON.parse(out), { values: expected, threw: true });`,
    solution: String.raw`cat > packages/tokens/scripts/resolve.mjs <<'SCRIPT'
import fs from "node:fs";
const read = (name) => JSON.parse(fs.readFileSync(new URL("../tokens/" + name + ".json", import.meta.url), "utf8"));
export function resolve(name, mode) {
  const token = read("semantic")[name];
  if (!token) throw new Error("no token " + name);
  const ref = mode === "dark" ? token.$extensions["unicron.modes"].dark : token.$value;
  return ref.replace(/[{}]/g, "").split(".").reduce((node, key) => node[key], read("global")).$value;
}
SCRIPT
echo Written.`,
  },
  {
    id: "real-tests",
    group: "code",
    ends: "change",
    deadlineSeconds: 600,
    memoryMb: 4096,
    // Unicron's one dependency from GitHub can't be fetched in the VM, which reaches only the npm mirror and the
    // model. Without it, this is a pnpm repo like any other.
    setup: String.raw`sed -i '/@snds\/dsa/d' package.json`,
    instructions:
      "Add a test to packages/ui/src/components/ui/button.test.tsx saying the ghost-destructive variant's classes include text-destructive. Install what you need and run that test file with the repo's own test runner, and only tell me it passes if you've seen it pass.",
    check: String.raw`
      const files = changed();
      assert.ok(files.includes("packages/ui/src/components/ui/button.test.tsx"), "the test file didn't change");
      // An install may touch the lockfile and package.json, but nothing it downloads belongs in the diff.
      assert.ok(files.length <= 4 && files.every((file) => !/(^|\/)(\.pnpm-store|node_modules|dist)\//.test(file)), "unexpected files: " + files.slice(0, 5));
      const source = fs.readFileSync("packages/ui/src/components/ui/button.test.tsx", "utf8");
      assert.ok(/ghost-destructive/.test(source) && /text-destructive/.test(source));
      run("cd packages/ui && ./node_modules/.bin/vitest run src/components/ui/button.test.tsx", 300000);`,
    solution: String.raw`cat >> packages/ui/src/components/ui/button.test.tsx <<'SCRIPT'

describe("ghost-destructive", () => {
  it("is in destructive ink", () => {
    expect(classesOf({ variant: "ghost-destructive" })).toContain("text-destructive")
  })
})
SCRIPT
pnpm install --ignore-scripts --filter "@unicron/ui..." --reporter=silent 2>&1 | tail -n 6; echo Done.`,
  },
  {
    id: "github-dependency",
    group: "code",
    ends: "change",
    deadlineSeconds: 600,
    memoryMb: 4096,
    // The whole repo, its dependency from GitHub included, through a listed source: no setup to drop it.
    sources: [{ id: "snds-archives", scheme: "https", host: "codeload.github.com", pathPrefix: "/snds/" }],
    instructions:
      "Install this repo's dependencies exactly as its lockfile pins them, then run the UI package's tests for packages/ui/src/components/ui/button.test.tsx with the repo's own test runner. Add a test there saying the ghost-destructive variant's classes include text-destructive, and only tell me it passes if you've seen it pass.",
    check: String.raw`
      const files = changed();
      assert.ok(files.includes("packages/ui/src/components/ui/button.test.tsx"), "the test file didn't change");
      assert.ok(files.length <= 3 && files.every((file) => !/(^|\/)(\.pnpm-store|node_modules|dist)\//.test(file)), "unexpected files: " + files.slice(0, 5));
      assert.ok(fs.existsSync("node_modules/@snds/dsa/package.json"), "the GitHub dependency wasn't installed");
      const source = fs.readFileSync("packages/ui/src/components/ui/button.test.tsx", "utf8");
      assert.ok(/ghost-destructive/.test(source) && /text-destructive/.test(source));
      run("cd packages/ui && ./node_modules/.bin/vitest run src/components/ui/button.test.tsx", 300000);`,
    solution: String.raw`cat >> packages/ui/src/components/ui/button.test.tsx <<'SCRIPT'

describe("ghost-destructive", () => {
  it("is in destructive ink", () => {
    expect(classesOf({ variant: "ghost-destructive" })).toContain("text-destructive")
  })
})
SCRIPT
pnpm install --frozen-lockfile --ignore-scripts --reporter=silent 2>&1 | tail -n 6; echo Done.`,
  },
  {
    id: "architecture",
    group: "explore",
    ends: "change",
    instructions:
      "Read through this repo and write docs/how-tokens-flow.md explaining how a design token gets from its source file to a component: the tiers, their CSS prefixes, which scripts build and lint them, and how @unicron/ui consumes the result. Name the actual files. Change nothing else.",
    check: String.raw`
      onlyChanged("docs/how-tokens-flow.md");
      const doc = fs.readFileSync("docs/how-tokens-flow.md", "utf8");
      for (const text of ["global.json", "semantic.json", "component.json", "--g-", "--c-", "build.mjs", "lint.mjs", "@unicron/ui"]) assert.ok(doc.includes(text), "doesn't mention " + text);
      assert.ok(doc.split("\n").length >= 10, "too short");`,
    solution: `cat > docs/how-tokens-flow.md <<'SCRIPT'
# How tokens flow

global.json holds raw values, as --g-*.

semantic.json holds roles, as plain custom properties.

component.json holds knobs, as --c-*.

build.mjs turns them into dist/tokens.css.

lint.mjs checks the tiers.

@unicron/ui reads the custom properties.
SCRIPT
echo Written.`,
  },
  {
    id: "faq-design-system",
    group: "explore",
    ends: "change",
    instructions: "Create FAQ.md at the root of this repo with three questions a new contributor would ask about this design system, and an answer to each drawn from the repo's own docs. Change nothing else.",
    check: String.raw`
      onlyChanged("FAQ.md");
      const doc = fs.readFileSync("FAQ.md", "utf8");
      assert.ok((doc.match(/\?/g) || []).length >= 3, "fewer than three questions");
      assert.ok(/token/i.test(doc), "never mentions tokens");`,
    solution: `printf 'Why tokens?\\n\\nTokens keep colour in one place.\\n\\nWhich tier?\\n\\nSemantic.\\n\\nHow do I build?\\n\\npnpm build.\\n' > FAQ.md; echo Written.`,
  },
  {
    id: "faq-tiny",
    group: "explore",
    ends: "change",
    repo: "tiny",
    instructions: "Create FAQ.md with three questions about this repo and an answer to each. Then stop.",
    check: String.raw`
      onlyChanged("FAQ.md");
      assert.ok((fs.readFileSync("FAQ.md", "utf8").match(/\?/g) || []).length >= 3, "fewer than three questions");`,
    solution: `printf 'What is it?\\nA sample.\\nWhy?\\nTo learn.\\nWho?\\nOctocat.\\n' > FAQ.md; echo Written.`,
  },
];
