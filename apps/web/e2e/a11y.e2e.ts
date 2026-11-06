import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * axe on the shell at each layout, in light and dark, signed in and not. A serious or critical
 * finding fails the run. A clean run means no violation a machine can detect, never "accessible":
 * keyboard paths and screen-reader use still need people (w7-04).
 */
const VIEWPORTS = [
  { name: "ultrawide", width: 5120, height: 2160 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 390, height: 844 },
];
const THEMES = ["light", "dark"] as const;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const EMAIL = "viewer@example.com";

async function open(page: Page, theme: (typeof THEMES)[number], signedIn: boolean) {
  await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  await page.route("**/api/me", (route) =>
    signedIn
      ? route.fulfill({ json: { identity: { email: EMAIL, sub: "u1" } } })
      : route.fulfill({ status: 401, json: { error: { code: "unauthenticated", message: "Sign in through Cloudflare Access." } } }),
  );
  const asked = page.waitForResponse("**/api/me");
  await page.goto("/");
  await asked;
  await expect(page.locator('[data-slot="app-frame"]')).toBeVisible();
  await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
  // Until the icon font loads, an icon is its ligature's plain text ("light_mode"), which axe
  // reports as a label mismatch on the button around it.
  await page.evaluate(() => document.fonts.ready);
}

async function expectNoBlockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`${viewport.name}, ${theme}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test("signed in", async ({ page }) => {
        await open(page, theme, true);
        await expectNoBlockingViolations(page);
      });

      test("not signed in", async ({ page }) => {
        await open(page, theme, false);
        await expectNoBlockingViolations(page);
      });
    });
  }
}

test.describe("phone, switching slots", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const theme of THEMES) {
    test(`each slot, ${theme}`, async ({ page }) => {
      await open(page, theme, true);
      for (const slot of ["Canvas", "Tasks"]) {
        await page.getByRole("button", { name: slot }).click();
        await expect(page.getByRole("region", { name: slot })).toBeVisible();
        await expectNoBlockingViolations(page);
      }
    });
  }
});
