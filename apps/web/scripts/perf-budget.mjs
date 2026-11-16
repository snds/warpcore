// `pnpm perf:bundle` checks the built bundle against perf-budgets.json, and every run checks the ratchet: no
// budget in perf-budgets.json may be looser than on the commit before, unless that commit's message (or, for a merge,
// a merged commit's) says why in a `Perf-budget-raised:` line. Run after `pnpm build`.
//
//   node scripts/perf-budget.mjs bundle          bundle sizes against their budgets
//   node scripts/perf-budget.mjs ratchet         only the ratchet
//   node scripts/perf-budget.mjs tighten [file]  lowers budgets to just above figures measured (the bundle's,
//                                                and a phone run's perf.json from CI's artifact if given)
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const budgetsPath = join(web, "perf-budgets.json");
const budgets = JSON.parse(readFileSync(budgetsPath, "utf8"));
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length;

/** What the first load fetches before anything is lazy, and everything there is. Sizes are gzipped KB. */
export function measureBundle(dist = join(web, "dist")) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const refs = (pattern) => [...html.matchAll(pattern)].map((match) => join(dist, match[1]));
  const initialJs = [...new Set([...refs(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/g), ...refs(/<link[^>]+rel="modulepreload"[^>]+href="\/([^"]+)"/g)])];
  const initialCss = refs(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"]+)"/g);
  const assets = join(dist, "assets");
  const allJs = readdirSync(assets).filter((name) => name.endsWith(".js")).map((name) => join(assets, name));
  const largestLazy = Math.max(0, ...allJs.filter((file) => !initialJs.includes(file)).map(gz));
  return {
    initialJsGzipKb: kb(initialJs.reduce((sum, file) => sum + gz(file), 0)),
    initialCssGzipKb: kb(initialCss.reduce((sum, file) => sum + gz(file), 0)),
    largestLazyChunkGzipKb: kb(largestLazy),
    totalJsGzipKb: kb(allJs.reduce((sum, file) => sum + gz(file), 0)),
    files: allJs.length,
    _bytesOnDisk: allJs.reduce((sum, file) => sum + statSync(file).size, 0),
  };
}

/** Every number in `limits` checked against `measured`. Returns the lines that failed. */
export function overBudget(limits, measured) {
  return Object.entries(limits)
    .filter(([key, limit]) => typeof limit === "number" && typeof measured[key] === "number" && measured[key] > limit)
    .map(([key, limit]) => `${key}: ${measured[key]} is over its budget of ${limit}`);
}

/** Budgets looser now than in `before`. Both are perf-budgets.json's shape. */
export function loosened(before, now) {
  const found = [];
  for (const group of ["bundle", "phone"]) {
    for (const [key, limit] of Object.entries(before[group] ?? {})) {
      if (typeof limit !== "number") continue;
      const next = now[group]?.[key];
      if (typeof next !== "number" || next > limit) found.push(`${group}.${key}: ${limit} → ${next ?? "removed"}`);
    }
  }
  // The phone test slows each runner to the reference phone (reference / the runner's own time), so a lower reference is a faster phone.
  const reference = before.calibration?.referenceBenchMs;
  const nextReference = now.calibration?.referenceBenchMs;
  if (typeof reference === "number" && !(typeof nextReference === "number" && nextReference >= reference)) {
    found.push(`calibration.referenceBenchMs: ${reference} → ${nextReference ?? "removed"}`);
  }
  return found;
}

const committed = (ref) => {
  try {
    return JSON.parse(execFileSync("git", ["show", `${ref}:apps/web/perf-budgets.json`], { cwd: web, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return null;
  }
};

/**
 * In CI, the commit against the one before it. Before a commit, with budgets edited, the edit against HEAD: that can
 * only warn, since the message that would excuse it isn't written yet.
 */
function ratchet() {
  const head = committed("HEAD");
  const uncommitted = head !== null && JSON.stringify(head) !== JSON.stringify(budgets);
  const before = uncommitted ? head : committed("HEAD~1");
  if (!before) {
    console.log("perf ratchet: no earlier budgets to compare with");
    return true;
  }
  const looser = loosened(before, budgets);
  if (!looser.length) {
    console.log("perf ratchet: OK, no budget is looser than before");
    return true;
  }
  if (uncommitted) {
    console.warn(`perf ratchet: looser than HEAD, so CI will refuse it unless the commit has a "Perf-budget-raised:" line:\n  ${looser.join("\n  ")}`);
    return true;
  }
  // On a pull request CI checks out a merge commit, whose own message is "Merge … into …". The words that excuse
  // a raise are then in the commits the merge brings in (its second parent's side), so read those.
  const git = (...args) => execFileSync("git", args, { cwd: web, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let message = git("log", "-1", "--format=%B");
  try {
    if (git("rev-list", "--parents", "-n", "1", "HEAD").trim().split(" ").length === 3) message += "\n" + git("log", "--format=%B", "HEAD^1..HEAD^2");
  } catch {
    // A shallow clone without the merged commits: only the merge's own message counts.
  }
  if (/^Perf-budget-raised: \S/m.test(message)) {
    console.log(`perf ratchet: raised, and the commit says why:\n  ${looser.join("\n  ")}`);
    return true;
  }
  console.error(`perf ratchet: budgets only tighten. Looser than the last commit:\n  ${looser.join("\n  ")}\nTo raise one on purpose, say why in a "Perf-budget-raised:" line in the commit message.`);
  return false;
}

const BUNDLE_KEYS = ["initialJsGzipKb", "initialCssGzipKb", "largestLazyChunkGzipKb", "totalJsGzipKb"];
/** What e2e/perf.e2e.ts measures on the phone profile, in ms. */
const PHONE_KEYS = ["fcpMs", "lcpMs", "longTaskMs", "interactionMs", "readyMs"];
const headroom = (value, margin, step) => Math.ceil((value * (1 + margin)) / step) * step;

function tighten(phoneFile) {
  const next = structuredClone(budgets);
  const bundle = measureBundle();
  for (const key of BUNDLE_KEYS) {
    if (typeof bundle[key] === "number") next.bundle[key] = Math.min(next.bundle[key] ?? Infinity, headroom(bundle[key], budgets.margins.bundle, 0.5));
  }
  if (phoneFile) {
    const phone = JSON.parse(readFileSync(phoneFile, "utf8"));
    for (const key of PHONE_KEYS) {
      if (typeof phone[key] === "number") next.phone[key] = Math.min(next.phone[key] ?? Infinity, headroom(phone[key], budgets.margins.phone, 10));
    }
  }
  writeFileSync(budgetsPath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(JSON.stringify(next, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2] ?? "bundle";
  if (mode === "tighten") {
    tighten(process.argv[3]);
  } else {
    let ok = ratchet();
    if (mode === "bundle") {
      const { _bytesOnDisk, ...measured } = measureBundle();
      const failed = overBudget(budgets.bundle, measured);
      console.log(`perf bundle (gzipped KB): ${Object.entries(measured).map(([key, value]) => `${key} ${value}${typeof budgets.bundle[key] === "number" ? `/${budgets.bundle[key]}` : ""}`).join(", ")}`);
      if (failed.length) {
        console.error(`perf bundle: over budget:\n  ${failed.join("\n  ")}`);
        ok = false;
      }
    }
    process.exit(ok ? 0 : 1);
  }
}
