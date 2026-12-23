import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Task } from "./support/found";

/**
 * The phone's floating chrome (Mobile 06, States 02, States 03; Warpcore U-02): the two rows, the
 * running task's strip, New task and New doc in their page heads, a second press on the active tab,
 * the scrolled form, and the pushed screens. The sizes and the keyboard are in form-factors.e2e.ts.
 */

const HERE = chat(1, "Harbour plans");
/** Four minutes and twelve seconds in, as Mobile 06 draws it. */
const RUNNING = task(1, HERE, "Add baseline drift check", "Add baseline drift check", { state: "working", elapsedMs: 252_000, progress: { step: 2, of: 4 }, stepsDone: 1 });
const WAITING = task(2, HERE, "Migrate vault login to OPAQUE", "Migrate vault login to OPAQUE", { state: "needs_you" });
const many = (n: number): Task[] => Array.from({ length: n }, (_, i) => task(10 + i, HERE, `Nightly audit number ${i + 1}`));

type World = { tasks: Task[] };

/** Answers the app from `world`. `asked` counts what the shell asked for: which tasks wait on the person. */
async function open(page: Page, path: string, world: World = { tasks: [RUNNING, WAITING] }) {
  const asked = { needsYou: 0 };
  const { said: _said, ...session } = HERE;
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 1, capUsd: 10, warning: false } } }));
  await page.route("**/api/updates", (r) => r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } }));
  await page.route("**/api/monitor/attention", (r) => r.fulfill({ json: { paused: [], flagged: [] } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route("**/api/sessions/search*", (r) => r.fulfill({ json: { results: [] } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: [] } }));
  await page.route(/\/api\/docs(\?.*)?$/, (r) => r.fulfill({ json: { items: [] } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const state = new URL(r.request().url()).searchParams.get("state");
    if (state === "needs_you") asked.needsYou += 1;
    return r.fulfill({ json: { tasks: world.tasks.filter((t) => !state || t.state === state), available: true } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => {
    const found = world.tasks.find((t) => r.request().url().endsWith(t.id));
    return found ? r.fulfill({ json: { task: found, trace: [] } }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such task." } } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => r.fulfill({ json: { diff: "" } }));
  await page.goto(path);
  await expect(page.locator('[data-slot="app-frame"]')).toBeVisible();
  return asked;
}

const topRow = (page: Page) => page.locator('[data-slot="app-frame-top-row"]');
const bottomRow = (page: Page) => page.locator('[data-slot="app-frame-bottom-row"]');
const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const strip = (page: Page) => page.locator('[data-slot="accessory"]');
/** A button in the page's own head, such as New task on Board. */
const headButton = (page: Page, name: string) => page.locator('[data-slot="app-frame-page-head"]').getByRole("button", { name, exact: true });
/** boundingBox doesn't wait, so wait for the thing to be drawn first: on a slow runner the top row's buttons land after the lockup. */
const box = async (l: Locator) => {
  await expect(l).toBeVisible();
  return (await l.boundingBox())!;
};

/**
 * The bars stacked at the foot of the screen: the bottom row, a strip above it, and a composer
 * standing on them. Rules.md 5.4: two at most.
 */
async function barsAtTheBottom(page: Page) {
  return page.evaluate(() => {
    const bars = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-bottom-row-bar"], [data-slot="accessory"], form'),
    ].filter((el) => el.checkVisibility() && el.getBoundingClientRect().bottom > innerHeight - 200);
    // A strip inside the row is part of the row, not a bar of its own.
    return bars.filter((el) => !el.parentElement?.closest('[data-slot="app-frame-bottom-row-bar"]')).length;
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a tab screen with a page head has no lockup row: its title is large-title (28), with Settings on Home's row only (Sean, 2026-11-27; page review)", async ({ page }) => {
    await open(page, "/chats");
    await expect(page.locator('[data-slot="page-head"]').getByRole("heading", { level: 1, name: "Chats" })).toBeVisible();
    // The other tabs' heads hold their own actions alone: at most two (page review, shared fix 11).
    await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
    await page.goto("/");
    const greeting = page.getByRole("heading", { level: 1, name: /^(Morning|Afternoon|Evening)$/ });
    await expect(greeting).toBeVisible();
    // Whole, beside the bell, New chat and the photo.
    expect(await greeting.evaluate((it) => it.scrollWidth <= it.clientWidth)).toBe(true);
    const head = page.locator('[data-slot="page-head"]');
    await expect(head).toHaveAttribute("data-size", "phone");
    await expect(page.locator('[data-slot="app-lockup"]')).toHaveCount(0);
    const settings = head.getByRole("button", { name: "Settings" });
    const [s, title] = [await box(settings), await box(head.getByRole("heading", { level: 1 }))];
    expect(s.x + s.width).toBe(390 - 16);
    // On the title's row, not under it.
    expect(s.y).toBeLessThan(title.y + title.height);
    await settings.tap();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test("the rows as drawn: 48 high, 16 from the edges, Search on the right, and nothing primary at the bottom", async ({ page }) => {
    await open(page, "/");
    // Home has a page head, so Settings stands on the head's row and there's no lockup (Sean, 2026-11-27; page review).
    // Wait for the head to take it: until it mounts, the row draws the lockup for a moment.
    const settings = page.locator('[data-slot="app-frame-page-head-top-actions"]').getByRole("button", { name: "Settings" });
    await expect(settings).toBeVisible();
    await expect(page.locator('[data-slot="app-lockup"]')).toHaveCount(0);
    const s = await box(settings);
    expect([s.width, s.height]).toEqual([48, 48]);
    expect(s.x + s.width).toBe(390 - 16);

    const search = bottomRow(page).getByRole("button", { name: "Search" });
    const [a, bar] = [await box(search), await box(sections(page))];
    expect([a.width, a.height, bar.height]).toEqual([48, 48, 48]);
    expect(bar.x).toBe(16);
    expect(a.x + a.width).toBe(390 - 16);
    expect(a.y + a.height).toBe(844 - 16);
    expect(a.x).toBeGreaterThanOrEqual(bar.x + bar.width + 8);
    // The sections are links, one current: a task's list sits under Home, which holds the board (TH.4).
    // No create button: the board's own head makes a task (Warpcore canvas, Phone).
    await expect(sections(page).getByRole("link")).toHaveText(["", "", "", ""]);
    await expect(sections(page).getByRole("link", { name: /^Home/ })).toHaveAttribute("aria-current", "page");
    await expect(bottomRow(page).locator('[data-kind="primary"]')).toHaveCount(0);
    await expect(search).toHaveAttribute("data-kind", "neutral");
    await expectNoBlockingViolations(page);
  });

  test("Search is current on Search, not primary, and no tab is active", async ({ page }) => {
    await open(page, "/search");
    const search = bottomRow(page).getByRole("button", { name: "Search" });
    await expect(search).toHaveAttribute("aria-current", "page");
    await expect(search).toHaveAttribute("data-kind", "neutral");
    await expect(sections(page).locator("[aria-current]")).toHaveCount(0);
    // As Mobile 13 draws it, the top row is the way back.
    await expect(topRow(page).getByRole("button", { name: "Back" })).toBeVisible();
    await expect(bottomRow(page).locator('[data-kind="primary"]')).toHaveCount(0);
  });

  test("a running task shows in the strip, and the strip and its Open both open it", async ({ page }) => {
    // Nothing waits on the person here: a waiting task would take the strip first (Warpcore U-04, notices.e2e.ts).
    await open(page, "/tasks", { tasks: [RUNNING] });
    await expect(strip(page)).toContainText("Running · 4 min");
    await expect(strip(page)).toContainText("Add baseline drift check");
    await expect(strip(page)).toHaveAttribute("data-tone", "live");
    await strip(page).getByRole("button", { name: "Open", exact: true }).click();
    await expect(page).toHaveURL(`/tasks/${RUNNING.id}`);
    // On the task's own screen the strip would only repeat it.
    await expect(strip(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL("/tasks");
    await strip(page).getByText("Add baseline drift check").click();
    await expect(page).toHaveURL(`/tasks/${RUNNING.id}`);
    // A chat ends in its composer: with the strip it would be three bars, so a chat doesn't show it.
    await page.goto(`/c/${HERE.id}`);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(strip(page).and(page.locator(":not([data-context-strip])"))).toHaveCount(0);
    expect(await barsAtTheBottom(page)).toBeLessThanOrEqual(2);
  });

  // Docs' head makes a doc once there are some (docs.e2e.ts); empty, the empty state's New doc is the one way.
  test("Board's head makes a task", async ({ page }) => {
    await open(page, "/tasks");
    await headButton(page, "New task").click();
    await expect(page.getByRole("form", { name: "New task" })).toBeVisible();
  });

  test("a swipe up on Search opens Search, as a tap does", async ({ page }) => {
    await open(page, "/docs");
    const search = bottomRow(page).getByRole("button", { name: "Search" });
    const b = await box(search);
    const at = (y: number) => ({ bubbles: true, isPrimary: true, pointerId: 9, pointerType: "touch", clientX: b.x + b.width / 2, clientY: y, button: 0 });
    await search.dispatchEvent("pointerdown", at(b.y + 30));
    await search.dispatchEvent("pointermove", at(b.y - 10));
    await search.dispatchEvent("pointerup", at(b.y - 10));
    await expect(page).toHaveURL("/search");
    await expect(page.getByRole("searchbox")).toBeFocused();
  });

  // From a pushed screen the press goes to the section's root: refresh.test.tsx covers that. On a phone a
  // task's own page holds both rows (DetailChrome), so it has no tab bar to press once the task loads;
  // this starts where the tab bar is, Home and its board (approved by Sean, 2026-11-17; TH.4).
  test("a second press on the active tab goes to its top, and fetches again", async ({ page }) => {
    const running = many(30).map((t) => ({ ...t, state: "working" as const }));
    const asked = await open(page, "/", { tasks: [RUNNING, WAITING, ...running] });
    await expect(sections(page).getByRole("link", { name: /^Home/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Nightly audit number 30")).toBeAttached();

    // Scrolled down the list, the same press goes back to its top.
    const scrolled = () =>
      page.evaluate(() => Math.max(0, ...[...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-main"] *')].map((el) => el.scrollTop)));
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-main"] *')].find((el) => el.scrollHeight > el.clientHeight + 400 && getComputedStyle(el).overflowY !== "visible");
      scroller!.scrollTop = 400;
    });
    await expect.poll(scrolled).toBeGreaterThan(0);
    const before = asked.needsYou;
    await sections(page).getByRole("link", { name: /^Home/ }).click();
    await expect.poll(scrolled).toBe(0);
    await expect.poll(() => asked.needsYou).toBeGreaterThan(before);
    // It adds no step to go back through.
    await expect(page).toHaveURL("/");
  });

  test("scrolled: the tab bar shrinks to the active tab, the strip joins the row, a hairline shows", async ({ page }) => {
    // Search keeps no strip (its field sits on the tab bar): the Board scrolls under one.
    await open(page, "/tasks", { tasks: [RUNNING, ...many(30)] });
    await expect(page.getByText("Nightly audit number 12")).toBeVisible();
    const frame = page.locator('[data-slot="app-frame"]');
    await expect(frame).not.toHaveAttribute("data-minimized", "");
    expect(await barsAtTheBottom(page)).toBe(2);
    await page.evaluate(() => {
      const el = [...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-main"] *')].find((e) => e.scrollHeight > e.clientHeight + 600 && getComputedStyle(e).overflowY !== "visible")!;
      el.scrollTop = 600;
      el.dispatchEvent(new Event("scroll"));
    });
    await expect(frame).toHaveAttribute("data-minimized", "");
    await expect(page.locator('[data-slot="tab-bar"]')).toHaveAttribute("data-minimized", "");
    await expect(page.locator('[data-slot="app-frame-bottom-row-strip"] [data-slot="accessory"]')).toHaveAttribute("data-compact", "");
    await expect(strip(page)).toContainText("Tasks · 1 running");
    await expect(topRow(page)).toHaveAttribute("data-minimized", "");
    expect(await barsAtTheBottom(page)).toBe(1);
  });

  test("Settings and Spend are pushed screens: a way back, and nothing at the foot", async ({ page }) => {
    await open(page, "/");
    await page.locator('[data-slot="app-frame-page-head-top-actions"]').getByRole("button", { name: "Settings" }).click();
    await expect(page).toHaveURL("/settings");
    await expect(topRow(page).getByRole("button", { name: "Back" })).toBeVisible();
    await expect(topRow(page)).toContainText("Settings");
    await expect(page.locator('[data-slot="app-frame-bottom-row"]')).toHaveCount(0);
    await topRow(page).getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL("/");
    await page.goto("/spend");
    await expect(topRow(page).getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.locator('[data-slot="app-frame-bottom-row"]')).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`axe finds nothing serious on Board's head, ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await open(page, "/tasks");
      await expect(headButton(page, "New task")).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline).map((a) => a.finished.catch(() => {}))));
      await expectNoBlockingViolations(page);
    });
  }
});

test.describe("on a narrow phone", () => {
  test.use({ viewport: { width: 344, height: 882 } });

  test("Home has no lockup row either: its greeting heads it, Settings on its row (page review, Home)", async ({ page }) => {
    await open(page, "/");
    await expect(page.locator('[data-slot="page-head"]').getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('[data-slot="app-lockup"]')).toHaveCount(0);
    await expect(page.locator('[data-slot="app-frame-page-head-top-actions"]').getByRole("button", { name: "Settings" })).toBeVisible();
  });
});

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("there's no phone chrome: the sidebar holds create, Search and Settings", async ({ page }) => {
    await open(page, "/tasks");
    const places = page.getByRole("navigation", { name: "Places", exact: true });
    for (const name of ["New task", /^Settings/]) await expect(places.getByRole("button", { name })).toBeVisible();
    await expect(places.getByRole("link", { name: "Search" })).toBeVisible();
    await expect(bottomRow(page)).toHaveCount(0);
    await expect(topRow(page)).toHaveCount(0);
    await expect(strip(page)).toHaveCount(0);
  });
});
