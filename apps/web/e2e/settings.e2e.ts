import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

/** Settings, and how the app updates itself. A deploy is the server naming another build. */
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

/** The server names another build in build.json, which is how an open page learns of one (src/shell/build-watch.ts). */
async function deploy(page: Page) {
  await page.route("**/build.json", (r) => r.fulfill({ json: { build: "newbuild" }, headers: { "cache-control": "no-cache" } }));
}

/**
 * Out of view and back. A minute away is the quiet moment the app reloads in, so by default the page's
 * clock moves on by a little more than that while it's hidden. `awayMs: 0` is a glance elsewhere.
 */
async function leaveAndReturn(page: Page, awayMs = 61_000) {
  await page.evaluate((away) => {
    const set = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    set("hidden");
    const now = Date.now.bind(Date);
    Date.now = () => now() + away;
    set("visible");
  }, awayMs);
}

/** The connection coming back, which is one of the times the app looks for a new build. */
const lookAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("online")));

/**
 * A new version is a mark on the way into Settings, never a banner, a toast or a strip (cross-app
 * decisions §3; Warpcore U-04, U-25). Reload app is in Settings.
 */
const mark = (page: Page) => page.getByRole("button", { name: "Settings, update ready" });
const anyBanner = (page: Page) => page.locator('[data-slot="banner"]');
const reloadFromSettings = async (page: Page) => {
  await openSettings(page);
  await page.getByRole("button", { name: "Reload app" }).click();
};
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
    await expect(mark(page)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    expect(await stillHere(page)).toBe(true);
  });

  test("it doesn't reload with Settings open, where a key could be half typed", async ({ page }) => {
    await open(page);
    await openSettings(page);
    await deploy(page);
    await leaveAndReturn(page);
    await expect(mark(page)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    expect(await stillHere(page)).toBe(true);
  });

  test("in view, it only says so", async ({ page }) => {
    await open(page);
    await deploy(page);
    await lookAgain(page);
    await expect(mark(page)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    expect(await stillHere(page)).toBe(true);
  });

  test("a glance away isn't long enough: it only says so", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).blur();
    await deploy(page);
    await leaveAndReturn(page, 0);
    await expect(mark(page)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    expect(await stillHere(page)).toBe(true);
  });

  test("a lazy file gone with the old build reloads onto the new one", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).blur();
    await deploy(page);
    // The old build's files are gone from the server, until the page reloads onto the new build's.
    let gone = true;
    page.on("request", (request) => {
      if (request.isNavigationRequest()) gone = false;
    });
    await page.route("**/assets/*.js", (r) => (gone ? r.fulfill({ status: 404, body: "" }) : r.fallback()));
    // Docs is a lazy file. Asking for it now finds nothing, and the page reloads there by itself.
    await page.getByRole("link", { name: /^Docs/ }).first().click();
    await expect.poll(() => stillHere(page)).toBe(false);
    await expect(page).toHaveURL(/\/docs/);
  });

  test("a reload that doesn't land on the new version falls back to asking, rather than looping", async ({ page }) => {
    await open(page);
    await deploy(page);
    await leaveAndReturn(page);
    await expect.poll(() => stillHere(page)).toBe(false);
    // The server still offers a build this page isn't, as a cache could leave it.
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(mark(page)).toBeVisible();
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
    await expect(mark(page)).toHaveCount(0);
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

  /** The server names another build, as it does after a deploy. `end()` stops it, so a reload lands on a current build. */
  async function offerNewBuild(page: Page) {
    const offer = (r: Route) => r.fulfill({ json: { build: "newbuild" } });
    await page.route("**/build.json", offer);
    return { end: () => page.unroute("**/build.json", offer) };
  }

  test("shows nothing while the build is current", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await lookAgain(page);
    await page.waitForTimeout(300);
    await expect(mark(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  });

  test("offers a reload, and never reloads by itself", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await box(page).fill("Mid-task");
    await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));

    const newBuild = await offerNewBuild(page);
    await lookAgain(page);
    await expect(mark(page)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as never as { stillHere?: boolean }).stillHere)).toBe(true);
    await expect(box(page)).toHaveValue("Mid-task");

    // The reload lands on the build the server offers by then, so its own look at the page has nothing to wait for.
    await newBuild.end();
    await reloadFromSettings(page);
    await expect.poll(() => page.evaluate(() => (window as never as { stillHere?: boolean }).stillHere ?? false)).toBe(false);
    // The draft was kept through the reload: back in the chat, it's there.
    await page.goBack();
    await expect(page).toHaveURL(`/c/${FIRST}`);
    await expect(box(page)).toHaveValue("Mid-task");
  });

  test("can wait: the mark is quiet, and nothing asks or interrupts", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));
    const newBuild = await offerNewBuild(page);
    await lookAgain(page);
    await expect(mark(page)).toBeVisible();
    await lookAgain(page);
    await page.waitForTimeout(300);
    await expect(anyBanner(page)).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast], [data-slot='accessory']")).toHaveCount(0);
    expect(await page.evaluate(() => (window as never as { stillHere?: boolean }).stillHere)).toBe(true);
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
    await expect(mark(page)).toBeVisible();
    await expect(anyBanner(page)).toHaveCount(0);
    expect(await stillHere(page)).toBe(true);

    await reloadFromSettings(page);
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
