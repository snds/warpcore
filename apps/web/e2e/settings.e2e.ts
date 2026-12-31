import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";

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
  await openSection(page, "About");
  await page.getByRole("button", { name: "Reload app" }).click();
};
const openSettings = async (page: Page) => {
  // A phone's new chat is a pushed screen with no Settings button: Settings opens from Home there.
  if ((await page.getByRole("button", { name: /^Settings/ }).count()) === 0) await page.goto("/");
  await page.getByRole("button", { name: /^Settings/ }).first().click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeAttached();
};
/** The section list is a nav named "Settings sections" (Warpcore U-21); a section's head is its heading. */
const sections = (page: Page) => page.getByRole("navigation", { name: "Settings sections" });
const sectionHeading = (page: Page, name: string) => page.locator('[data-slot="settings-frame-head"]').getByRole("heading", { name, exact: true });
const openSection = async (page: Page, name: string) => {
  await sections(page).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(sectionHeading(page, name)).toBeVisible();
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
    await page.getByRole("link", { name: /^Library/ }).first().click();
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
    // Settings, then its About section: two steps back to the chat.
    await page.goBack();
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
    await openSection(page, "General");
    const toggle = page.getByRole("switch", { name: "Update automatically" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();

    // Settings is a page with its own address, so a reload comes back to it.
    await page.reload();
    await expect(page).toHaveURL("/settings/general");
    await expect(page.getByRole("switch", { name: "Update automatically" })).not.toBeChecked();
    await page.goBack();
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
    await openSection(page, "About");
    await page.getByRole("button", { name: "Reload app" }).click();
    await expect.poll(() => stillHere(page)).toBe(false);
    // It comes back where it was: About.
    await expect(page).toHaveURL("/settings/about");
    await expect(page.getByRole("button", { name: "Reload app" })).toBeVisible();
  });

  test("names this build", async ({ page }) => {
    await open(page);
    await page.goto("/settings/about");
    await expect(page.getByRole("group", { name: "Version" })).toContainText(/Version\s*\S{6,}/);
  });

  test("/settings opens Models; each section has an address, and opening one puts focus on its heading", async ({ page }) => {
    await open(page);
    await openSettings(page);
    await expect(page).toHaveURL("/settings");
    await expect(sectionHeading(page, "General")).toBeVisible();
    // No page title: the title row names Settings, and the list starts with who is signed in, a link to Profile.
    const account = page.getByRole("link", { name: /viewer@example\.com/ });
    await expect(account).toBeVisible();
    await expect(page.locator('[data-slot="app-frame-page-head"] h1')).toHaveClass(/sr-only/);
    await account.click();
    await expect(page).toHaveURL("/settings/profile");
    await expect(account).toHaveAttribute("aria-current", "page");
    await expect(sections(page).getByRole("button", { name: "Profile" })).toHaveCount(0);
    for (const [name, address] of [
      ["Connectors", "/settings/connectors"],
      ["General", "/settings/general"],
      ["About", "/settings/about"],
    ] as const) {
      await sections(page).getByRole("button", { name }).click();
      await expect(page).toHaveURL(address);
      await expect(sectionHeading(page, name)).toBeFocused();
      await expect(sections(page).getByRole("button", { name })).toHaveAttribute("aria-current", /.+/);
    }
    // A deep link lands there too, focus and all.
    await page.goto("/settings/connectors");
    await expect(sectionHeading(page, "Connectors")).toBeFocused();
  });

  test("the theme pictures store light, dark and system, and the choice sticks", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await open(page);
    await expect(page.locator("header").getByRole("button", { name: /Theme/ })).toHaveCount(0);
    await page.goto("/settings/general");
    const theme = page.getByRole("radiogroup", { name: "Theme" });
    const stored = () => page.evaluate(() => localStorage.getItem("warpcore.theme"));
    await expect(theme.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");

    await theme.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(theme.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
    expect(await stored()).toBe("dark");

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await theme.getByRole("radio", { name: "Light" }).click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    expect(await stored()).toBe("light");
    // A radio group: the arrows move the choice.
    await page.keyboard.press("ArrowLeft");
    await expect(theme.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");
    expect(await stored()).toBe("system");
  });

  test("in the desktop app, opening at login says how the system has it", async ({ page }) => {
    await open(page);
    await page.goto("/settings/general");
    await expect(page.getByRole("switch", { name: "Update automatically" })).toBeVisible();
    // Not for a server's page, which can't reach the computer.
    await expect(page.getByRole("switch", { name: "Open at login" })).toHaveCount(0);

    let on = false;
    let refuses = false;
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "you@this-computer.local", sub: "local" } } }));
    await page.route("**/api/this-computer/open-at-login", (r) => {
      if (r.request().method() === "PUT" && !refuses) on = (r.request().postDataJSON() as { on: boolean }).on;
      return r.fulfill({ json: { on } });
    });
    await page.reload();
    const login = page.getByRole("switch", { name: "Open at login" });
    await expect(login).toHaveAttribute("aria-checked", "false");
    await login.click();
    await expect(login).toHaveAttribute("aria-checked", "true");
    expect(on).toBe(true);
    refuses = true;
    await login.click();
    await expect(page.getByText("Your computer didn't let Warpcore turn that off.")).toBeVisible();
    await expect(login).toHaveAttribute("aria-checked", "true");
    await page.screenshot({ path: "/tmp/login.png" });
  });

  test("in the desktop app, nightly upkeep's network switches save one at a time", async ({ page }) => {
    await open(page);
    let uses = { github: true, trackers: true };
    const sent: unknown[] = [];
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "you@this-computer.local", sub: "local" } } }));
    await page.route("**/api/this-computer/upkeep", (r) => {
      if (r.request().method() === "PUT") {
        sent.push(r.request().postDataJSON());
        uses = { ...uses, ...(r.request().postDataJSON() as object) };
      }
      return r.fulfill({ json: uses });
    });
    await page.goto("/settings/general");
    await expect(page.getByRole("heading", { name: "Nightly upkeep may use" })).toBeVisible();
    const trackers = page.getByRole("switch", { name: "Issue trackers" });
    await trackers.click();
    await expect(trackers).toHaveAttribute("aria-checked", "false");
    await expect(page.getByRole("switch", { name: "GitHub" })).toHaveAttribute("aria-checked", "true");
    expect(sent).toEqual([{ trackers: false }]);
  });

  test("the text size is kept, and is there before the app is", async ({ page }) => {
    await open(page);
    await page.goto("/settings/general");
    const size = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
    expect(await size()).toBe("16px");
    await page.getByRole("radiogroup", { name: "Text size" }).getByRole("radio", { name: "Large" }).click();
    expect(await size()).toBe("18px");
    // Without the app's own script, so it's the page's inline one that sets it.
    await page.route("**/assets/*.js", (r) => r.abort());
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await size()).toBe("18px");
  });

  test("Send with moves sending to Cmd or Ctrl + Return, and Return makes a line", async ({ page }) => {
    await open(page);
    await page.goto("/settings/general");
    await page.getByRole("radiogroup", { name: "Send with" }).getByRole("radio", { name: /^(Command|Control)/ }).click();
    await page.goto("/new");
    const box = page.getByRole("textbox", { name: "Message" });
    await box.fill("One");
    await box.press("Enter");
    await box.pressSequentially("Two");
    await expect(box).toHaveValue("One\nTwo");
  });

  test("the old Appearance address opens General", async ({ page }) => {
    await open(page);
    await page.goto("/settings/appearance");
    await expect(page).toHaveURL("/settings/general");
  });

  test("a saved setting says nothing: no toast, no banner", async ({ page }) => {
    await open(page);
    await page.goto("/settings/general");
    await page.getByRole("radio", { name: "Dark" }).click();
    await page.getByRole("switch", { name: "Update automatically" }).click();
    await expect(page.getByRole("switch", { name: "Update automatically" })).not.toBeChecked();
    await page.waitForTimeout(300);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await expect(anyBanner(page)).toHaveCount(0);
  });

  test("a server update on offer marks About, and About says what's ready", async ({ page }) => {
    await page.route("**/api/updates", (r) =>
      r.fulfill({
        json: {
          status: { version: "1.6.2-main.1", enabled: true, off: null, autoCheck: true, state: "available", step: null, offered: "1.6.3", byHand: false, error: null, checkedAt: null, link: null, install: { kind: "helper" }, canReload: true, blockers: [{ id: "t1", title: "Migrate vault login" }], history: [] },
        },
      }),
    );
    await open(page);
    // The tray says it, so the way into Settings needs no mark of its own.
    await expect(mark(page)).toHaveCount(0);
    await openSettings(page);
    await expect(sections(page).getByRole("button", { name: "About, update ready" })).toBeVisible();
    await openSection(page, "About");
    await expect(page.getByRole("status").filter({ hasText: "1.6.3 available" })).toBeVisible();
    // Blocked: both are off, stay in the tab order, and say what they wait for.
    for (const name of ["Update to 1.6.3", "Reload server"]) {
      const button = page.getByRole("button", { name });
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toHaveAccessibleDescription("Waits for Migrate vault login");
    }
    await expect(anyBanner(page)).toHaveCount(0);
  });

  test("on a phone, Settings is group cards: who is signed in, then every section with its state, each pushed; Spending opens Spend", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/api/spend/caps", (r) => r.fulfill({ json: { caps: { dailyUsd: 10, taskUsd: 2 } } }));
    await open(page);
    await openSettings(page);
    await expect(page.getByRole("list", { name: "Account" })).toContainText("viewer@example.com");
    // One kind of row: no drawn Budget rows, and no provider rows ahead of Providers.
    await expect(page.getByRole("group", { name: "Daily cap" })).toHaveCount(0);
    await expect(sections(page).getByRole("button")).toHaveText([/^General/, /^Sync/, /^Past work/, /^About/, /^Providers/, /^Experts/, /^Integrations/, /^Connectors/, /^Spending/]);
    await expect(sections(page).getByRole("heading")).toHaveText(["App", "Agents"]);
    await sections(page).getByRole("button", { name: /^General/ }).click();
    await expect(page).toHaveURL("/settings/general");
    await expect(sectionHeading(page, "General")).toBeFocused();
    await page.getByRole("button", { name: "Back to Settings" }).click();
    await expect(page).toHaveURL("/settings");
    await sections(page).getByRole("button", { name: /^Spending/ }).click();
    await expect(page).toHaveURL("/spend");
  });

  test("on a phone, the account card opens Profile, where a name is kept and shown on the card", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let saved: unknown = null;
    await page.route("**/api/me/profile", async (r) => {
      saved = r.request().postDataJSON();
      await r.fulfill({ json: { profile: { name: "Dana Lee" } } });
    });
    await open(page);
    await openSettings(page);
    const card = page.getByRole("list", { name: "Account" }).getByRole("link");
    await expect(card).toContainText("Add your name and photo");
    // The avatar sits in the middle of the card, not on the text's first line.
    const [cardBox, avatarBox] = await Promise.all([card.boundingBox(), card.locator('[data-slot="avatar"]').boundingBox()]);
    expect(Math.abs(avatarBox!.y + avatarBox!.height / 2 - (cardBox!.y + cardBox!.height / 2))).toBeLessThan(2);
    await card.click();
    await expect(page).toHaveURL("/settings/profile");
    await page.getByRole("textbox", { name: "Name" }).fill("Dana Lee");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    expect(saved).toEqual({ name: "Dana Lee" });
    await page.getByRole("button", { name: "Back to Settings" }).click();
    await expect(page.getByRole("list", { name: "Account" })).toContainText("Dana Lee");
  });

  for (const [name, width, height] of [
    ["iPhone", 390, 844],
    ["iPhone sideways", 844, 390],
    ["folded Duo sideways", 594, 368],
    ["iPad", 820, 1180],
    ["laptop", 1440, 900],
  ] as const) {
    test(`fits and passes axe: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await openSettings(page);
      await expectNoBlockingViolations(page);
      for (const [address, control] of [
        ["/settings/general", page.getByRole("radio", { name: "System" })],
        ["/settings/about", page.getByRole("button", { name: "Reload app" })],
        ["/settings/connectors", page.getByRole("button", { name: "Add source" })],
      ] as const) {
        await page.goto(address);
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await expectNoBlockingViolations(page);
      }
    });
  }
});
