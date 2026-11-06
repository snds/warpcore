import { expect, test, type Locator, type Page } from "@playwright/test";

/** The conversation panel's handle with a real pointer and real layout, which jsdom can't give. */
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const session = { id: ID, title: "A conversation", projectTag: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW };

async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem("warpcore.panelOpen", "1"));
  await page.route("**/api/me", (route) => route.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(`**/api/sessions/${ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${ID}/messages*`, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.goto(`/c/${ID}`);
}

async function lineX(handle: Locator) {
  const box = await handle.boundingBox();
  if (!box) throw new Error("handle has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe("laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a drag resizes the panel, and the size survives a reload", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize Conversation panel" });
    const { x, y } = await lineX(handle);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 200, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await lineX(handle)).x).toBeLessThan(x - 150);
    const moved = (await lineX(handle)).x;

    await page.reload();
    await expect.poll(async () => (await lineX(handle)).x).toBeCloseTo(moved, 0);
  });

  test("the conversation stops at its minimum width", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize Conversation panel" });
    const { x, y } = await lineX(handle);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(0, y, { steps: 5 });
    await page.mouse.up();

    const box = await page.getByRole("region", { name: "Conversation" }).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(319);
    expect(box?.width).toBeLessThan(330);
  });

  test("the keyboard moves a handle", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize Conversation panel" });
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
      const handle = page.getByRole("separator", { name: "Resize Conversation panel" });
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
