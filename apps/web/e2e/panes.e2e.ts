import { expect, test, type Locator, type Page } from "@playwright/test";

/** The slots' handles with a real pointer and real layout, which jsdom can't give. */
async function open(page: Page) {
  await page.route("**/api/me", (route) => route.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.goto("/");
}

async function lineX(handle: Locator) {
  const box = await handle.boundingBox();
  if (!box) throw new Error("handle has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe("laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a drag resizes the slots, and the size survives a reload", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize Conversation and Canvas" });
    const { x, y } = await lineX(handle);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await lineX(handle)).x).toBeGreaterThan(x + 150);
    const moved = (await lineX(handle)).x;

    await page.reload();
    await expect.poll(async () => (await lineX(handle)).x).toBeCloseTo(moved, 0);
  });

  test("a slot stops at its minimum width", async ({ page }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize Conversation and Canvas" });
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
    const handle = page.getByRole("separator", { name: "Resize Conversation and Canvas" });
    const before = Number(await handle.getAttribute("aria-valuenow"));

    await handle.focus();
    await page.keyboard.press("ArrowRight");

    await expect.poll(async () => Number(await handle.getAttribute("aria-valuenow"))).toBeGreaterThan(before);
  });
});

// Chromium's touch emulation: a coarse pointer and real touch events, on no real device.
test.describe("tablet in landscape, touch", () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test("a finger beside the line still grabs it", async ({ page, context }) => {
    await open(page);
    const handle = page.getByRole("separator", { name: "Resize Conversation and Canvas" });
    await expect(handle).toBeVisible();
    const { x, y } = await lineX(handle);
    const start = x + 12; // Inside the 32px touch target; outside the 12px mouse one.

    const cdp = await context.newCDPSession(page);
    const touch = (type: string, atX?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: atX === undefined ? [] : [{ x: atX, y }] } as never);
    await touch("touchStart", start);
    for (const step of [40, 80, 120]) await touch("touchMove", start + step);
    await touch("touchEnd");

    await expect.poll(async () => (await lineX(handle)).x).toBeGreaterThan(x + 80);
  });
});
