import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * The one axe check for browser tests: every new test uses this, not an AxeBuilder of its own. WCAG 2.0, 2.1 and
 * 2.2 at A and AA; only what's serious or critical fails, the same bar every existing test in e2e/ holds.
 */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * Waits for running animations to end. A sheet or layer fades in; measured mid-fade its text reads fainter than it
 * is, and on a slow CI runner axe got there first (warpcore#4: muted text in phone sheets). An animation that
 * repeats forever (the needs-you mark's ping) never ends, so it isn't waited on; nor does one driven by scrolling
 * (Unicron's fade-y and fade-truncate edges), which runs on a scroll timeline, not on time.
 * A layer that has only just appeared starts its fade a frame later, so two frames pass first.
 */
export async function settled(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
}

export type Blocking = { rule: string; impact: string; nodes: string[] };

/** What axe finds that blocks someone, by rule, with where. `within` narrows it to part of the page, such as "[role='dialog']". */
export async function blockingViolations(page: Page, within?: string): Promise<Blocking[]> {
  await settled(page);
  let axe = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (within) axe = axe.include(within);
  const { violations } = await axe.analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact ?? "", nodes: v.nodes.map((n) => n.target.join(" ")) }));
}

/** Fails the test on anything serious or critical, and says what and where. */
export async function expectNoBlockingViolations(page: Page, within?: string) {
  expect(await blockingViolations(page, within)).toEqual([]);
}
