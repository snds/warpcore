import { expect, test } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { calls, GARDEN, HARBOUR, project, serve } from "./support/home-api";

/** Home and Projects as the workspace's overview: what changed lately, and where each project stands. */
const LIGHTHOUSE = "33333333-3333-4333-8333-333333333337";
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const RECENT = [
  { title: "Tide notes", projectId: HARBOUR, itemId: "n-abcdefgh", docId: null, changedAt: ago(1) },
  { title: "Planting plan", projectId: GARDEN, itemId: null, docId: "44444444-4444-4444-8444-444444444444", changedAt: ago(30) },
  { title: "memory", projectId: null, itemId: "n-abcdefgj", docId: null, changedAt: ago(90) },
];
const PROJECTS = [project(GARDEN, "Garden"), project(HARBOUR, "Harbour", false, "planning"), project(LIGHTHOUSE, "Lighthouse", false, "paused")];

for (const [size, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test.describe(size, () => {
    test.use({ viewport });

    test("Home lists what changed lately, and each row opens it", async ({ page }) => {
      await serve(page, { recent: RECENT });
      await page.goto("/");
      const list = page.getByRole("list", { name: "Recently changed" });
      await expect(list.getByRole("listitem")).toHaveCount(3);
      await expect(list.getByRole("link", { name: /Tide notes/ })).toHaveAttribute("href", `/notes?project=${HARBOUR}&item=n-abcdefgh`);
      await expect(list.getByRole("link", { name: /Planting plan/ })).toHaveAttribute("href", "/docs/44444444-4444-4444-8444-444444444444");
      await list.scrollIntoViewIfNeeded();
      await expectNoBlockingViolations(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home-${size}.png` });
    });

    test("Projects sit under where they stand", async ({ page }) => {
      await serve(page, { projects: PROJECTS });
      await page.goto("/projects");
      const main = page.locator('[data-slot="projects"]');
      await expect(main.getByRole("list", { name: "Active projects" })).toContainText("Garden");
      await expect(main.getByRole("list", { name: "Planning projects" })).toContainText("Harbour");
      await expect(main.getByRole("list", { name: "Paused projects" })).toContainText("Lighthouse");
      await expectNoBlockingViolations(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/projects-${size}.png` });
    });
  });
}

test("Home shows no empty group when nothing changed", async ({ page }) => {
  await serve(page);
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Needs you" })).toBeVisible();
  await expect(page.getByText("Recently changed")).toHaveCount(0);
});

test("a project's menu changes where it stands", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto("/");
  const row = page.getByRole("link", { name: /^Harbour/ }).first();
  await row.hover();
  await page.getByRole("button", { name: /Harbour.*(actions|menu|options)|(Actions|Menu|More).*Harbour/i }).first().click();
  await expect(page.getByRole("menuitemradio", { name: "Planning" })).toHaveAttribute("aria-checked", "true");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu.png` });
  await page.getByRole("menuitemradio", { name: "Active" }).click();
  await expect.poll(() => calls.patched).toEqual([{ status: "active" }]);
});
