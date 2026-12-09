import { expect, test } from "@playwright/test";
import { calls, NEW_CHAT, RUNNING, serve } from "./support/home-api";
import { walk } from "./support/walk";

/**
 * Home's three top tasks (design/screens/SCR-home/brief.md), each done from a fresh Home on
 * realistic data and counted against the brief's step target. Runs in CI, never on Windows.
 */

test("TASK-SCR-home.1: see what needs me and answer the first one", async ({ page }) => {
  await page.clock.install();
  await serve(page);
  await page.goto("/");
  const w = walk("SCR-home", "TASK-SCR-home.1");
  // What needs the person is the first group, and its first row is the question.
  const first = page.getByRole("list", { name: "Needs you" }).getByRole("group").first();
  await expect(first).toHaveAccessibleName("Can I add @axe-core/playwright?");
  await w.click(first.getByRole("button", { name: "Allow once" }));
  await page.clock.runFor(6_000);
  await expect.poll(() => calls.answers.length).toBe(1);
  w.done();
});

test("TASK-SCR-home.2: see what is working and open one to check on it", async ({ page }) => {
  await serve(page);
  await page.goto("/");
  const w = walk("SCR-home", "TASK-SCR-home.2");
  const working = page.getByRole("region", { name: "All tasks" }).getByRole("list", { name: "Working" });
  await expect(working).toContainText("Chart the harbour");
  await w.click(working.getByRole("link", { name: "Open" }));
  await expect(page).toHaveURL(`/tasks/${RUNNING.id}`);
  w.done();
});

test("TASK-SCR-home.3: start something new from the box at the foot", async ({ page }) => {
  await serve(page);
  await page.goto("/");
  const w = walk("SCR-home", "TASK-SCR-home.3");
  const box = page.locator('[data-slot="home-composer"]');
  await w.submit(box.getByRole("textbox", { name: "Message" }), "What's left on the harbour chart?", box.getByRole("button", { name: "Send" }));
  await expect.poll(() => calls.started.length).toBe(1);
  await expect(page).toHaveURL(`/c/${NEW_CHAT}`);
  w.done();
});
