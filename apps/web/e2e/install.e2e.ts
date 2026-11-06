import { expect, test, type Page } from "@playwright/test";

/** What installing to a home screen relies on. Adding it on a real iPhone or iPad is still a person's job. */

const signedIn = (page: Page) => page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));

/** A PNG's size, from its header, so a mislabelled icon fails here rather than on a home screen. */
const pngSize = (bytes: Buffer) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });

test("the manifest is fetched with cookies, because it's behind Cloudflare Access", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("crossorigin", "use-credentials");
});

test("the manifest describes a standalone app, and its icons exist at their stated sizes", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: "Warpcore", short_name: "Warpcore", start_url: "/", scope: "/", display: "standalone" });
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  for (const icon of manifest.icons as { src: string; sizes: string }[]) {
    const response = await request.get(icon.src);
    expect(response.headers()["content-type"]).toContain("image/png");
    const { width, height } = pngSize(await response.body());
    expect(`${width}x${height}`).toBe(icon.sizes);
  }
});

test("iOS gets what it reads from the page instead of the manifest", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Warpcore");
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
  const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  const icon = await request.get(href!);
  expect(pngSize(await icon.body())).toEqual({ width: 180, height: 180 });
});

test("the status bar follows the app's theme, not just the system's", async ({ page }) => {
  await signedIn(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("warpcore.theme", "dark"));
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  const dark = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--c-app-frame-edge").trim());
  expect(dark).not.toBe("");
  for (const tag of await page.locator('meta[name="theme-color"]').all()) await expect(tag).toHaveAttribute("content", dark);

  await page.getByRole("button", { name: "Theme: dark" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  for (const tag of await page.locator('meta[name="theme-color"]').all()) await expect(tag).not.toHaveAttribute("content", dark);
});

test("the edges of the screen show the header's colour", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  const colors = await page.evaluate(() => ({
    body: getComputedStyle(document.body).backgroundColor,
    header: getComputedStyle(document.querySelector("header")!).backgroundColor,
  }));
  expect(colors.body).toBe(colors.header);
});

test("offers a way back when nothing can load, since an installed app has no reload button", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/sessions", (r) => r.abort());
  await page.route("**/api/aliases", (r) => r.abort());
  await page.goto("/");
  const reload = page.getByRole("button", { name: "Reload" });
  await expect(reload).toBeVisible();
  await page.unroute("**/api/sessions");
  await page.unroute("**/api/aliases");
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await reload.click();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
});

test("offers sign-in when the API says so", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/sessions", (r) => r.fulfill({ status: 401, json: { error: { code: "unauthenticated", message: "Sign in." } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});
