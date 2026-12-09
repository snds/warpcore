import { expect, test } from "@playwright/test";
import { KEY, open as openProviders, row } from "./support/providers-api";
import { open as openSpend } from "./support/spend-api";
import { walk } from "./support/walk";

/**
 * The top tasks of Settings and Spend (design/screens/SCR-settings and SCR-spend), each done from
 * a fresh screen on realistic data and counted against its brief's step target. On a laptop.
 * Runs in CI, never on Windows.
 */
test.use({ viewport: { width: 1440, height: 900 } });

/* ── Settings, /settings/<section> ── */

test("TASK-SCR-settings.1: connect a model provider", async ({ page }) => {
  const providers = await openProviders(page, undefined, { path: "/settings/about" });
  const w = walk("SCR-settings", "TASK-SCR-settings.1");
  await w.click(page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: /^Providers/ }));
  await w.click(page.getByRole("button", { name: "Connect OpenRouter" }));
  const layer = page.getByRole("dialog", { name: "OpenRouter" });
  await w.submit(layer.getByLabel("OpenRouter API key", { exact: true }), KEY, layer.getByRole("button", { name: "Connect", exact: true }));
  await expect(row(page, "openrouter").getByText("Connected", { exact: true })).toBeVisible();
  expect(providers[0]!.connected).toBe(true);
  w.done();
});

test("TASK-SCR-settings.2: change appearance", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openProviders(page, undefined, { path: "/settings/appearance" });
  const w = walk("SCR-settings", "TASK-SCR-settings.2");
  const theme = page.getByRole("radiogroup", { name: "Theme" });
  await w.click(theme.getByRole("radio", { name: "Graphite" }));
  await expect(theme.getByRole("radio", { name: "Graphite" })).toHaveAttribute("aria-checked", "true");
  w.done();
});

test("TASK-SCR-settings.3: check the version and update", async ({ page }) => {
  const asked: string[] = [];
  const status = (state: string) => ({
    status: { version: "1.6.2-main.1", enabled: true, off: null, autoCheck: true, state, step: null, offered: "1.6.3", byHand: false, error: null, checkedAt: null, link: null, install: { kind: "helper" }, canReload: true, blockers: [], history: [] },
  });
  await page.route("**/api/updates", (r) => r.fulfill({ json: status("available") }));
  await page.route("**/api/updates/update", (r) => {
    asked.push("update");
    return r.fulfill({ json: status("updating") });
  });
  await openProviders(page, undefined, { path: "/settings/about" });
  const w = walk("SCR-settings", "TASK-SCR-settings.3");
  await expect(page.getByRole("group", { name: "Version" }).first()).toContainText("1.6.2-main.1");
  await expect(page.getByRole("status").filter({ hasText: "1.6.3 available" })).toBeVisible();
  await w.click(page.getByRole("button", { name: "Update to 1.6.3" }));
  await expect.poll(() => asked).toEqual(["update"]);
  w.done();
});

/* ── Spend, /spend ── */

test("TASK-SCR-spend.1: see today's spend against the cap", async ({ page }) => {
  await openSpend(page, 3.4);
  await page.goto("/spend");
  const w = walk("SCR-spend", "TASK-SCR-spend.1");
  await expect(page.locator("#settings-spend").getByRole("progressbar", { name: "Today" })).toHaveAttribute("aria-valuetext", "$3.40 of $10.00");
  w.done();
});

test("TASK-SCR-spend.2: see which job or alias cost most", async ({ page }) => {
  await openSpend(page, 3.4);
  await page.goto("/spend");
  const w = walk("SCR-spend", "TASK-SCR-spend.2");
  // Each alias against its own cap, on arrival: Strongest spent $3.40, General $0.50.
  const aliases = page.locator("#settings-spend").getByRole("list", { name: "By alias" });
  await expect(aliases.locator('[data-alias="strongest"]')).toContainText("$3.40");
  await expect(aliases.locator('[data-alias="general"]')).toContainText("$0.50");
  w.done();
});

test("TASK-SCR-spend.3: change a cap", async ({ page }) => {
  const opened = await openSpend(page, 1);
  await page.goto("/spend");
  const w = walk("SCR-spend", "TASK-SCR-spend.3");
  await w.click(page.locator("#settings-spend").getByRole("group", { name: "Daily cap" }).getByRole("button", { name: /^Change/ }));
  const layer = page.getByRole("dialog", { name: "Caps" });
  await w.submit(layer.getByRole("textbox", { name: "Daily cap" }), "25", layer.getByRole("button", { name: "Save" }));
  await expect(layer).toHaveCount(0);
  expect(opened.puts).toEqual([{ dailyUsd: 25, taskUsd: 2 }]);
  w.done();
});
