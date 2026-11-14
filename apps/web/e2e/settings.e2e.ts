import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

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

/** A deploy while a conversation is open. From e2e/reload-safe.e2e.ts, with the conversation it ran in. */
test.describe("a new deploy", () => {
  const FIRST = "11111111-1111-4111-8111-111111111111";
  const SECOND = "22222222-2222-4222-8222-222222222222";
  const NOW = new Date(0).toISOString();
  const session = (id: string, title: string) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW });
  const SESSIONS = [session(FIRST, "The newest one"), session(SECOND, "An older one")];

  const message = (sessionId: string, content: string) => ({
    id: "33333333-3333-4333-8333-000000000001",
    sessionId,
    seq: 1,
    role: "assistant",
    content,
    status: "complete",
    toolCalls: null,
    toolCallId: null,
    alias: "draft",
    model: null,
    routing: null,
    inputTokens: null,
    outputTokens: null,
    costUsd: null,
    createdAt: NOW,
  });

  async function fakeApi(page: Page, { sessions = SESSIONS }: { sessions?: object[] } = {}) {
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
    await page.route("**/api/aliases", (r) =>
      r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/a", fallback: "anthropic/b" }] } }),
    );
    await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
    await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions } }));
    for (const s of SESSIONS) {
      await page.route(`**/api/sessions/${s.id}`, (r) => r.fulfill({ json: { session: s } }));
      await page.route(`**/api/sessions/${s.id}/messages*`, (r) => r.fulfill({ json: { messages: [message(s.id, `Inside ${s.title}`)] } }));
      await page.route(`**/api/sessions/${s.id}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
    }
  }

  const box = (page: Page) => page.getByRole("textbox", { name: "Message" });

  /**
   * The server starts offering other files, as it does after a deploy. Only the check sees it. Unlike deploy()
   * above, it can be ended: `end()` stops the offer, once every look already under way has been read and answered.
   * Playwright drops what a route fetched when the test ends ("Response has been disposed"), so a test ends the
   * offer before the page moves on, rather than leave a look half read. (It flaked that way when this test was
   * at reload-safe.e2e.ts:205.)
   */
  async function offerNewBuild(page: Page) {
    const reading = new Set<Promise<void>>();
    const offer = async (r: Route) => {
      if (r.request().resourceType() !== "fetch") return r.fallback();
      const read = (async () => {
        const response = await r.fetch();
        await r.fulfill({ response, body: (await response.text()).replace(/\/assets\/index-[^"]+\.js/, "/assets/index-newbuild.js") });
      })();
      reading.add(read);
      await read.finally(() => reading.delete(read));
    };
    await page.route("**/", offer);
    return {
      end: async () => {
        await page.unroute("**/", offer);
        await Promise.all(reading);
      },
    };
  }

  test("shows nothing while the build is current", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(300);
    await expect(banner(page)).toHaveCount(0);
  });

  test("offers a reload, and never reloads by itself", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await box(page).fill("Mid-task");
    await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));

    const newBuild = await offerNewBuild(page);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(banner(page)).toBeVisible();
    expect(await page.evaluate(() => (window as never as { stillHere?: boolean }).stillHere)).toBe(true);
    await expect(box(page)).toHaveValue("Mid-task");

    // The reload lands on the build the server offers by then, so its own look at the page has nothing to wait for.
    await newBuild.end();
    await banner(page).getByRole("button", { name: "Reload" }).click();
    await expect(box(page)).toHaveValue("Mid-task");
    await expect(page).toHaveURL(`/c/${FIRST}`);
  });

  test("can wait", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    const newBuild = await offerNewBuild(page);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await banner(page).getByRole("button", { name: "Not now" }).click();
    await expect(banner(page)).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(300);
    await expect(banner(page)).toHaveCount(0);
    // Nothing left half read when the test ends.
    await newBuild.end();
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

    // Settings is a page with its own address, so a reload comes back to it.
    await page.reload();
    await expect(page).toHaveURL("/settings");
    await expect(page.getByRole("switch", { name: "Update automatically" })).not.toBeChecked();
    await page.goBack();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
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
    // It comes back where it was: Settings.
    await expect(page).toHaveURL("/settings");
    await expect(page.getByRole("button", { name: "Reload app" })).toBeVisible();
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
