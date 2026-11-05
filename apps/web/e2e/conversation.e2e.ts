import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The conversation in a real browser, against a fake API. The API's own tests cover the server. */
const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const REPLY_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const VIEWPORTS = [
  { name: "ultrawide", width: 5120, height: 2160 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 390, height: 844 },
];
const THEMES = ["light", "dark"] as const;

const LONG_CODE = `\`\`\`ts\nconst ${"long_name_".repeat(40)} = 1;\n\`\`\``;

const session = (over = {}) => ({
  id: SESSION_ID,
  title: "Earlier conversation",
  projectTag: null,
  partition: "personal",
  lastSeq: 2,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const message = (seq: number, over: object) => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId: SESSION_ID,
  seq,
  role: "assistant",
  content: "",
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: null,
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
  ...over,
});

const ALIASES = [
  { alias: "draft", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "code-deep", description: "Harder coding problems", model: "ollama_chat/qwen3-coder:30b", fallback: "anthropic/claude-sonnet-5-5" },
  { alias: "frontier", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];

const sse = (events: object[]) => events.map((e, i) => `id: ${i + 1}\ndata: ${JSON.stringify(e)}\n\n`).join("");

const FINISHED = message(5, {
  content: "Here's **the answer**.",
  alias: "code-deep",
  model: "anthropic/claude-sonnet-5-5",
  routing: "fallback",
  inputTokens: 12,
  outputTokens: 5,
  costUsd: "0.001200",
});

const EARLIER = [
  message(1, { role: "user", content: "How do I write this?", alias: "code-deep" }),
  message(2, {
    content: `Like this:\n\n${LONG_CODE}\n\n- one\n- two\n\n[a link](https://example.com) and \`inline code\`\n\n| a | b |\n|---|---|\n| 1 | 2 |`,
    alias: "code-deep",
    model: "ollama_chat/qwen3-coder:30b",
    routing: "primary",
    inputTokens: 10,
    outputTokens: 20,
    costUsd: "0.000000",
  }),
  message(3, { role: "user", content: "And then?", alias: "draft" }),
  message(4, { content: "half a thou", status: "interrupted", alias: "code-deep", model: "anthropic/claude-sonnet-5-5", routing: "fallback" }),
];

async function open(page: Page, opts: { theme?: (typeof THEMES)[number]; messages?: object[]; warning?: boolean } = {}) {
  const { theme = "light", messages = [], warning = false } = opts;
  await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: warning ? 8.5 : 1, capUsd: 10, warning } } }));
  await page.route("**/api/sessions", (r) =>
    r.request().method() === "POST" ? r.fulfill({ status: 201, json: { session: session({ lastSeq: 0 }) } }) : r.fulfill({ json: { sessions: messages.length ? [session()] : [] } }),
  );
  await page.route(`**/api/sessions/${SESSION_ID}`, (r) => r.fulfill({ json: { session: session() } }));
  await page.route(`**/api/sessions/${SESSION_ID}/messages*`, (r) =>
    r.request().method() === "POST"
      ? r.fulfill({ status: 201, json: { message: message(3, { role: "user", content: r.request().postDataJSON().content, alias: "code-deep" }) } })
      : r.fulfill({ json: { messages } }),
  );
  await page.route(`**/api/sessions/${SESSION_ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${SESSION_ID}/replies`, (r) =>
    r.fulfill({ status: 202, json: { reply: { id: REPLY_ID, sessionId: SESSION_ID, alias: "code-deep", state: "running" } } }),
  );
  await page.route(`**/api/sessions/${SESSION_ID}/replies/${REPLY_ID}/events*`, (r) =>
    r.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: sse([
        { type: "routing", alias: "code-deep", model: "anthropic/claude-sonnet-5-5", routing: "fallback" },
        { type: "token", text: "Here's " },
        { type: "token", text: "**the answer**." },
        { type: "cost", inputTokens: 12, outputTokens: 5, costUsd: "0.001200", spend: { todayUsd: 1, capUsd: 10, warning: false } },
        { type: "done", message: FINISHED },
      ]),
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
  await page.evaluate(() => document.fonts.ready);
}

async function expectNoBlockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking).toEqual([]);
}

const pickAlias = async (page: Page, alias: string) => {
  await page.getByRole("button", { name: /^Alias:/ }).click();
  await page.getByRole("option", { name: new RegExp(`^${alias}`) }).click();
  await expect(page.getByRole("button", { name: `Alias: ${alias}. Change alias.` })).toBeVisible();
  await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(0);
};

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`${viewport.name}, ${theme}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test("a full conversation has no blocking violations", async ({ page }) => {
        await open(page, { theme, messages: EARLIER, warning: true });
        await expect(page.getByText("half a thou")).toBeVisible();
        await expect(page.getByText("$8.50 of $10.00 today")).toBeVisible();
        await expectNoBlockingViolations(page);
      });

      test("the alias picker has no blocking violations", async ({ page }) => {
        await open(page, { theme, messages: EARLIER });
        await page.getByRole("button", { name: /^Alias:/ }).click();
        await expect(page.getByRole("option", { name: /^frontier/ })).toBeVisible();
        await expectNoBlockingViolations(page);
      });

      test("the details of a reply have no blocking violations", async ({ page }) => {
        await open(page, { theme, messages: EARLIER });
        await page.getByRole("button", { name: /Answered by code-deep/ }).first().click();
        await expect(page.getByText("qwen3-coder:30b")).toBeVisible();
        await expectNoBlockingViolations(page);
      });
    });
  }
}

test.describe("laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("sends a message and shows the reply with its provenance", async ({ page }) => {
    await open(page);
    await pickAlias(page, "code-deep");
    await page.getByRole("textbox", { name: "Message" }).fill("A question");
    await page.keyboard.press("Enter");

    await expect(page.getByText("A question")).toBeVisible();
    await expect(page.getByText("the answer")).toHaveJSProperty("tagName", "STRONG");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("");
    await expect(page.getByText("Fallback", { exact: true })).toBeVisible();
  });

  test("shows the physical model on hover", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await page.getByRole("button", { name: /Answered by code-deep/ }).first().hover();
    await expect(page.getByText("qwen3-coder:30b")).toBeVisible();
  });

  test("works the alias picker by keyboard", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: /^Alias:/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Find an alias" }).or(page.getByRole("combobox", { name: "Find an alias" }))).toBeFocused();
    await page.keyboard.type("strongest");
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Alias: frontier. Change alias." })).toBeFocused();
  });

  test("offers Try again after a reply that was cut off", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await expect(page.getByText("Cut off")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("the answer")).toBeVisible();
  });

  test("switches conversation and starts a new one", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await expect(page.getByRole("combobox", { name: "Conversation" })).toContainText("Earlier conversation");
    await page.getByRole("button", { name: "New conversation" }).click();
    await expect(page.getByText("half a thou")).toHaveCount(0);
    await expect(page.getByText("Start a conversation")).toBeVisible();
    await page.getByRole("combobox", { name: "Conversation" }).click();
    await page.getByRole("option", { name: "Earlier conversation" }).click();
    await expect(page.getByText("half a thou")).toBeVisible();
  });

  test("uses Unicron's warning colours near the cap", async ({ page }) => {
    await open(page, { messages: EARLIER, warning: true });
    const badge = page.getByText("$8.50 of $10.00 today");
    const background = await badge.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(background).not.toBe("rgba(0, 0, 0, 0)");
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a tap shows the physical model, since nothing hovers on touch", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await page.getByRole("button", { name: /Answered by code-deep/ }).first().tap();
    await expect(page.getByText("qwen3-coder:30b")).toBeVisible();
  });

  test("a long code block scrolls inside itself, not the page", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await expect(page.locator("pre")).toBeVisible();
    const overflow = await page.evaluate(() => {
      const pre = document.querySelector("pre")!;
      return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, pre: pre.scrollWidth > pre.clientWidth };
    });
    expect(overflow.page).toBeLessThanOrEqual(0);
    expect(overflow.pre).toBe(true);
  });

  test("keeps a draft while switching tabs", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
    await page.getByRole("navigation", { name: "Slots" }).getByRole("button", { name: "Canvas" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Slots" }).getByRole("button", { name: "Conversation" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
  });

  test("the alias picker fits the screen", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: /^Alias:/ }).click();
    await expect(page.getByRole("option", { name: /^frontier/ })).toBeVisible();
    const box = await page.locator('[data-slot="popover-content"]').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(box!.y).toBeGreaterThanOrEqual(0);
  });
});
