import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chatApi, id, limitsApi, NOW, paused, PROJECT, providers } from "./support/limits-api";
import { FIRST } from "./support/panel-api";

/** On one computer each agent holds its own limits, in Providers, and what's left shows where work is asked for (Sean, 2026-12-26). */
test.use({ timezoneId: "America/Los_Angeles", viewport: { width: 1280, height: 900 } });

async function start(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not here." } } }));
  const api = await limitsApi(page);
  return { api, sent: await chatApi(page) };
}
const rows = (page: Page) => page.locator("[data-agent-order] [data-agent]");

test("Providers lists each agent in the order work uses them, with what's left in its own unit", async ({ page }) => {
  await start(page);
  await page.goto("/settings/models");
  await expect(rows(page)).toContainText(["61% left, stops at 10%", "14% left", "About $3.80/$5", "Free", "$17.90/$20"]);
  await expect(rows(page).last()).toContainText("Claude Code, past the plan");
  await expect(page.getByRole("option", { name: "Spending" }).or(page.getByRole("link", { name: "Spending" })).or(page.getByRole("tab", { name: "Spending" }))).toHaveCount(0);
  await expectNoBlockingViolations(page);
});

test("what's left stays while a row is hovered, beside its menu", async ({ page }) => {
  await start(page);
  await page.goto("/settings/models");
  await rows(page).nth(1).hover();
  await expect(rows(page).nth(1).getByText("14% left")).toBeVisible();
  await expect(rows(page).nth(1).getByRole("button", { name: /More actions/ })).toHaveCSS("opacity", "1");
});

test("an agent moves up its list from the row's menu, for that job only", async ({ page }) => {
  const { api } = await start(page);
  await page.goto("/settings/models");
  await page.getByText("Coding", { exact: true }).click();
  await rows(page).nth(1).getByRole("button", { name: /More actions/ }).click();
  await page.getByRole("menuitem", { name: "Move up" }).click();
  await expect(rows(page).first()).toContainText("ChatGPT");
  await expect.poll(() => api.puts.length).toBe(1);
  expect(api.puts[0].order.coding.slice(0, 2)).toEqual([id(2), id(1)]);
  expect(api.puts[0].order.general.slice(0, 2)).toEqual([id(1), id(2)]);
});

test("a limit for one kind of work is added inside its agent", async ({ page }) => {
  const { api } = await start(page);
  await page.goto("/settings/models/claude-code");
  await page.getByRole("button", { name: "Add a limit" }).click();
  const form = page.getByRole("dialog", { name: "Add a limit for Claude Code" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("A whole number, 1 to 99.")).toBeVisible();
  await form.getByLabel("Stop when this much is left (%)").fill("30");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  expect(api.puts.at(-1).budgets.at(-1)).toMatchObject({ agentId: "claude-code", keepPercent: 30, uses: ["helpers"], capUsd: null });
  await expect(page.getByText("Stops at 30% left")).toBeVisible();
});

test("each agent on the person's own server is a row with its own limits, used or not used from here", async ({ page }) => {
  const { api } = await start(page);
  const [claudeCode, , , , groq] = providers();
  let connected = true;
  const list = () => ({ json: { providers: [claudeCode, { ...groq!, keysUrl: "", plans: [], aliases: [{ alias: "general", model: "groq/gpt-oss-120b" }], onServer: true, connected }], hidden: [], canEdit: true } });
  api.budgets.budgets.push({ ...api.budgets.budgets[1]!, id: id(9), name: "groq", agentId: "groq" });
  api.budgets.order.general.push(id(9));
  api.usage.agents.push({ ...api.usage.agents[1]!, id: "groq", name: "Groq", kind: "key", left: "known", limits: [{ id: "requests", period: "day", hours: null, model: "gpt-oss-120b", leftPercent: 72, dollars: null, resetsAt: null, level: "ok" }] } as never);
  await page.route("**/api/providers", (r) => r.fulfill(list()));
  await page.route("**/api/providers/groq/key", (r) => ((connected = false), r.fulfill(list())));
  await page.route("**/api/providers/restore", (r) => ((connected = true), r.fulfill(list())));
  await page.goto("/settings/models");
  const row = page.locator("[data-agent-order] [data-agent]", { hasText: "Groq" });
  await expect(row).toContainText("On your server");
  await expect(row).toContainText("72% left");
  await expect(page.locator('[data-not-connected] [data-provider="groq"]')).toHaveCount(0);
  await row.getByText("Groq").click();
  const detail = page.getByRole("dialog", { name: "Groq" });
  await expect(detail.getByText("Connected on your server")).toBeVisible();
  await expect(detail.getByText("72% left")).toBeVisible();
  await expect(detail.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expectNoBlockingViolations(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/detail.png` });
  await detail.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("dialog", { name: "Disconnect Groq?" }).getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Connect Groq" }).click();
  await expect(row).toContainText("On your server");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/list.png` });
});

test("a paid limit says work spends up to it without asking; a share of a plan costs nothing more, so it doesn't", async ({ page }) => {
  await start(page);
  await page.goto("/settings/models/claude-code");
  const said = "When this is off, work spends up to your limit without asking.";
  await page.getByRole("button", { name: "Add a limit" }).click();
  const share = page.getByRole("dialog", { name: "Add a limit for Claude Code" });
  await expect(share.getByRole("switch", { name: /Ask before moving on to it/ })).toBeVisible();
  await expect(share.getByText(said)).toHaveCount(0);
  await share.getByRole("button", { name: "Cancel" }).click();
  await page.locator('[data-slot="field-row"]', { hasText: "Past the plan" }).getByRole("button", { name: "Change" }).click();
  const paid = page.getByRole("dialog", { name: "Claude Code, past the plan" });
  await expect(paid.getByText(said)).toBeVisible();
});

test("Copilot and Grok Build say what they need before they download", async ({ page }) => {
  await start(page);
  await page.goto("/settings/models");
  await expect(page.getByText("Downloads about 600 MB. GitHub asks for wide access.")).toBeVisible();
  await expect(page.getByText("Downloads about 210 MB.")).toBeVisible();
  await page.getByRole("button", { name: "Sign in: GitHub Copilot" }).click();
  await expect(page.getByText(/42%/)).toBeVisible();
});

test("the chat box names who answers, and another can be picked for this chat", async ({ page }) => {
  const { sent } = await start(page);
  await page.goto(`/c/${FIRST}`);
  await page.getByRole("button", { name: "Agent: Claude Code, 61% left, stops at 10%" }).click();
  await expect(page.getByRole("option", { name: /^Claude Code/ })).toContainText("Default");
  await page.getByRole("option", { name: /^ChatGPT/ }).click();
  await expect(page.getByRole("button", { name: "Agent: ChatGPT, 14% left" })).toBeVisible();
  expect(sent.changes).toEqual([{ budgetId: id(2) }]);
});

test("one picked before the first message is kept by the chat it starts", async ({ page }) => {
  const { sent } = await start(page);
  await page.goto("/new");
  await page.getByRole("button", { name: /^Agent: Claude Code/ }).click();
  await page.getByRole("option", { name: /^ChatGPT/ }).click();
  await page.locator('[data-slot="composer-field"]').fill("Hello");
  await page.locator('[data-slot="composer-field"]').press("Enter");
  await expect.poll(() => sent.replies.length).toBe(1);
  expect(sent.changes).toContainEqual({ budgetId: id(2) });
});

test("a chat that reached a limit says until when, and goes on with another in one press", async ({ page }) => {
  const { api, sent } = await start(page);
  api.next = paused(api.budgets.budgets);
  await page.goto(`/c/${FIRST}`);
  const card = page.locator("[data-paused]");
  await expect(card).toContainText("Claude Code is used up until 3:00 PM");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expectNoBlockingViolations(page);
  await card.getByRole("button", { name: "Use ChatGPT" }).click();
  await expect.poll(() => sent.replies).toEqual([{ alias: "coding", budgetId: id(2) }]);
});

test("the sidebar has a bar for each agent, a line when one is low, and both open Providers", async ({ page }) => {
  const { api } = await start(page);
  api.usage.agents[0]!.limits = [{ ...(api.usage.agents[0]!.limits[1] as unknown as object), leftPercent: 12, level: "low" }] as never;
  await page.goto(`/c/${FIRST}`);
  const bars = page.getByRole("img", { name: "Claude Code, 12% left; ChatGPT, 14% left; Claude API, 76% left" });
  await bars.hover();
  await expect(page.locator("[data-slot=whats-left]")).toContainText("1.1M tokens used in Warpcore today.");
  await bars.click();
  await expect(page).toHaveURL(/\/settings\/models$/);
  await page.goto(`/c/${FIRST}`);
  await page.getByRole("button", { name: "Claude Code: 12% left until 3:00 PM" }).click();
  await expect(page).toHaveURL(/\/settings\/models$/);
});

test("a project's About says which limits count there, and Spend's old address opens Providers", async ({ page }) => {
  const { api } = await start(page);
  api.budgets.budgets.push({ ...(api.budgets.budgets[0] as unknown as object), id: id(9), keepPercent: 40, projectIds: [PROJECT] } as never);
  await page.goto(`/projects/${PROJECT}?view=context`);
  const limits = page.getByRole("region", { name: "Limits" });
  await expect(limits.getByRole("listitem")).toHaveText(["Claude CodeStops at 40% left", "Claude API$5 a week", "Claude Code, past the plan$20 a month"]);
  await page.goto("/spend");
  await expect(page).toHaveURL(/\/settings\/models$/);
});

test("in a narrow window the chat box's chips slide, and never reach the model menu or Send", async ({ page }) => {
  await start(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/c/${FIRST}`);
  await expect(page.locator("[data-agent-chip]")).toBeAttached();
  const box = async (slot: string) => (await page.locator(`[data-slot="composer-${slot}"]`).boundingBox())!;
  const [chips, menu, send] = [await box("leading"), await box("trailing"), await box("send")];
  expect(chips.x + chips.width).toBeLessThanOrEqual(menu.x + 5);
  expect(menu.x + menu.width).toBeLessThanOrEqual(send.x);
  await page.getByRole("button", { name: /^Agent: Claude Code/ }).click();
  await expect(page.getByRole("option", { name: /^ChatGPT/ })).toBeVisible();
});
