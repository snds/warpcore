import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, type Locator, type Page, type TestInfo } from "@playwright/test";

/**
 * Flow walkthroughs (design harness G1, checks UX-17 and UX-18): one test per flow in design/flows/,
 * done end to end in one browser tab, moving between screens the way a person would. A step is a
 * click, a tap or a key that submits; typing is not. Where a test has to open a place by its address
 * instead of clicking to it, it says so with `jump`, and the harness sees the jump in the result.
 * A failure walkthrough breaks the step the flow lists as able to fail, then checks the person is told
 * and can recover. Each test writes its result to .design-harness/measured/flows/ at the repo root.
 */

const root = resolve(import.meta.dirname, "../../../..");
let commit: { sha: string; dirty: boolean } | null = null;
const head = () => {
  if (!commit) {
    const git = (args: string) => execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();
    commit = { sha: git("rev-parse HEAD"), dirty: git("status --porcelain -- apps packages") !== "" };
  }
  return commit;
};

type Run = { flow: string; kind: "walk" | "failure"; step: string | null; steps: number; jumps: string[]; reached: string[] };
const runs = new WeakMap<TestInfo, Run>();

export function flow(page: Page, id: string, failing?: string) {
  const run: Run = { flow: id, kind: failing ? "failure" : "walk", step: failing ?? null, steps: 0, jumps: [], reached: [] };
  runs.set(test.info(), run);
  return {
    async click(target: Locator) {
      run.steps += 1;
      await target.click();
    },
    /** Type what the person means (not a step), then send it with one press of `send` (one step). */
    async submit(field: Locator, text: string, send: Locator) {
      await field.fill(text);
      run.steps += 1;
      await send.click();
    },
    /** A flow step is done; `step` is its id in the flow file. */
    reached(step: string) {
      run.reached.push(step);
    },
    /** Opens a place by its address, because no click gets there from here. The result says so. */
    async jump(path: string, why: string) {
      run.jumps.push(`${path}: ${why}`);
      await page.goto(path);
    },
  };
}

/** Writes each flow test's result where the design harness reads it. Call once per file. */
export function recordFlows() {
  test.afterEach(async ({}, info) => {
    const run = runs.get(info);
    if (!run) return;
    const at = head();
    const name = run.kind === "walk" ? run.flow : `${run.flow}.failure.${run.step}`;
    const dir = resolve(root, ".design-harness/measured/flows");
    mkdirSync(dir, { recursive: true });
    const error = info.errors[0]?.message ? info.errors[0].message.replace(/\u001b\[[0-9;]*m/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" / ").slice(0, 300) : null;
    writeFileSync(
      resolve(dir, `${name}.json`),
      `${JSON.stringify({ commit: at.sha, dirty: at.dirty, measured_at: new Date().toISOString(), ...run, status: info.status === "passed" ? "passed" : "failed", error }, null, 2)}\n`,
    );
  });
}
