import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Download sources in Settings, against a fake API. The API and the gate have their own tests. */
const KEY = "glpat-a-test-key-that-must-not-show";

type Source = { id: string; name: string; url: string; projects: string[]; keyHeader: string | null; createdAt: string };

async function open(page: Page, sources: Source[] = []) {
  const sent: unknown[] = [];
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/providers", (r) => r.fulfill({ json: { providers: [] } }));
  await page.route("**/api/sources", async (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as { name: string; url: string; projects: string[]; key?: { header: string } };
      sent.push(body);
      const source = { id: `11111111-1111-4111-8111-00000000000${sources.length + 1}`, name: body.name, url: body.url.endsWith("/") ? body.url : `${body.url}/`, projects: body.projects, keyHeader: body.key?.header ?? null, createdAt: new Date(0).toISOString() };
      sources.push(source);
      return r.fulfill({ status: 201, json: { source } });
    }
    return r.fulfill({ json: { sources, keysAllowed: true } });
  });
  await page.route("**/api/sources/*", (r) => {
    const id = r.request().url().split("/").pop();
    sources.splice(sources.findIndex((s) => s.id === id), 1);
    return r.fulfill({ status: 204 });
  });
  await page.goto("/new");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(page.getByRole("heading", { name: "Download sources" })).toBeVisible();
  return { sources, sent };
}

test("starts with npm, and adds a source whose risk shows as it's typed", async ({ page }) => {
  const { sent } = await open(page);
  const section = page.getByRole("region", { name: "Download sources" }).or(page.locator("section[aria-labelledby='settings-sources']"));
  await expect(section.getByText("npm registry")).toBeVisible();
  await section.getByRole("button", { name: "Add a source" }).click();
  const form = page.getByRole("form", { name: "Add a source" });
  await form.getByLabel("Name").fill("Work GitLab");
  await form.getByLabel("Address").fill("https://gitlab.example.com");
  await expect(form.getByRole("img", { name: "Medium risk" })).toBeVisible();
  await form.getByRole("button", { name: "Add a key" }).click();
  await form.getByLabel("Key header").fill("PRIVATE-TOKEN");
  const key = form.getByLabel("Key", { exact: true });
  await expect(key).toHaveAttribute("type", "password");
  await key.fill(KEY);
  await expect(form.getByRole("img", { name: "Higher risk" })).toBeVisible();
  await form.getByRole("button", { name: "Add", exact: true }).click();

  const row = page.locator("[data-source^='11111111']");
  await expect(row.getByText("Work GitLab")).toBeVisible();
  await expect(row.getByText("Your key")).toBeVisible();
  await expect(page.getByText(KEY)).toHaveCount(0);
  expect(sent[0]).toMatchObject({ name: "Work GitLab", key: { header: "PRIVATE-TOKEN", value: KEY } });
});

const ARCHIVES = { id: "11111111-1111-4111-8111-000000000009", name: "Archives", url: "https://codeload.github.com/snds/", projects: [], keyHeader: null, createdAt: new Date(0).toISOString() };

test("removes a source at once, with Undo, and only for real once Undo has passed", async ({ page }) => {
  const { sources } = await open(page, [ARCHIVES]);
  await page.getByRole("button", { name: "Remove Archives" }).click();
  await expect(page.getByText("Archives", { exact: true })).toHaveCount(0);
  // Said in a toast that names it, with Undo, which takes the focus Remove had (Warpcore U-04).
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Removed Archives" });
  await expect(toast).toBeVisible();
  await expect(toast.getByRole("button", { name: "Undo" })).toBeFocused();
  expect(sources).toHaveLength(1);
  // Its key would never come back, so nothing reaches the server until Undo has had its time.
  await expect(page.getByText("Removed Archives")).toHaveCount(0, { timeout: 15_000 });
  await expect.poll(() => sources.length).toBe(0);
});

test("Undo keeps a source that was removed", async ({ page }) => {
  const { sources } = await open(page, [ARCHIVES]);
  await page.getByRole("button", { name: "Remove Archives" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Archives", { exact: true })).toBeVisible();
  await page.waitForTimeout(7_000);
  expect(sources).toHaveLength(1);
});

test("Undo's time runs above the page: leaving Settings neither brings the row back nor ends Undo", async ({ page }) => {
  const { sources } = await open(page, [ARCHIVES]);
  await page.getByRole("button", { name: "Remove Archives" }).click();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("button", { name: "Remove Archives" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Archives", { exact: true })).toBeVisible();
  await page.waitForTimeout(7_000);
  expect(sources).toHaveLength(1);
});

test("passes axe, and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, [{ id: "11111111-1111-4111-8111-000000000009", name: "A source with a long name for a phone", url: "https://registry.a-very-long-company-name.example.com/api/npm/scoped/", projects: ["client-portal"], keyHeader: "Authorization", createdAt: new Date(0).toISOString() }]);
  await page.getByRole("button", { name: "Add a source" }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // Settings is a page now, where it was a sheet: the same check, on the page's own region.
  const results = await new AxeBuilder({ page }).include("section[aria-label='Settings']").analyze();
  expect(results.violations).toEqual([]);
});
