import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Locator } from "@playwright/test";

/**
 * Task walkthroughs (design harness G5, checks UX-03 and UX-04): one test per task in a screen's
 * brief, which does the task the way a person would and counts the steps. A step is one thing the
 * person does to move on: a click, a tap, or a key that submits. Typing what they mean is not a step.
 * The target comes from the brief itself (design/screens/<SCR>/brief.md), so the two never drift.
 */
export function stepTarget(screen: string, taskId: string): number {
  const brief = readFileSync(resolve(process.cwd(), "../../design/screens", screen, "brief.md"), "utf8");
  const at = brief.indexOf(`id: ${taskId}`);
  const m = at < 0 ? null : /step_target:\s*(\d+)/.exec(brief.slice(at));
  if (!m) throw new Error(`${taskId} has no step_target in ${screen}/brief.md`);
  return Number(m[1]);
}

export function walk(screen: string, taskId: string) {
  const target = stepTarget(screen, taskId);
  let steps = 0;
  test.info().annotations.push({ type: "task", description: `${taskId}: at most ${target} steps` });
  return {
    async click(target: Locator) {
      steps += 1;
      await target.click();
    },
    /**
     * The last step hands off to another app through a link (Synapse's `sy-app://`): one step. A browser
     * test can't follow a link into an app, so this checks the link is there to press, and doesn't press it.
     */
    async handOff(link: Locator) {
      await expect(link).toBeVisible();
      await expect(link).toBeEnabled();
      steps += 1;
    },
    /** Type what the person means (not a step), then send it with one press of `send` (one step). */
    async submit(field: Locator, text: string, send: Locator) {
      await field.fill(text);
      steps += 1;
      await send.click();
    },
    /** Call once the task's outcome is checked: the steps it took stay within the brief's target. */
    done() {
      test.info().annotations.push({ type: "steps", description: `${steps} of ${target}` });
      expect(steps, `${taskId} took ${steps} steps; its brief allows ${target}`).toBeLessThanOrEqual(target);
    },
  };
}
