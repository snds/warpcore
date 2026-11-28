import { expect, test, type Page } from "@playwright/test";

/** What installing to a home screen relies on. Adding it on a real iPhone or iPad is still a person's job. */

/**
 * Signed in, with the app able to open: who's signed in, the chats and a model. Nothing could load
 * without the chats, and that closes the whole app (Warpcore U-26).
 */
async function signedIn(page: Page) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
}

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
  const dark = "#0f1012";
  for (const tag of await page.locator('meta[name="theme-color"]').all()) await expect(tag).toHaveAttribute("content", dark);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Stone" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  for (const tag of await page.locator('meta[name="theme-color"]').all()) await expect(tag).not.toHaveAttribute("content", dark);
});

/** "rgb(15, 16, 18)" as "#0f1012", the form a theme-color meta holds. */
const hex = (rgb: string) =>
  `#${rgb
    .match(/\d+/g)!
    .slice(0, 3)
    .map((n) => Number(n).toString(16).padStart(2, "0"))
    .join("")}`;

/**
 * On a phone the status bar sits over the top row, whose band is the page's ground. An installed app's status
 * bar takes the theme-color, so the two must be one colour, or a seam shows under the clock.
 */
// On a phone there's no inset panel: the top row, the frame's edge and the status bar are all the ground.
for (const [theme, color] of [["dark", "#16171a"], ["light", "#ffffff"]] as const) {
  test.describe(`on a phone, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("the status bar is the top row's own colour", async ({ page }) => {
      await signedIn(page);
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await page.goto("/search");
      const row = page.locator('[data-slot="app-frame-top-row"]');
      await expect(row).toBeVisible();
      const band = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(hex(band)).toBe(color);
      for (const tag of await page.locator('meta[name="theme-color"]').all()) await expect(tag).toHaveAttribute("content", color);
      // And the frame's ground behind it: the same colour edge to edge.
      expect(hex(await page.evaluate(() => getComputedStyle(document.body).backgroundColor))).toBe(color);
    });
  });
}

/** The moment that matters on iOS: the page has parsed, and none of the app has run. */
test.describe("before the app has loaded", () => {
  const stored = (page: Page, theme: string) => page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  const noApp = (page: Page) => page.route("**/assets/*.js", (r) => r.abort());
  const firstPaint = (page: Page) =>
    page.evaluate(() => ({
      dark: document.documentElement.classList.contains("dark"),
      scheme: document.documentElement.style.colorScheme,
      metas: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m.getAttribute("media"), m.getAttribute("content")]),
    }));

  test("a chosen dark theme beats a light system", async ({ page }) => {
    await noApp(page);
    await stored(page, "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    expect(await firstPaint(page)).toEqual({ dark: true, scheme: "dark", metas: [[null, "#0f1012"], [null, "#0f1012"]] });
  });

  test("a chosen light theme beats a dark system", async ({ page }) => {
    await noApp(page);
    await stored(page, "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect(await firstPaint(page)).toEqual({ dark: false, scheme: "light", metas: [[null, "#f6f6f7"], [null, "#f6f6f7"]] });
  });

  test("with no choice, it follows the system", async ({ page }) => {
    await noApp(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect((await firstPaint(page)).metas[0]).toEqual([null, "#0f1012"]);
  });

  test("a reload keeps the same colour, with no flash to the system's", async ({ page }) => {
    await signedIn(page);
    await stored(page, "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", "#0f1012");
    await page.reload();
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", "#0f1012");
    expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe("dark");
  });
});

for (const [theme, hex] of [["dark", "#0f1012"], ["light", "#f6f6f7"]] as const) {
  // The script in index.html can't read a token, so it holds a copy. This catches a token changing.
  test(`the first paint's ${theme} colour is the token's, and it's plain hex for iOS`, async ({ page }) => {
    await signedIn(page);
    await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", hex);
    const edges = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(edges).not.toBe("rgba(0, 0, 0, 0)");
  });
}

test("the edges of the screen show the frame's own edge", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  // The edges of the screen match the frame's ground; the title row is the content's own surface.
  await expect(page.locator('[data-slot="title-row"]')).toBeVisible();
  const colors = await page.evaluate(() => ({
    body: getComputedStyle(document.body).backgroundColor,
    edge: getComputedStyle(document.querySelector('[data-slot="app-frame"]')!).backgroundColor,
  }));
  expect(colors.body).not.toBe("rgba(0, 0, 0, 0)");
  expect(colors.body).toBe(colors.edge);
});

test("offers a way back when nothing can load, since an installed app has no reload button", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/sessions", (r) => r.abort());
  await page.route("**/api/aliases", (r) => r.abort());
  await page.goto("/");
  // The whole app is closed: the focus frame, with the lockup at the top and one primary (Warpcore U-26).
  const frame = page.getByRole("main", { name: "Can't reach Warpcore" });
  await expect(frame.getByText("Can't reach Warpcore.")).toBeVisible();
  await expect(frame.locator('[data-slot="app-lockup"]')).toBeVisible();
  await expect(page.locator('[data-slot="title-row"], [data-slot="app-frame-bottom-row"]')).toHaveCount(0);
  const reload = frame.getByRole("button", { name: "Try again" });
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
  // The focus frame: the whole app waits on the sign-in.
  const frame = page.getByRole("main", { name: "Sign in" });
  await expect(frame.getByText("Sign in to Warpcore.")).toBeVisible();
  await expect(frame.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.locator('[data-slot="title-row"], [data-slot="app-frame-bottom-row"]')).toHaveCount(0);
});

test("comes back by itself once a restarting server answers again (a deploy)", async ({ page }) => {
  await signedIn(page);
  // The API is down: every call fails, /api/me too.
  await page.route("**/api/sessions", (r) => r.fulfill({ status: 502, body: "Bad gateway" }));
  await page.route("**/api/me", (r) => r.fulfill({ status: 502, body: "Bad gateway" }));
  await page.goto("/");
  await expect(page.getByRole("main", { name: "Can't reach Warpcore" })).toBeVisible();
  // It comes back: no press needed.
  await page.unroute("**/api/sessions");
  await page.unroute("**/api/me");
  await signedIn(page);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible({ timeout: 15_000 });
});

test("says to sign in when the screen finds the sign-in ran out", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/sessions", (r) => r.abort());
  await page.route("**/api/aliases", (r) => r.abort());
  // Cloudflare Access answers the API with a redirect to its sign-in page once the session ends.
  await page.route("**/api/me", (r) => r.fulfill({ status: 302, headers: { location: "https://snds.cloudflareaccess.com/cdn-cgi/access/login" } }));
  await page.goto("/");
  await expect(page.getByRole("main", { name: "Sign in" }).getByRole("button", { name: "Sign in" })).toBeVisible();
});
