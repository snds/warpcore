import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** What belongs to a conversation sits beside it, changes with it, and isn't another place. */
const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();

const session = (id: string, title: string, fields: object = {}) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW, ...fields });
const SESSIONS = [session(FIRST, "On the desktop", { projectTag: "warpcore" }), session(SECOND, "In the cloud")];

const message = (sessionId: string, seq: number, role: string, fields: object = {}) => ({
  id: `33333333-3333-4333-8333-${sessionId.slice(0, 2)}${String(seq).padStart(10, "0")}`,
  sessionId,
  seq,
  role,
  content: `${role} text`,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "coding",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
  ...fields,
});

const MESSAGES: Record<string, object[]> = {
  [FIRST]: [message(FIRST, 1, "user"), message(FIRST, 2, "assistant", { model: "ollama_chat/qwen3-coder:30b", routing: "primary", inputTokens: 1234, outputTokens: 9, costUsd: "0" })],
  [SECOND]: [message(SECOND, 1, "user"), message(SECOND, 2, "assistant", { model: "anthropic/claude-sonnet-5-5", routing: "fallback", inputTokens: 50, outputTokens: 9, costUsd: "0.0300" })],
};

async function open(page: Page, path = `/c/${FIRST}`, theme?: "light" | "dark") {
  if (theme) await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "coding", description: "Code", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: SESSIONS } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: SESSIONS.find((s) => r.request().url().endsWith(s.id)) } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: MESSAGES[r.request().url().split("/sessions/")[1]!.slice(0, 36)] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: [] } }));
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}

const opener = (page: Page) => page.getByRole("button", { name: "Show conversation panel" });
const beside = (page: Page) => page.getByRole("complementary", { name: "Conversation panel" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Conversation panel" });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("starts closed, opens beside the messages, and remembers", async ({ page }) => {
    await open(page);
    await expect(beside(page)).toHaveCount(0);
    await opener(page).click();
    await expect(beside(page)).toBeVisible();
    await expect(page.getByText("user text")).toBeVisible();
    await expect(opener(page)).toHaveCount(0);

    const conversation = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const box = (await beside(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(conversation.x + conversation.width);

    await page.reload();
    await expect(beside(page)).toBeVisible();
    await page.getByRole("button", { name: "Close Conversation panel" }).click();
    await expect(beside(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(beside(page)).toHaveCount(0);
  });

  test("opening and closing it doesn't rebuild the conversation", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
    await page.locator('[data-slot="app-frame-companion-main"]').evaluate((el) => el.setAttribute("data-kept", "yes"));
    await opener(page).click();
    await page.getByRole("button", { name: "Close Conversation panel" }).click();
    await expect(page.locator('[data-slot="app-frame-companion-main"]')).toHaveAttribute("data-kept", "yes");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
  });

  test("describes the conversation that's open, and changes with it", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await expect(beside(page)).toContainText("Your desktop");
    await expect(beside(page)).toContainText("qwen3-coder:30b");
    await expect(beside(page)).toContainText("1,234 tokens");
    await expect(beside(page)).toContainText("warpcore");
    await expect(beside(page)).not.toContainText("left your desktop");

    await page.getByRole("navigation", { name: "Conversations" }).getByRole("button", { name: /In the cloud/ }).click();
    await expect(beside(page)).toContainText("left your desktop");
    await expect(beside(page)).toContainText("Cloud, as a fallback");
    await expect(beside(page)).toContainText("$0.03");
    await expect(beside(page)).not.toContainText("warpcore");
  });

  test("isn't there for a conversation that doesn't exist yet", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("warpcore.panelOpen", "1"));
    await open(page, "/new");
    await expect(beside(page)).toHaveCount(0);
    await expect(opener(page)).toHaveCount(0);
    await page.getByRole("navigation", { name: "Conversations" }).getByRole("button", { name: /On the desktop/ }).click();
    await expect(beside(page)).toBeVisible();
  });

  test("the pivot stays on one place whatever's beside the messages", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await expect(page.getByRole("navigation", { name: "Places" }).locator('[aria-current="page"]')).toHaveCount(1);
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["folded Duo", 382, 580],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("covers the screen, with a way back to where you were", async ({ page }) => {
      await open(page);
      await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
      await opener(page).click();
      await expect(sheet(page)).toContainText("Your desktop");
      const box = (await sheet(page).boundingBox())!;
      expect(box.width).toBe(width);
      await sheet(page).getByRole("button", { name: "Close" }).click();
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
    });
  });
}

test.describe("an iPad in portrait", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("slides over part of the screen, and doesn't come back open by itself", async ({ page }) => {
    await open(page);
    await opener(page).click();
    const box = (await sheet(page).boundingBox())!;
    expect(box.width).toBeLessThan(820);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("becomes a column when turned sideways, closed if it was only a sheet", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(sheet(page)).toHaveCount(0);
    await expect(beside(page)).toHaveCount(0);
    await opener(page).click();
    await expect(beside(page)).toBeVisible();
  });
});

const check = async (page: Page) => {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
  });
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
};

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme}`, () => {
    test.describe("laptop", () => {
      test.use({ viewport: { width: 1440, height: 900 } });
      test("beside the messages", async ({ page }) => {
        await open(page, `/c/${SECOND}`, theme);
        await opener(page).click();
        await expect(beside(page)).toBeVisible();
        await check(page);
      });
    });

    test.describe("phone", () => {
      test.use({ viewport: { width: 390, height: 844 } });
      test("as a sheet", async ({ page }) => {
        await open(page, `/c/${SECOND}`, theme);
        await opener(page).click();
        await expect(sheet(page)).toBeVisible();
        await check(page);
      });
    });
  });
}
