import { expect, test, type Locator, type Page } from "@playwright/test";

/** The context panel's handle (Warpcore U-09) with a real pointer and real layout, which jsdom can't give. */
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const session = { id: ID, title: "A conversation", projectTag: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW };

async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem("warpcore.context", "open"));
  await page.route("**/api/me", (route) => route.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(`**/api/sessions/${ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${ID}/messages*`, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${ID}/docs`, (r) => r.fulfill({ json: { docs: [] } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => r.fulfill({ json: { tasks: [], available: true } }));
  await page.goto(`/c/${ID}`);
}

const panel = (page: Page) => page.locator('[data-slot="context-panel"]');

async function lineX(handle: Locator) {
  const box = await handle.boundingBox();
  if (!box) throw new Error("handle has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe("laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a drag resizes the panel, and the size survives a reload", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize context" });
    const { x, y } = await lineX(handle);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await lineX(handle)).x).toBeLessThan(x - 60);
    const moved = (await lineX(handle)).x;

    await page.reload();
    await expect.poll(async () => (await lineX(handle)).x).toBeCloseTo(moved, 0);
  });

  // The panel is 360 wide to start (the 2.0 Right Panel), and 320 to 560 (Warpcore U-09).
  test("the panel starts at 360 and keeps between 320 and 560, however far it's dragged", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize context" });
    const width = async () => (await panel(page).boundingBox())!.width;
    await expect.poll(width).toBeCloseTo(360, 0);
    const conversation = async () => (await page.getByRole("region", { name: "Conversation" }).boundingBox())!.width;
    const dragTo = async (to: number) => {
      const at = await lineX(handle);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(to, at.y, { steps: 5 });
      await page.mouse.up();
    };

    // Beside the list there isn't room for 560 and the conversation's 480: the conversation keeps its 480.
    await dragTo(0);
    await expect.poll(conversation).toBeGreaterThanOrEqual(479.5);
    expect(await width()).toBeLessThan(560);
    // With the list put away, there is.
    await page.getByRole("button", { name: "Hide chats" }).click();
    await dragTo(0);
    await expect.poll(width).toBeCloseTo(560, 0);
    expect(await conversation()).toBeGreaterThanOrEqual(479.5);

    const now = await lineX(handle);
    await page.mouse.move(now.x, now.y);
    await page.mouse.down();
    await page.mouse.move(1440, now.y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(width).toBeCloseTo(320, 0);
  });

  test("the keyboard moves a handle", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize context" });
    const before = Number(await handle.getAttribute("aria-valuenow"));

    await handle.focus();
    await page.keyboard.press("ArrowLeft");

    await expect.poll(async () => Number(await handle.getAttribute("aria-valuenow"))).toBeLessThan(before);
  });
});

// Chromium's touch emulation: a coarse pointer and real touch events, on no real device.
test.describe("tablet in landscape, touch", () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  // Both sides: each pane has something that scrolls under the finger, and that mustn't take the drag.
  for (const [side, offset] of [["right", 12], ["left", -12]] as const) {
    test(`a finger just ${side} of the line still grabs it`, async ({ page, context }) => {
      await open(page);
      const handle = page.getByRole("separator", { name: "Resize context" });
      await expect(handle).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
      const { x, y } = await lineX(handle);
      const start = x + offset; // Inside the 32px touch target; outside the 12px mouse one.

      const cdp = await context.newCDPSession(page);
      const touch = (type: string, atX?: number) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: atX === undefined ? [] : [{ x: atX, y }] } as never);
      await touch("touchStart", start);
      for (const step of [40, 80, 120]) await touch("touchMove", start - step);
      await touch("touchEnd");

      await expect.poll(async () => (await lineX(handle)).x).toBeLessThan(x - 80);
    });
  }
});
