import { expect, test, type Page } from "@playwright/test";
import type { AppNotification } from "@warpcore/contracts/notifications";
import { expectNoBlockingViolations } from "./support/axe";
import { serve } from "./support/home-api";
import { walk } from "./support/walk";

/**
 * The notifications tray (canvas approved 2026-12-22) in a real browser, against a small stand-in for the API: the
 * bell and its popover on a desktop, a screen of its own on a phone, and the three top tasks of
 * design/screens/SCR-notifications/brief.md. Runs in CI, never on Windows.
 */

const HOUR = 3_600_000;
const note = (n: number, it: Partial<AppNotification> & Pick<AppNotification, "kind" | "tone" | "title" | "body">): AppNotification => ({
  id: `dddddddd-dddd-4ddd-8ddd-00000000000${n}`,
  at: new Date(Date.now() - n * HOUR).toISOString(),
  dueAt: null,
  unread: true,
  fresh: true,
  snoozedUntil: null,
  canSnooze: true,
  action: null,
  ...it,
});
const BRIEF = "eeeeeeee-eeee-4eee-8eee-000000000001";
const items = () => [
  note(1, { kind: "automation", tone: "stopped", title: "Morning brief stopped", body: "The model stopped answering.", action: { kind: "run", automationId: BRIEF } }),
  note(2, { kind: "signin", tone: "soon", title: "Linear signs out", body: "Task status stops showing in Linear.", dueAt: new Date(Date.now() + 4 * 24 * HOUR).toISOString(), action: { kind: "reconnect", connector: "linear" } }),
  note(3, { kind: "workspace", tone: "info", title: "1 harness has 4 changes to choose from", body: "They change the same file, so approve one at most", action: { kind: "synapse", item: "harness", link: "sy-app://harnesses?tab=review" } }),
  note(4, { kind: "import", tone: "info", title: "Import finished", body: "14 chats and 6 documents.", unread: false, fresh: false, canSnooze: false, action: { kind: "open", path: "/docs" } }),
];

/** Home's stand-in with a tray the page can change, as the server keeps it. */
async function open(page: Page, path = "/", list = items()) {
  const world = { list, ran: 0, runs: "fails" as "fails" | "works" };
  await serve(page);
  await page.route(/\/api\/notifications(\?.*)?$/, (r) => r.fulfill({ json: { notifications: world.list } }));
  await page.route("**/api/notifications/opened", (r) => {
    world.list = world.list.map((it) => ({ ...it, fresh: false }));
    return r.fulfill({ status: 204 });
  });
  await page.route("**/api/notifications/read", (r) => {
    const { ids, read } = r.request().postDataJSON() as { ids: string[]; read: boolean };
    world.list = world.list.map((it) => (ids.includes(it.id) ? { ...it, unread: !read } : it));
    return r.fulfill({ status: 204 });
  });
  await page.route("**/api/notifications/*/snooze", (r) => {
    const id = r.request().url().split("/").at(-2);
    const { until } = r.request().postDataJSON() as { until: string | null };
    world.list = world.list.map((it) => (it.id === id ? { ...it, unread: true, fresh: false, snoozedUntil: until } : it));
    return r.fulfill({ status: 204 });
  });
  await page.goto(path);
  await expect(bell(page)).toBeVisible();
  return world;
}
const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ }).filter({ visible: true });
const tray = (page: Page) => page.getByRole("dialog", { name: "Notifications" });
const fresh = (page: Page) => page.getByRole("list", { name: "New" }).getByRole("listitem");
const earlier = (page: Page) => page.getByRole("region", { name: "Earlier" }).getByRole("listitem");

test.describe("on a desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the bell sits beside Settings, says what's new without a number, and opening clears its mark but reads nothing", async ({ page }) => {
    await open(page);
    await expect(bell(page)).toHaveAccessibleName("Notifications, 3 new, something stopped");
    // A mark, never a number, in the most serious one's colour.
    await expect(bell(page)).toHaveText(/^\D*3 new, something stopped$|^$/);
    const settings = (await page.getByRole("button", { name: /^Settings/ }).boundingBox())!;
    const box = (await bell(page).boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - (settings.y + settings.height / 2))).toBeLessThanOrEqual(1);
    await bell(page).click();
    await expect(fresh(page)).toHaveCount(3);
    await expect(earlier(page)).toHaveCount(1);
    await expectNoBlockingViolations(page);
    await page.emulateMedia({ colorScheme: "light" });
    await expectNoBlockingViolations(page);
    await page.keyboard.press("Escape");
    await expect(tray(page)).toHaveCount(0);
    await expect(bell(page)).toBeFocused();
    await expect(bell(page)).toHaveAccessibleName("Notifications");
    await bell(page).click();
    await expect(fresh(page)).toHaveCount(3);
  });

  test("with the sidebar hidden, the bell is beside Show sidebar", async ({ page }) => {
    await open(page, "/docs");
    await expect(page.locator("main")).toBeVisible();
    await page.keyboard.press("Control+Backslash");
    const show = page.getByRole("button", { name: "Show sidebar" });
    await expect(show).toBeVisible();
    await expect(bell(page)).toHaveCount(1);
    const box = (await bell(page).boundingBox())!;
    const beside = (await show.boundingBox())!;
    expect(box.x - (beside.x + beside.width)).toBeLessThanOrEqual(12);
    await bell(page).click();
    await expect(fresh(page)).toHaveCount(3);
  });

  test("where the sidebar is down to icons, the bell is at the title row's start", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await open(page, "/docs");
    await expect(bell(page)).toHaveCount(1);
    await bell(page).click();
    await expect(fresh(page)).toHaveCount(3);
    await expectNoBlockingViolations(page);
  });

  test("one row turns read and unread, and Linear and Synapse have nothing on Home", async ({ page }) => {
    await open(page);
    await expect(page.locator("main").getByText(/Linear|1 harness has/)).toHaveCount(0);
    await bell(page).click();
    await fresh(page).filter({ hasText: "Linear signs out" }).getByRole("button", { name: /^Mark as read/ }).click();
    await expect(earlier(page).filter({ hasText: "Linear signs out" })).toBeVisible();
    await earlier(page).filter({ hasText: "Linear signs out" }).getByRole("button", { name: /^Mark as unread/ }).click();
    await expect(fresh(page)).toHaveCount(3);
  });

  test("something that stops while the app is open raises one toast, which opens the tray", async ({ page }) => {
    await page.clock.install();
    const world = await open(page, "/", items().slice(1));
    await expect(bell(page)).toHaveAccessibleName("Notifications, 2 new");
    world.list = items();
    await page.clock.runFor(61_000);
    await expect(page.locator("[data-sonner-toast]")).toContainText("Morning brief stopped");
    await page.getByRole("button", { name: "Show", exact: true }).click();
    await expect(tray(page)).toBeVisible();
  });

  test("TASK-SCR-notifications.1: see what's new and act on the first one", async ({ page }) => {
    const world = await open(page);
    let runs = 0;
    await page.route(`**/api/automations/${BRIEF}/run`, (r) => {
      runs += 1;
      return r.fulfill({ status: 503, json: { error: { code: "unavailable", message: "No model is answering." } } });
    });
    const w = walk("SCR-notifications", "TASK-SCR-notifications.1");
    await w.click(bell(page));
    await w.click(fresh(page).first().getByRole("button", { name: "Run now: Morning brief stopped" }));
    // It says how it went in its own row, with another try.
    await expect.poll(() => runs).toBe(1);
    await expect(page.getByRole("button", { name: "Try again: Morning brief stopped" })).toBeVisible();
    expect(world.list).toHaveLength(4);
    w.done();
  });

  test("TASK-SCR-notifications.2: put one off until the day before it's due", async ({ page }) => {
    await open(page);
    const w = walk("SCR-notifications", "TASK-SCR-notifications.2");
    await w.click(bell(page));
    await w.click(fresh(page).filter({ hasText: "Linear" }).getByRole("button", { name: /^Snooze/ }));
    await w.click(page.getByRole("menuitem", { name: /^Day before/ }));
    await expect(tray(page).getByRole("status")).toContainText(/Snoozed until \w{3} 9:00 AM/);
    await expect(fresh(page)).toHaveCount(2);
    w.done();
    await tray(page).getByText("Snoozed", { exact: true }).click();
    const away = page.getByRole("list", { name: "Snoozed" });
    await expect(away).toContainText(/Back \w{3} 9:00 AM/);
    await away.getByRole("button", { name: /^Bring back/ }).click();
    await expect(tray(page).getByText("Nothing snoozed")).toBeVisible();
  });

  test("TASK-SCR-notifications.3: mark everything as read, with Undo", async ({ page }) => {
    await open(page);
    const w = walk("SCR-notifications", "TASK-SCR-notifications.3");
    await w.click(bell(page));
    await w.click(tray(page).getByRole("button", { name: "Mark all as read" }));
    await expect(fresh(page)).toHaveCount(0);
    await expect(earlier(page)).toHaveCount(4);
    w.done();
    await tray(page).getByRole("button", { name: "Undo" }).click();
    await expect(fresh(page)).toHaveCount(3);
  });

  test("one of Synapse's opens in Synapse, and offers a fix here where Synapse isn't", async ({ page }) => {
    await open(page);
    await bell(page).click();
    await fresh(page).filter({ hasText: "1 harness has 4 changes" }).getByRole("button", { name: /^Open Harnesses in Synapse/ }).click();
    // The desktop app says at once that nothing took the link; a browser waits a few seconds.
    await page.evaluate(() => window.dispatchEvent(new Event("warpcore:synapse-missing")));
    await expect(tray(page)).toHaveCount(0);
    await expect(page.getByRole("dialog").filter({ hasText: "1 harness has 4 changes" })).toBeVisible();
  });

  test("nothing in it: caught up", async ({ page }) => {
    await open(page, "/", []);
    await expect(bell(page)).toHaveAccessibleName("Notifications");
    await bell(page).click();
    await expect(tray(page).getByText("You're all caught up")).toBeVisible();
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });

  test("the bell is on Home's head, and the tray is a screen with Back; snooze is a sheet", async ({ page }) => {
    await open(page);
    await expect(bell(page)).toHaveAccessibleName(/3 new, something stopped/);
    await bell(page).click();
    await expect(page).toHaveURL("/notifications");
    await expect(fresh(page)).toHaveCount(3);
    await expectNoBlockingViolations(page);
    const snooze = fresh(page).filter({ hasText: "Linear" }).getByRole("button", { name: /^Snooze/ });
    expect((await snooze.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await snooze.click();
    await expect(page.getByRole("dialog", { name: "Snooze" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Snooze" }).getByText("1 hour before")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(earlier(page)).toHaveCount(4);
    // Nothing runs past the sides.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: /^Back/ }).click();
    await expect(page).toHaveURL("/");
    await expect(bell(page)).toHaveAccessibleName("Notifications");
  });
});
