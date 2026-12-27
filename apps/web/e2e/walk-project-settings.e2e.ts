import { expect, test, type Page } from "@playwright/test";
import { calls, HARBOUR, serve } from "./support/home-api";
import { walk } from "./support/walk";
import { pickRepo } from "./support/pick-repo";

/**
 * The top tasks of a project's settings (design/screens/SCR-project-settings), each done from a
 * fresh screen on realistic data and counted against its brief's step target. From General, where
 * the settings open. On a laptop. Runs in CI, never on Windows.
 */
test.use({ viewport: { width: 1440, height: 900 } });

async function open(page: Page) {
  await serve(page);
  await page.goto(`/projects/${HARBOUR}/settings/general`);
  await expect(page.getByRole("heading", { name: "Name and look" })).toBeVisible();
}
/** A section of the settings: a button or a link in its list. */
const section = (page: Page, name: RegExp) => page.getByRole("button", { name }).or(page.getByRole("link", { name })).first();

test("TASK-SCR-project-settings.1: change the project's name or look", async ({ page }) => {
  await open(page);
  const w = walk("SCR-project-settings", "TASK-SCR-project-settings.1");
  await w.click(page.getByRole("button", { name: "Rename" }));
  const layer = page.getByRole("dialog", { name: "Rename project" });
  await w.submit(layer.getByRole("textbox", { name: "Name" }), "Harbour works", layer.getByRole("button", { name: "Save" }));
  await expect.poll(() => calls.patched).toEqual([{ name: "Harbour works" }]);
  w.done();
});

test("TASK-SCR-project-settings.2: add a repo or folder", async ({ page }) => {
  await open(page);
  const w = walk("SCR-project-settings", "TASK-SCR-project-settings.2");
  await w.click(section(page, /^Repos/));
  const add = page.getByRole("form", { name: "Add a repo" });
  await pickRepo(add, "https://github.com/snds/harbour.git", w.click);
    await w.click(add.getByRole("button", { name: "Add" }));
  await expect.poll(() => calls.patched).toEqual([{ repos: [{ remote: "https://github.com/snds/harbour.git", baseRef: "main" }], defaultRepo: "https://github.com/snds/harbour.git" }]);
  w.done();
});

test("TASK-SCR-project-settings.3: make the project inactive", async ({ page }) => {
  await open(page);
  const w = walk("SCR-project-settings", "TASK-SCR-project-settings.3");
  await w.click(section(page, /^Danger/));
  await w.click(page.getByRole("button", { name: "Make inactive" }));
  await expect.poll(() => calls.patched).toEqual([{ archived: true }]);
  // Made inactive at once, with Undo, and the page goes Home.
  await expect(page).toHaveURL("/");
  w.done();
});
