import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Settings, and how the app updates itself. A deploy is the server starting to offer other files. */
async function open(page: Page) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/providers", (r) => r.fulfill({ json: { providers: [] } }));
  await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: [], keysAllowed: true } }));
  await page.goto("/new");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Lets a test tell a reload from nothing happening.
  await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));
}

// Asking during the reload itself gets an error, and the answer is the same: this page is on its way out.
const stillHere = (page: Page) => page.evaluate(() => Boolean((window as never as { stillHere?: boolean }).stillHere)).catch(() => false);

async function deploy(page: Page) {
  await page.route("**/", async (r) => {
    if (r.request().resourceType() !== "fetch") return r.fallback();
    // A reload can overtake this look at the page, which then has nowhere to go.
    await r
      .fetch()
      .then(async (response) => r.fulfill({ response, body: (await response.text()).replace(/\/assets\/index-[^"]+\.js/, "/assets/index-newbuild.js") }))
      .catch(() => {});
  });
}

async function leaveAndReturn(page: Page) {
  await page.evaluate(() => {
    const set = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    set("hidden");
    set("visible");
  });
}

const banner = (page: Page) => page.getByRole("status").filter({ hasText: "A new version of Warpcore is ready." });
const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
};

test.describe("updating by itself", () => {
  test("coming back to a new version reloads, and a draft survives", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("Half a thought");
    await page.getByRole("textbox", { name: "Message" }).blur();
    await deploy(page);
    await leaveAndReturn(page);
    await expect.poll(() => stillHere(page)).toBe(false);
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
  });

  test("it doesn't reload out from under someone typing: it says so instead", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).focus();
    await deploy(page);
    await leaveAndReturn(page);
    await expect(banner(page)).toBeVisible();
    expect(await stillHere(page)).toBe(true);
  });

  test("it doesn't reload with Settings open, where a key could be half typed", async ({ page }) => {
    await open(page);
    await openSettings(page);
    await deploy(page);
    await leaveAndReturn(page);
    await expect(banner(page)).toBeAttached();
    expect(await stillHere(page)).toBe(true);
  });

  test("in view, it only says so", async ({ page }) => {
    await open(page);
    await deploy(page);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(banner(page)).toBeVisible();
    expect(await stillHere(page)).toBe(true);
  });

  test("a reload that doesn't land on the new version falls back to asking, rather than looping", async ({ page }) => {
    await open(page);
    await deploy(page);
    await leaveAndReturn(page);
    await expect.poll(() => stillHere(page)).toBe(false);
    // The server still offers a build this page isn't, as a cache could leave it.
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));
    await leaveAndReturn(page);
    await page.waitForTimeout(500);
    expect(await stillHere(page)).toBe(true);
  });

  test("nothing happens when there's nothing new", async ({ page }) => {
    await open(page);
    await leaveAndReturn(page);
    await page.waitForTimeout(500);
    expect(await stillHere(page)).toBe(true);
    await expect(banner(page)).toHaveCount(0);
  });
});

test.describe("turning it off", () => {
  test("it stays off through a reload, and then it only asks", async ({ page }) => {
    await open(page);
    await openSettings(page);
    const toggle = page.getByRole("switch", { name: "Update automatically" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();

    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await openSettings(page);
    await expect(page.getByRole("switch", { name: "Update automatically" })).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Settings" })).toHaveCount(0);

    await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));
    await deploy(page);
    await leaveAndReturn(page);
    await expect(banner(page)).toBeVisible();
    expect(await stillHere(page)).toBe(true);

    await banner(page).getByRole("button", { name: "Reload" }).click();
    await expect.poll(() => stillHere(page)).toBe(false);
  });
});

test.describe("Settings", () => {
  test("Reload app reloads, whenever it's wanted", async ({ page }) => {
    await open(page);
    await openSettings(page);
    await page.getByRole("button", { name: "Reload app" }).click();
    await expect.poll(() => stillHere(page)).toBe(false);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });

  test("names this build", async ({ page }) => {
    await open(page);
    await openSettings(page);
    await expect(page.getByText(/^Version \S+$/)).toBeVisible();
  });

  test("the theme is here, and sticks", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await open(page);
    await expect(page.locator("header").getByRole("button", { name: /Theme/ })).toHaveCount(0);
    await openSettings(page);
    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await openSettings(page);
    await page.getByRole("button", { name: "System" }).click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await page.getByRole("button", { name: "Light" }).click();
    await expect(page.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true");
  });

  for (const [name, width, height] of [
    ["iPhone", 390, 844],
    ["iPhone sideways", 844, 390],
    ["folded Duo sideways", 594, 368],
    ["laptop", 1440, 900],
  ] as const) {
    test(`fits and passes axe: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await openSettings(page);
      for (const control of [page.getByRole("button", { name: "System" }), page.getByRole("button", { name: "Reload app" })]) {
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport();
      }
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
      expect(blocking).toEqual([]);
    });
  }
});
