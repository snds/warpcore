import { expect, test, type Page } from "@playwright/test";

/** The desktop app's window, whose title bar the page draws: the window's buttons get room of their own at every size. */
type Os = "mac" | "windows";
/** What the shell sets before the page runs (apps/desktop/src-tauri/src/window.rs), and a list of what it was asked. */
async function open(page: Page, os: Os, path = "/new") {
  await page.addInitScript((name) => {
    const asked: string[] = [];
    Object.assign(window, {
      asked,
      __WARPCORE_WINDOW__: name,
      __TAURI_INTERNALS__: { invoke: (_: string, { what }: { what: string }) => (asked.push(what), Promise.resolve(false)) },
    });
  }, os);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: string[] }).asked);
const titleRow = (page: Page) => page.locator('[data-slot="title-row"]');

/** Where the Mac draws its three buttons: 14 in, 60 wide, centred in the 48 row. */
const LIGHTS = { x: 14, y: 17, width: 60, height: 14 };
/** Every word and control the page draws under a box. */
const under = (page: Page, box: typeof LIGHTS) =>
  page.evaluate((b) => {
    const hit: string[] = [];
    for (const el of document.querySelectorAll("a, button, h1, h2, svg, img, [data-slot='title-row-current'], [data-slot='app-lockup']")) {
      if (el.closest('[data-slot="window-controls"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width && r.left < b.x + b.width && r.right > b.x && r.top < b.y + b.height && r.bottom > b.y) hit.push(el.outerHTML.slice(0, 80));
    }
    return hit;
  }, box);

for (const [name, width] of [["laptop", 1440], ["medium", 900], ["phone-width", 420]] as const) {
  test(`Mac, ${name}: nothing sits under the window's buttons`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "mac");
    expect(await under(page, LIGHTS)).toEqual([]);
    if (name === "laptop") {
      await page.getByRole("button", { name: "Hide sidebar" }).click();
      await expect(page.getByRole("button", { name: "Show sidebar" })).toBeVisible();
      expect(await under(page, LIGHTS)).toEqual([]);
    }
  });

  test(`Windows, ${name}: the three buttons stand clear at the top right`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "windows");
    const controls = (await page.getByRole("group", { name: "Window" }).boundingBox())!;
    expect(controls.x + controls.width).toBe(width);
    expect(controls.height).toBe(name === "phone-width" ? 32 : 48);
    expect(await under(page, controls)).toEqual([]);
  });
}

test("the top row moves the window and its buttons still work", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "mac");
  expect(await asked(page)).toEqual(["claim", "system"]);
  const row = (await titleRow(page).boundingBox())!;
  await page.mouse.click(row.x + row.width / 2, 24);
  await page.mouse.click(120, 24);
  expect(await asked(page)).toEqual(["claim", "system", "drag", "drag"]);
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  expect(await asked(page)).toHaveLength(4);
});

test("a chip's icon and words are centred in it", async ({ page }) => {
  await open(page, "mac");
  const off = await page.locator('[data-slot="filter-chip"]').evaluateAll((chips) =>
    chips.flatMap((chip) => {
      const middle = (el: Element) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
      return [...chip.querySelectorAll('svg, [data-slot="filter-chip-label"]')].map((part) => Math.abs(middle(part) - middle(chip)));
    }),
  );
  expect(off.length).toBeGreaterThanOrEqual(6);
  expect(Math.max(...off)).toBeLessThanOrEqual(0.5);
});
