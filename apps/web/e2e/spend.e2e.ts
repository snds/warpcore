import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "./support/axe";

/**
 * Spend caps (inf-06, dec-02) on the Spend page, in a real browser, against a fake API. The API's own tests cover
 * the server. What the top bar's status shows near and at the cap is in conversation.e2e.ts.
 */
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

async function open(page: Page, todayUsd: number): Promise<Opened> {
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
  await page.goto("/new");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return opened;
}

/** Spend opens from the top bar's status. A phone has no top bar: there it's the first thing in Settings. */
const openSpend = async (page: Page, phone: boolean) => {
  if (phone) {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Spend", exact: true }).click();
  } else {
    await page.locator('[data-slot="app-frame-top-bar"]').getByRole("link", { name: /^Spend \/\/ / }).click();
  }
  await expect(page).toHaveURL("/spend");
  await expect(page.getByRole("heading", { name: "Spend", exact: true })).toBeVisible();
};

async function expectNoBlockingViolations(page: Page) {
  // The pointer off the top bar's status it pressed: its hover wash is Unicron's (see the A5 hand-off).
  await page.mouse.move(700, 880);
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking).toEqual([]);
}

const spendPage = (page: Page) => page.locator("#settings-spend");

for (const viewport of [
  { name: "laptop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    const phone = viewport.name === "phone";

    test("Spend shows today against the cap, each alias against its own, and both caps", async ({ page }) => {
      await open(page, 3.4);
      await openSpend(page, phone);
      const spend = spendPage(page);
      const today = spend.getByRole("progressbar", { name: "Today" });
      await expect(today).toHaveAttribute("aria-valuetext", "$3.40 of $10.00");
      await expect(today).toHaveAttribute("data-tone", "primary");
      // 64 segments where the hero has room, 32 on a phone, as drawn.
      await expect(today.locator('[data-slot="progress-segment"]')).toHaveCount(phone ? 32 : 64);
      await expect(spend.getByText("of $10.00 today")).toBeVisible();
      await expect(spend.getByText(/^Spend \/\/ \w+day \d\d\.\d\d UTC$/)).toBeVisible();
      const aliases = spend.getByRole("list", { name: "By alias" });
      await expect(aliases.getByRole("listitem")).toHaveCount(2);
      await expect(aliases.locator('[data-alias="general"]')).toContainText("$0.50");
      await expect(spend.getByRole("group", { name: "Daily cap" })).toContainText("$10.00");
      await expect(spend.getByRole("group", { name: "Per task" })).toContainText("$2.00");
      await expect(spend.getByText("Warns at 80%. Paid models wait at 100% until 00:00 UTC.")).toBeVisible();
      // No tab is active here; on a desktop the top bar's status says where the person is.
      await expect(page.locator('[aria-current="page"]').filter({ hasText: /Chat|Docs|Tasks/ })).toHaveCount(0);
      if (!phone) await expect(page.locator('[data-slot="app-frame-top-bar"] [data-slot="status-item"]')).toHaveAttribute("aria-current", "page");
      // One primary shape: the bar. No primary button on the page.
      await expect(spend.locator('[data-slot="button"][data-variant="default"]')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expectNoBlockingViolations(page);
    });

    test("near the cap it warns, and at the cap it says paid models wait", async ({ page }) => {
      await open(page, 8.5);
      await openSpend(page, phone);
      const spend = spendPage(page);
      await expect(spend.getByRole("progressbar", { name: "Today" })).toHaveAttribute("data-tone", "warning");
      await expect(spend.getByText("Near cap", { exact: true })).toBeVisible();
      await expect(spend.locator('[data-alias="strongest"]')).toContainText("of $10.00 // near cap");
      await expect(spend.getByText("Paid models wait until 00:00 UTC. Free local models still answer.")).toHaveCount(0);

      await page.unrouteAll({ behavior: "ignoreErrors" });
      await open(page, 10);
      await openSpend(page, phone);
      const paused = spendPage(page);
      const today = paused.getByRole("progressbar", { name: "Today" });
      await expect(today).toHaveAttribute("data-tone", "critical");
      await expect(today).toHaveAttribute("aria-valuetext", "$10.00 of $10.00, paused");
      await expect(paused.getByText("Paused", { exact: true })).toBeVisible();
      await expect(paused.locator('[data-alias="strongest"]')).toContainText("of $10.00 // paused");
      await expect(paused.getByText("Paid models wait until 00:00 UTC. Free local models still answer.")).toBeVisible();
      await expectNoBlockingViolations(page);
    });

    test("a cap out of range is refused before it's sent, and a save is silent", async ({ page }) => {
      const opened = await open(page, 1);
      await openSpend(page, phone);
      await spendPage(page).getByRole("group", { name: "Daily cap" }).getByRole("button", { name: "Change" }).click();
      const layer = page.getByRole("dialog", { name: "Caps" });
      const daily = layer.getByRole("textbox", { name: "Daily cap" });
      const task = layer.getByRole("textbox", { name: "Per task" });
      await expect(daily).toBeFocused();
      await expect(daily).toHaveValue("10.00");
      await expect(task).toHaveValue("2.00");
      await expectNoBlockingViolations(page);

      await daily.fill("60");
      await expect(layer.getByRole("alert")).toHaveText("Daily $0–50, per task $0–10.");
      const save = layer.getByRole("button", { name: "Save" });
      // Off, but still in the tab order, with the range as its reason.
      await expect(save).toHaveAttribute("aria-disabled", "true");
      await expect(save).toHaveAccessibleDescription("Daily $0–50, per task $0–10.");
      await save.focus();
      await expect(save).toBeFocused();
      await page.keyboard.press("Enter");
      await daily.press("Enter");
      expect(opened.puts).toEqual([]);

      await daily.fill("25");
      await task.fill("0.50");
      await save.click();
      await expect(layer).toHaveCount(0);
      expect(opened.puts).toEqual([{ dailyUsd: 25, taskUsd: 0.5 }]);
      // Silent: no toast; the page and the top bar read spend again against the new cap.
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
      await expect(spendPage(page).getByRole("group", { name: "Daily cap" })).toContainText("$25.00");
      await expect(spendPage(page).getByText("of $25.00 today")).toBeVisible();
      if (!phone) {
        const status = page.locator('[data-slot="app-frame-top-bar"] [data-slot="status-item"]');
        await expect(status.getByRole("link", { name: "Spend // $1.00 of $25.00" })).toBeVisible();
      }
    });

    test("closing the caps with a change typed asks first; Cancel doesn't", async ({ page }) => {
      const opened = await open(page, 1);
      await openSpend(page, phone);
      const change = spendPage(page).getByRole("group", { name: "Per task" }).getByRole("button", { name: "Change" });
      await change.click();
      const layer = page.getByRole("dialog", { name: "Caps" });
      const task = layer.getByRole("textbox", { name: "Per task" });
      await expect(task).toBeFocused();
      await task.fill("3");
      await page.keyboard.press("Escape");
      const ask = page.getByRole("alertdialog", { name: "Discard changes?" }).or(page.getByRole("dialog", { name: "Discard changes?" }));
      await expect(ask.getByRole("button", { name: "Keep editing" })).toBeFocused();
      await ask.getByRole("button", { name: "Keep editing" }).click();
      await expect(task).toHaveValue("3");
      await layer.getByRole("button", { name: "Cancel" }).click();
      await expect(layer).toHaveCount(0);
      expect(opened.puts).toEqual([]);
      await expect(change).toBeFocused();
    });
  });
}

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the caps are a sheet on a phone", async ({ page }) => {
    await open(page, 1);
    await openSpend(page, true);
    await spendPage(page).getByRole("group", { name: "Daily cap" }).getByRole("button", { name: "Change" }).click();
    const layer = page.getByRole("dialog", { name: "Caps" });
    await expect(layer).toHaveAttribute("data-slot", /sheet/);
  });
});
