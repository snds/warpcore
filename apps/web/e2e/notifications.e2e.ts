import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { serve } from "./support/home-api";

/** The service worker's half of notifications, in a real browser. A push service carrying one is a person's check, on a phone. */
async function push(page: Page, data: string) {
  const cdp = await page.context().newCDPSession(page);
  const registrations: { registrationId: string }[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrations.length).toBeGreaterThan(0);
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(page.url()).origin, registrationId: registrations[0]!.registrationId, data });
}
const shown = (page: Page) =>
  page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((it) => ({ title: it.title, body: it.body, tag: it.tag, path: (it.data as { path: string }).path })));

/**
 * Asked in the moment a notification is on its way to the screen, Chromium says there are none and forgets that one
 * (1 in 40 here, never when asked later). The same push again is safe: its tag puts it in the last one's place.
 */
const pushUntilShown = (page: Page, data: object, as: object) =>
  expect(async () => {
    await push(page, JSON.stringify(data));
    await expect.poll(() => shown(page), { timeout: 2_000 }).toEqual([as]);
  }).toPass({ timeout: 15_000 });

test.describe("in the background", () => {
  test.use({ serviceWorkers: "allow" });
  test("a push shows its words, and a tap can only lead into Warpcore", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await serve(page);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await pushUntilShown(page, { title: "Warpcore has a question", body: "Fix the door", path: "/tasks/1", tag: "task:1" }, { title: "Warpcore has a question", body: "Fix the door", tag: "task:1", path: "/tasks/1" });
  // The same task again takes the place of its last one.
  await pushUntilShown(page, { title: "Task failed", body: "Fix the door", path: "//evil.example/x", tag: "task:1" }, { title: "Task failed", body: "Fix the door", tag: "task:1", path: "/" });
});
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
  test("Home shows how to add it to the Home Screen", async ({ page }) => {
    await serve(page);
    await page.goto("/");
    await page.getByRole("region", { name: "On this phone" }).getByRole("button", { name: /^Add to Home Screen/ }).click();
    const sheet = page.getByRole("dialog", { name: "Add Warpcore to your Home Screen" });
    await expect(sheet.getByRole("listitem")).toHaveCount(2);
    await expectNoBlockingViolations(page);
    await sheet.getByRole("button", { name: "Got it" }).click();
    await expect(sheet).toHaveCount(0);
  });
});
