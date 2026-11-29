import { expect, type Page } from "@playwright/test";
import type { At, Scene } from "../support/scene";
import { SPEND_PAUSED, SPEND_WARNING } from "../world/spend";
import { TASKS_NOT_WAITING } from "../world/tasks";

/**
 * Spend (Warpcore U-20; Mobile 14, Desktop 11): a page of its own at `/spend`, with the blocks the server has numbers
 * for, and the Caps layer. No task waits on the person in these worlds, so the page shows as drawn, without the
 * shell's needs-you block over it.
 */

const SIZES: Scene["sizes"] = ["phone", "desktop", "medium"];
const page$ = (page: Page) => page.getByRole("region", { name: "Spend", exact: true }).first();
/** The daily cap: a field group on wider screens, an "Each day" row in the Caps card on a phone. */
const dailyCap = (page: Page) => page$(page).getByRole("group", { name: "Daily cap" }).or(page$(page).locator('[data-cap="daily"]'));

async function spendPage(page: Page) {
  await page.goto("/spend");
  await expect(page$(page).getByRole("progressbar", { name: "Today" })).toBeVisible();
  await expect(dailyCap(page)).toContainText("$10.00");
}

/** The Caps layer, from the Daily cap row's Change. */
async function capsLayer(page: Page) {
  await spendPage(page);
  await dailyCap(page).getByRole("button", { name: /^Change( the daily cap)?$/ }).click();
  const layer = page.getByRole("dialog", { name: "Caps" });
  await expect(layer.getByRole("textbox", { name: "Daily cap" })).toBeFocused();
  return layer;
}

const undrawn = (name: string, draw: (page: Page, at: At) => Promise<void>, world?: Scene["world"]): Scene => ({
  name: `spend--${name}`,
  area: "spend",
  screen: name,
  kind: "undrawn",
  brief: "U-20",
  frames: ["37:1970", "38:3768"],
  sizes: SIZES,
  world: { tasks: TASKS_NOT_WAITING, ...world },
  draw,
});

export const scenes: Scene[] = [
  {
    // The old name, so before and after pair up.
    name: "settings-spend",
    area: "spend",
    screen: "page",
    kind: "drawn",
    frames: ["37:1970", "38:3768"],
    sizes: SIZES,
    world: { tasks: TASKS_NOT_WAITING },
    draw: spendPage,
  },
  undrawn(
    "warning",
    async (page) => {
      await spendPage(page);
      await expect(page$(page).getByText("Near cap", { exact: true })).toBeVisible();
    },
    { spend: SPEND_WARNING },
  ),
  undrawn(
    "paused",
    async (page) => {
      await spendPage(page);
      await expect(page$(page).getByText(/^Paid models wait until \d{1,2}(:\d\d)? [AP]M\. Free local models still answer\.$/)).toBeVisible();
    },
    { spend: SPEND_PAUSED },
  ),
  undrawn("caps", async (page) => {
    await capsLayer(page);
  }),
  undrawn("caps-out-of-range", async (page) => {
    const layer = await capsLayer(page);
    await layer.getByRole("textbox", { name: "Daily cap" }).fill("60");
    await expect(layer.getByRole("alert")).toHaveText("Daily $0–50, per task $0–10.");
  }),
  undrawn("loading", async (page) => {
    // The spend read never answers, so the page stays on its skeleton.
    await page.route("**/api/spend", () => undefined);
    await page.goto("/spend");
    await expect(page.getByLabel("Loading spend")).toBeVisible();
    await expect(page$(page).getByRole("group", { name: "Daily cap" })).toContainText("$10.00");
  }),
  undrawn(
    "failed",
    async (page) => {
      await page.goto("/spend");
      await expect(page$(page).getByText("Spend couldn't be loaded.")).toBeVisible();
      await expect(page$(page).getByRole("group", { name: "Daily cap" })).toContainText("$10.00");
    },
    { spendFails: true },
  ),
  undrawn(
    "caps-failed",
    async (page) => {
      await page.goto("/spend");
      await expect(page$(page).getByRole("progressbar", { name: "Today" })).toBeVisible();
      await expect(page$(page).getByText("Caps can't be changed right now.")).toBeVisible();
    },
    { capsFail: true },
  ),
];
