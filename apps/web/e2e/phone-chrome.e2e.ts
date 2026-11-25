import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Task } from "./support/found";

/**
 * The phone's floating chrome (Mobile 06, States 02, States 03; Warpcore U-02): the two rows, the
 * running task's strip, quick create and its three ways in, a second press on the active tab, the
 * scrolled form, and the pushed screens. The sizes and the keyboard are in form-factors.e2e.ts.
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
const create = (page: Page, name: string) => bottomRow(page).getByRole("button", { name, exact: true });
const quickCreate = (page: Page) => page.getByRole("menu", { name: "Create" });
const box = async (l: Locator) => (await l.boundingBox())!;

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

  test("the rows as drawn: 48 high, 16 from the edges, and one primary at the bottom", async ({ page }) => {
    await open(page, "/tasks");
    const settings = topRow(page).getByRole("button", { name: "Settings" });
    await expect(topRow(page).locator('[data-slot="app-lockup"]')).toContainText("Warpcore");
    const s = await box(settings);
    expect([s.width, s.height]).toEqual([48, 48]);
    expect(s.x + s.width).toBe(390 - 16);

    const search = bottomRow(page).getByRole("button", { name: "Search" });
    const make = create(page, "New task");
    const [a, b, bar] = [await box(search), await box(make), await box(sections(page))];
    expect([a.x, a.height, b.height, bar.height]).toEqual([16, 48, 48, 48]);
    expect(b.x + b.width).toBe(390 - 16);
    expect(b.y + b.height).toBe(844 - 16);
    expect(bar.x).toBe(a.x + a.width + 8);
    // The sections are links, one current. Create is the row's one primary; Search is neutral.
    await expect(sections(page).getByRole("link")).toHaveText(["", "", "", ""]);
    await expect(sections(page).getByRole("link", { name: /^Board/ })).toHaveAttribute("aria-current", "page");
    await expect(bottomRow(page).locator('[data-kind="primary"]')).toHaveCount(1);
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
    await expect(bottomRow(page).locator('[data-kind="primary"]')).toHaveCount(1);
  });

  test("a running task shows in the strip, and the strip and its Open both open it", async ({ page }) => {
    // Nothing waits on the person here: a waiting task would take the strip first (Warpcore U-04, notices.e2e.ts).
    await open(page, "/tasks", { tasks: [RUNNING] });
    await expect(strip(page)).toContainText("Running · 04:12");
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

  test("a tap on create makes the section's thing", async ({ page }) => {
    await open(page, "/tasks");
    await create(page, "New task").click();
    await expect(page.getByRole("form", { name: "New task" })).toBeVisible();
    await expect(quickCreate(page)).toHaveCount(0);
  });

  test("quick create, held: a menu over the scrim, and create turns into Close", async ({ page }) => {
    await open(page, "/tasks");
    const make = create(page, "New task");
    await expect(make).toHaveAttribute("aria-haspopup", "menu");
    const b = await box(make);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    await expect(quickCreate(page)).toBeVisible();
    await expect(quickCreate(page)).toContainText("Create · long press");
    await expect(quickCreate(page).getByRole("menuitem")).toHaveText(["New task", "New chat", "New doc"]);
    await expect(create(page, "Close quick create")).toBeVisible();
    // The hold didn't also tap.
    await expect(page.getByRole("dialog", { name: "New task" })).toHaveCount(0);
    // Above the button, its right edge on the button's.
    const menu = await box(quickCreate(page));
    expect(menu.y + menu.height).toBeLessThanOrEqual(b.y);
    expect(Math.abs(menu.x + menu.width - (b.x + b.width))).toBeLessThanOrEqual(1);
    await quickCreate(page).getByRole("menuitem", { name: "New chat" }).click();
    await expect(page).toHaveURL("/new");
  });

  test("quick create, swiped up", async ({ page }) => {
    await open(page, "/docs");
    // Found by what it is, not its name: its name turns to Close once the menu opens.
    const make = bottomRow(page).locator('[aria-haspopup="menu"]');
    await expect(make).toHaveAccessibleName("New doc");
    const b = await box(make);
    const at = (y: number) => ({ bubbles: true, isPrimary: true, pointerId: 7, pointerType: "touch", clientX: b.x + b.width / 2, clientY: y, button: 0 });
    await make.dispatchEvent("pointerdown", at(b.y + 30));
    await make.dispatchEvent("pointermove", at(b.y + 20));
    await make.dispatchEvent("pointermove", at(b.y - 10));
    await make.dispatchEvent("pointerup", at(b.y - 10));
    await expect(quickCreate(page)).toBeVisible();
    await quickCreate(page).getByRole("menuitem", { name: "New doc" }).click();
    await expect(page.getByRole("dialog", { name: "New doc" })).toBeVisible();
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

  test("quick create, from the keyboard: Arrow Up opens it, Escape closes it and gives focus back", async ({ page }) => {
    await open(page, "/tasks");
    const make = create(page, "New task");
    await make.focus();
    await page.keyboard.press("ArrowUp");
    await expect(quickCreate(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(quickCreate(page)).toHaveCount(0);
    await expect(make).toBeFocused();
    // Shift+F10, the float button's long-press keys since Unicron 1.1 (Shift+Enter makes a new line in a field), opens it too; then the arrows pick a row.
    await page.keyboard.press("Shift+F10");
    await expect(quickCreate(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(quickCreate(page).getByRole("menuitem", { name: "New task" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/new");
  });

  // From a pushed screen the press goes to the section's root: refresh.test.tsx covers that. On a phone a
  // task's own page holds both rows (DetailChrome), so it has no tab bar to press once the task loads;
  // this starts where the tab bar is, the Tasks list (approved by Sean, 2026-11-17).
  test("a second press on the active tab goes to its top, and fetches again", async ({ page }) => {
    const asked = await open(page, "/tasks", { tasks: [RUNNING, WAITING, ...many(30)] });
    await expect(sections(page).getByRole("link", { name: /^Board/ })).toHaveAttribute("aria-current", "page");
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
    await sections(page).getByRole("link", { name: /^Board/ }).click();
    await expect.poll(scrolled).toBe(0);
    await expect.poll(() => asked.needsYou).toBeGreaterThan(before);
    // It adds no step to go back through.
    await expect(page).toHaveURL("/tasks");
  });

  test("scrolled: the tab bar shrinks to the active tab, the strip joins the row, a hairline shows", async ({ page }) => {
    await open(page, "/search?q=audit", { tasks: [RUNNING, ...many(30)] });
    await expect(page.getByText("Nightly audit number 12")).toBeVisible();
    const frame = page.locator('[data-slot="app-frame"]');
    await expect(frame).not.toHaveAttribute("data-minimized", "");
    expect(await barsAtTheBottom(page)).toBe(2);
    await page.getByRole("region", { name: "Search" }).evaluate((el) => {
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
    await open(page, "/tasks");
    await topRow(page).getByRole("button", { name: "Settings" }).click();
    await expect(page).toHaveURL("/settings");
    await expect(topRow(page).getByRole("button", { name: "Back" })).toBeVisible();
    await expect(topRow(page)).toContainText("Settings");
    await expect(page.locator('[data-slot="app-frame-bottom-row"]')).toHaveCount(0);
    await topRow(page).getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL("/tasks");
    await page.goto("/spend");
    await expect(topRow(page).getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.locator('[data-slot="app-frame-bottom-row"]')).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`axe finds nothing serious with quick create open, ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await open(page, "/tasks");
      await create(page, "New task").focus();
      await page.keyboard.press("ArrowUp");
      await expect(quickCreate(page)).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
      await expectNoBlockingViolations(page);
    });
  }
});

test.describe("on a narrow phone", () => {
  test.use({ viewport: { width: 344, height: 882 } });

  test("the lockup keeps its mark and drops its wordmark", async ({ page }) => {
    await open(page, "/tasks");
    await expect(topRow(page).locator('[data-slot="app-lockup"]')).toBeVisible();
    // Still its name for a screen reader.
    await expect(topRow(page).locator('[data-slot="app-lockup-name"]')).toHaveClass(/\bsr-only\b/);
    await expect(topRow(page).locator('[data-slot="app-lockup-mark"]')).toBeVisible();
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
