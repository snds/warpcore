import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Spend caps (inf-06, dec-02) in a real browser, against a fake API. The API's own tests cover the server. */
const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const REPLY_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const ALIASES = [
  { alias: "general", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "strongest", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];

const spendOf = (todayUsd: number, capUsd = 10) => {
  const state = todayUsd >= capUsd ? "paused" : todayUsd >= capUsd * 0.8 ? "warning" : "ok";
  return {
    todayUsd,
    capUsd,
    warning: state !== "ok",
    state,
    aliases: [
      { alias: "general", todayUsd: 0.5, capUsd, state: "ok" },
      { alias: "strongest", todayUsd: Math.min(todayUsd, capUsd), capUsd, state },
    ],
  };
};

type Opened = { puts: unknown[] };

async function open(page: Page, todayUsd: number, options: { replyFails?: boolean; viewport?: { width: number; height: number } } = {}): Promise<Opened> {
  const opened: Opened = { puts: [] };
  let caps = { dailyUsd: 10, taskUsd: 2 };
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: spendOf(todayUsd, caps.dailyUsd) } }));
  await page.route("**/api/spend/caps", (r) => {
    if (r.request().method() === "PUT") {
      const body = r.request().postDataJSON() as typeof caps;
      opened.puts.push(body);
      caps = body;
    }
    return r.fulfill({ json: { caps } });
  });
  await page.route("**/api/providers", (r) => r.fulfill({ json: { providers: [] } }));
  await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: [], keysAllowed: true } }));
  const session = { id: SESSION_ID, title: "Spend", projectTag: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW };
  await page.route("**/api/sessions", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 201, json: { session } }) : r.fulfill({ json: { sessions: [] } })));
  await page.route(`**/api/sessions/${SESSION_ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${SESSION_ID}/messages*`, (r) =>
    r.request().method() === "POST"
      ? r.fulfill({
          status: 201,
          json: {
            message: { id: "33333333-3333-4333-8333-000000000001", sessionId: SESSION_ID, seq: 1, role: "user", content: "Hi", status: "complete", toolCalls: null, toolCallId: null, alias: "strongest", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW },
          },
        })
      : r.fulfill({ json: { messages: [] } }),
  );
  await page.route(`**/api/sessions/${SESSION_ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${SESSION_ID}/replies`, (r) => r.fulfill({ status: 202, json: { reply: { id: REPLY_ID, sessionId: SESSION_ID, alias: "strongest", state: "running" } } }));
  if (options.replyFails) {
    await page.route(`**/api/sessions/${SESSION_ID}/replies/${REPLY_ID}/events*`, (r) =>
      r.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: `id: 1\ndata: ${JSON.stringify({ type: "error", code: "budget_exceeded", message: "Paused: today's spend cap is reached. It resets at midnight UTC.", partial: null })}\n\n`,
      }),
    );
  }
  await page.goto("/new");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return opened;
}

const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
};

async function expectNoBlockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking).toEqual([]);
}

for (const viewport of [
  { name: "laptop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("Settings shows today's spend, each alias, and which is paused", async ({ page }) => {
      await open(page, 10);
      await openSettings(page);
      const spend = page.locator("#settings-spend");
      await expect(spend.getByRole("heading", { name: "Spend" })).toBeVisible();
      await expect(spend.getByRole("heading", { name: "Spend" }).locator("..")).toContainText("Paused");
      await expect(spend.getByRole("meter", { name: "Today" })).toHaveAttribute("data-state", "paused");
      await expect(spend.getByRole("meter", { name: "strongest" })).toHaveAttribute("aria-valuetext", "$10.00 of $10.00, paused");
      await expect(spend.getByRole("meter", { name: "general" })).toHaveAttribute("data-state", "ok");
      // Nothing spills sideways at phone width.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expectNoBlockingViolations(page);
    });

    test("both caps are set from Settings, and a cap out of range is refused before it's sent", async ({ page }) => {
      const opened = await open(page, 1);
      await openSettings(page);
      const daily = page.getByLabel("Daily cap");
      const task = page.getByLabel("Per task");
      await expect(daily).toHaveValue("10");
      await expect(task).toHaveValue("2");

      await daily.fill("60");
      await expect(page.getByRole("alert")).toHaveText("Daily $0–50, per task $0–10.");
      await expect(page.getByRole("button", { name: "Save caps" })).toBeDisabled();

      await daily.fill("25");
      await task.fill("0.5");
      await page.getByRole("button", { name: "Save caps" }).click();
      await expect(page.getByRole("button", { name: "Save caps" })).toHaveCount(0);
      expect(opened.puts).toEqual([{ dailyUsd: 25, taskUsd: 0.5 }]);
      await expect(page.locator("#settings-spend").getByText("$1.00 / $25.00")).toBeVisible();
    });
  });
}

test.describe("in a conversation", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("near the cap, the warning opens Settings at Spend", async ({ page }) => {
    await open(page, 8.5);
    await expect(page.getByText("$8.50 of $10.00 today")).toBeVisible();
    await page.getByRole("button", { name: "Spend settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.locator("#settings-spend")).toBeInViewport();
    await expect(page.getByText("Near cap")).toBeVisible();
  });

  test("paused, it says so in a word, and a refused reply says why", async ({ page }) => {
    await open(page, 10, { replyFails: true });
    await expect(page.getByText("Paused · $10.00 of $10.00 today")).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).fill("Hi");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Paused: today's spend cap is reached. It resets at midnight UTC.")).toBeVisible();
    await expectNoBlockingViolations(page);
  });
});
