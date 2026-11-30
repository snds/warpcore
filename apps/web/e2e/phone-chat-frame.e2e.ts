import { devices, expect, test, type Page } from "@playwright/test";
import { EMPTY, SESSION, standIn } from "./shots/world";

/**
 * The chat on a phone is a fixed screen: the message list is its one scroller, and the composer stands on the
 * bottom row. Reported from an iPhone: dragging on the composer scrolled the whole conversation up, leaving the
 * composer mid-screen over an empty band. Screen-reader-only labels in the messages hung below the list, outside its
 * clip, so the frame's column had something to scroll. A desktop browser stands in for the phone here; what iOS
 * Safari itself does with its bounce and its keyboard still needs a real device.
 */
const { defaultBrowserType: _browser, ...iPhone } = devices["iPhone 15"];
test.use({ ...iPhone });

const THREADS = [
  { name: "a new chat", path: "/new", world: EMPTY },
  { name: "a short thread", path: `/c/${SESSION.drift}`, world: {} },
  { name: "a long thread", path: `/c/${SESSION.opaque}`, world: {} },
];

const composer = (page: Page) => page.locator("form").filter({ has: page.getByRole("textbox", { name: "Message" }) });
const messages = (page: Page) => page.getByRole("group", { name: "Messages" });

async function open(page: Page, path: string, world: object) {
  await standIn(page, world);
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Where the composer's foot is against where the bottom row starts: the top of the row's own solid edge, the
 * ground it draws above its buttons (--c-app-frame-scroll-edge-solid), which is where the frame ends content.
 * Without a row (an open thread), the screen's foot.
 */
async function footings(page: Page) {
  return page.evaluate(() => {
    const form = document.querySelector('[data-chat-composer]')!.getBoundingClientRect();
    // In a thread the tab bar stays under the composer; with the keyboard up it steps aside and the composer stands on the screen's foot.
    const edge = document.querySelector('[data-slot="app-frame-bottom-row"] [data-slot="app-frame-scroll-edge"]');
    return { composer: form.bottom, row: edge ? edge.getBoundingClientRect().top : window.innerHeight };
  });
}

/** Where every scroller in the chat stands: the page, the frame's column, and the message list. */
async function scrolls(page: Page) {
  return page.evaluate(() => ({
    page: document.scrollingElement!.scrollTop,
    window: window.scrollY,
    column: document.querySelector('[data-slot="app-frame-column"]')!.scrollTop,
    list: document.querySelector<HTMLElement>('[role="group"][aria-label="Messages"]')?.scrollTop ?? null,
  }));
}

/** A finger on the screen at `from`, moved by `dy` in small steps and lifted: a real touch scroll in Chromium. */
async function drag(page: Page, from: { x: number; y: number }, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const at = (y: number) => [{ x: from.x, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from.y) });
  const steps = 12;
  for (let i = 1; i <= steps; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from.y + (dy * i) / steps) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  // Let any fling settle before reading where things stand.
  await page.waitForTimeout(600);
}

for (const thread of THREADS) {
  test(`the composer stands on the bottom row in ${thread.name}`, async ({ page }) => {
    await open(page, thread.path, thread.world);
    await expect(async () => {
      const { composer: foot, row } = await footings(page);
      expect(Math.abs(foot - row)).toBeLessThanOrEqual(1);
    }).toPass();
    expect(await scrolls(page)).toMatchObject({ page: 0, window: 0, column: 0 });
  });
}

test("dragging on the composer scrolls nothing", async ({ page }) => {
  await open(page, `/c/${SESSION.opaque}`, {});
  const list = messages(page);
  await expect(list.getByText("They keep the old record")).toBeVisible();
  // The thread is long enough to scroll, or this proves nothing.
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const before = await scrolls(page);

  // On the composer around the box: the spot from the report (its model select has gone to the head).
  const frame = (await composer(page).locator('[data-slot="composer-box"]').boundingBox())!;
  const gap = { x: frame.x + 6, y: frame.y + frame.height / 2 };
  await drag(page, gap, -300);
  await drag(page, gap, 300);
  // And on the box itself.
  const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
  await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, -300);

  expect(await scrolls(page)).toEqual({ ...before, page: 0, window: 0, column: 0 });
  const { composer: foot, row } = await footings(page);
  expect(Math.abs(foot - row)).toBeLessThanOrEqual(1);
});

test("dragging on the messages scrolls the messages", async ({ page }) => {
  await open(page, `/c/${SESSION.opaque}`, {});
  const list = messages(page);
  await expect(list.getByText("They keep the old record")).toBeVisible();
  const before = await scrolls(page);
  const area = (await list.boundingBox())!;
  // A finger moving down reads back up the thread.
  await drag(page, { x: area.x + area.width / 2, y: area.y + 40 }, 220);
  const after = await scrolls(page);
  expect(after.list).toBeLessThan(before.list! - 50);
  expect(after).toMatchObject({ page: 0, window: 0, column: 0 });
});

test("the composer rides up with the on-screen keyboard", async ({ page }) => {
  await open(page, `/c/${SESSION.opaque}`, {});
  const keyboard = 300;
  await page.getByRole("textbox", { name: "Message" }).focus();
  // A keyboard, as iOS reports one: the visual viewport shrinks and the layout viewport stays.
  await page.evaluate((covered) => {
    const visual = window.visualViewport!;
    Object.defineProperty(visual, "height", { configurable: true, get: () => window.innerHeight - covered });
    visual.dispatchEvent(new Event("resize"));
  }, keyboard);
  await expect(page.locator('[data-slot="app-frame"]')).toHaveAttribute("data-keyboard", "open");
  await expect(async () => {
    const foot = await page.evaluate(() => document.querySelector('[data-chat-composer]')!.getBoundingClientRect().bottom);
    const top = await page.evaluate((covered) => window.innerHeight - covered, keyboard);
    expect(Math.abs(foot - top)).toBeLessThanOrEqual(1);
  }).toPass();
  expect(await scrolls(page)).toMatchObject({ page: 0, window: 0, column: 0 });
});

test("a phone's chat has one top row: Back, its title as the Chat menu, Chat details; no large head under it", async ({ page }) => {
  await open(page, `/c/${SESSION.opaque}`, {});
  const row = page.locator('[data-slot="top-bar"]');
  const title = row.locator('[data-slot="top-bar-title"]');
  // The title at the start, with its project's tag after it (page review, a chat on a phone).
  await expect(title.getByRole("button", { name: "OPAQUE login, Chat menu" })).toHaveText("OPAQUE login");
  await expect(title).toContainText("lockdown");
  // 17px, as the canvases draw a pushed screen's title (Sean, 2026-11-28: Unicron's nav-title).
  expect(await title.evaluate((el) => getComputedStyle(el).fontSize)).toBe("17px");
  await expect(page.getByRole("heading", { level: 1, name: /^OPAQUE login/ })).toBeVisible();
  // The row's 48 px is the whole head: nothing large stands between it and the first message.
  await expect(page.locator('[data-slot="page-head"]')).toHaveCount(0);
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(48);
  await expect(row.getByRole("button", { name: "Chat details" })).toBeVisible();
  await row.getByRole("button", { name: /Chat menu$/ }).click();
  await expect(page.locator("[data-chat-sheet]")).toBeVisible();
});

/** A finger that rests on `locator` past the long-press time, then lifts (decision 3). */
async function longPress(page: Page, target: ReturnType<Page["locator"]>) {
  const box = (await target.boundingBox())!;
  const at = [{ x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 20), id: 1 }];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
  await page.waitForTimeout(700);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("a long press on a message opens its menu as a sheet: Reply, Copy (decision 3)", async ({ page }) => {
  await open(page, `/c/${SESSION.drift}`, {});
  // The tab bar under the composer leaves less room, so the first message may sit above the fold.
  const first = messages(page).locator('[data-slot="chat-message"]').first();
  await first.scrollIntoViewIfNeeded();
  await longPress(page, first);
  // A phone's menu is a sheet: a dialog of buttons, titled by who wrote it.
  const menu = page.getByRole("dialog", { name: "You" });
  await expect(menu.getByRole("button", { name: "Copy" })).toBeVisible();
  await menu.getByRole("button", { name: "Reply" }).tap();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-slot="composer-field"]')).toBeFocused();
});

test("a long press on a chat row opens its whole menu; the tap that ends it opens nothing (decision 3)", async ({ page }) => {
  await standIn(page, {});
  await page.goto("/chats");
  const row = page.getByRole("navigation", { name: "Chats" }).getByRole("listitem").first();
  await expect(row).toBeVisible();
  await longPress(page, row);
  const menu = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Rename" }) });
  await expect(menu.getByRole("button", { name: "Delete" })).toBeVisible();
  await expect(page).toHaveURL(/\/chats$/);
});

// Reported from an iPhone (2026-11-27): the chat could be dragged left and right while scrolling. Nothing in a
// thread scrolls sideways but a code block or a table, inside its own box.
for (const thread of THREADS) {
  test(`${thread.name} doesn't scroll sideways`, async ({ page }) => {
    await open(page, thread.path, thread.world);
    const wide = await page.evaluate(() =>
      [document.scrollingElement!, ...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-column"], [role="group"][aria-label="Messages"], [data-chat-composer]')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "hidden" && getComputedStyle(el).overflowX !== "clip")
        .map((el) => `${el.getAttribute("data-slot") ?? el.getAttribute("aria-label") ?? el.tagName} ${el.scrollWidth}/${el.clientWidth}`),
    );
    expect(wide).toEqual([]);
  });
}
