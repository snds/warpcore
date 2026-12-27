import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "./support/axe";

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
  { alias: "general", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "coding", description: "Harder coding problems", model: "ollama_chat/qwen3-coder:30b", fallback: "anthropic/claude-sonnet-5-5" },
  { alias: "strongest", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];

/** A task of the chat, as the server lists it: what the repository chip reads. */
const taskView = (over: Record<string, unknown>) => ({
  sessionTitle: "Earlier conversation",
  instructions: "Run the tests",
  plan: ["run the tests"],
  stopping: false,
  progress: null,
  stepsDone: 1,
  alias: "coding",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  spendCapUsd: 2,
  spentUsd: 0.2,
  repo: { remote: "https://github.com/snds/lockdown.git", baseRef: "main" },
  projectTag: null,
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: 60_000,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const sse = (events: object[]) => events.map((e, i) => `id: ${i + 1}\ndata: ${JSON.stringify(e)}\n\n`).join("");

const FINISHED = message(5, {
  content: "Here's **the answer**.",
  alias: "coding",
  model: "anthropic/claude-sonnet-5-5",
  routing: "fallback",
  inputTokens: 12,
  outputTokens: 5,
  costUsd: "0.001200",
});

const EARLIER = [
  message(1, { role: "user", content: "How do I write this?", alias: "coding" }),
  message(2, {
    content: `Like this:\n\n${LONG_CODE}\n\n- one\n- two\n\n[a link](https://example.com) and \`inline code\`\n\n| a | b |\n|---|---|\n| 1 | 2 |`,
    alias: "coding",
    model: "ollama_chat/qwen3-coder:30b",
    routing: "primary",
    inputTokens: 10,
    outputTokens: 20,
    costUsd: "0.000000",
  }),
  message(3, { role: "user", content: "And then?", alias: "general" }),
  message(4, { content: "half a thou", status: "interrupted", alias: "coding", model: "anthropic/claude-sonnet-5-5", routing: "fallback" }),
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
      ? r.fulfill({ status: 201, json: { message: message(3, { role: "user", content: r.request().postDataJSON().content, alias: "coding" }) } })
      : r.fulfill({ json: { messages } }),
  );
  await page.route(`**/api/sessions/${SESSION_ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${SESSION_ID}/replies`, (r) =>
    r.fulfill({ status: 202, json: { reply: { id: REPLY_ID, sessionId: SESSION_ID, alias: "coding", state: "running" } } }),
  );
  await page.route(`**/api/sessions/${SESSION_ID}/replies/${REPLY_ID}/events*`, (r) =>
    r.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: sse([
        { type: "routing", alias: "coding", model: "anthropic/claude-sonnet-5-5", routing: "fallback" },
        { type: "token", text: "Here's " },
        { type: "token", text: "**the answer**." },
        { type: "cost", inputTokens: 12, outputTokens: 5, costUsd: "0.001200", spend: { todayUsd: 1, capUsd: 10, warning: false } },
        { type: "done", message: FINISHED },
      ]),
    }),
  );
  // The bare address is Home: a chat with messages opens by its own address, an empty one as a new chat.
  await page.goto(messages.length ? `/c/${SESSION_ID}` : "/new");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
  await page.evaluate(() => document.fonts.ready);
}

async function expectNoBlockingViolations(page: Page) {
  // Measure the page at rest: a sheet still fading in reads as low contrast (support/axe.ts).
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking).toEqual([]);
}

/** In a new chat, who answers is a row of chips (four choices or fewer). */
/** The model menu sits in the composer, beside Send: a popover above it, or a sheet on a phone. */
const modelChip = (page: Page) => page.locator("[data-model-picker]");
const pickerRows = (page: Page) => page.getByRole("list", { name: "Model" });

const pickAlias = async (page: Page, alias: string) => {
  await modelChip(page).click();
  await pickerRows(page).getByRole("button", { name: alias, exact: true }).click();
  await expect(modelChip(page)).toHaveText(alias);
};

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`${viewport.name}, ${theme}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test("a full conversation has no blocking violations", async ({ page }) => {
        await open(page, { theme, messages: EARLIER, warning: true });
        await expect(page.getByText("half a thou")).toBeVisible();
        // Today's spend, near the cap: the full sidebar's foot, or on a phone the one strip (Warpcore U-04), at the top of a chat.
        // The tablet's sidebar is its rail, with no room for the words.
        if (viewport.width < 600) await expect(page.locator('[data-slot="accessory"]').getByText(/^Spend · \$8\.50/)).toBeVisible();
        else if (viewport.width >= 1100) await expect(page.locator('[data-slot="sidebar-foot-status"]')).toHaveText("Near today's cap of $10.00");
        await expectNoBlockingViolations(page);
      });

      test("the model picker has no blocking violations", async ({ page }) => {
        await open(page, { theme, messages: EARLIER });
        // By keys: a pointer left resting on the chip draws Unicron's hover wash under it, which on stone puts its
        // label at 3.9:1 (a Unicron gap, in the B3 hand-off), on every chip and not only this one.
        if (viewport.width < 600) {
          // A phone's chat has no chips row: Model is a row of the head's Chat sheet (Warpcore U-07).
          await page.getByRole("button", { name: /Chat menu$/ }).click();
          await page.locator('[data-chat-sheet] [data-row="who-answers"]').getByRole("button").focus();
        } else await modelChip(page).focus();
        await page.keyboard.press("Enter");
        await expect(pickerRows(page).getByRole("button", { name: "Strongest" })).toBeVisible();
        // On a phone the Chat sheet fades out as the picker comes in: axe reads its half-faded words as low contrast.
        await expect(page.locator("[data-chat-sheet]")).toHaveCount(0);
        await expectNoBlockingViolations(page);
      });

      test("a new chat and its chips have no blocking violations", async ({ page }) => {
        await open(page, { theme });
        await expect(modelChip(page)).toBeEnabled();
        await expect(page.getByText("What's next?")).toBeVisible();
        await expectNoBlockingViolations(page);
      });

      test("the details of a reply have no blocking violations", async ({ page }) => {
        await open(page, { theme, messages: EARLIER });
        await page.getByRole("button", { name: /Answered by Coding/ }).first().click();
        await expect(page.getByText("qwen3-coder:30b")).toBeVisible();
        await expectNoBlockingViolations(page);
      });
    });
  }
}

test.describe("laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("words selected in a message are what Reply quotes (TH.8)", async ({ page }) => {
    await open(page, { messages: EARLIER });
    const answer = page.locator('[data-slot="chat-message"]').filter({ hasText: "half a thou" });
    // Select "half" alone.
    await answer.getByText("half a thou").evaluate((el) => {
      const text = el.firstChild!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 4);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await answer.hover();
    await answer.getByRole("button", { name: "Reply" }).click();
    const quote = page.locator("[data-reply-quote]");
    await expect(quote).toContainText("half");
    await expect(quote).not.toContainText("a thou");
  });

  test("a chat read up to an earlier message opens with a New line above what came since (TH.9)", async ({ page }) => {
    await page.addInitScript((id) => localStorage.setItem("warpcore.read", JSON.stringify({ [id]: 1 })), SESSION_ID);
    await open(page, { messages: EARLIER });
    const divider = page.locator("[data-new-divider]");
    await expect(divider).toHaveCount(1);
    await expect(divider).toHaveAccessibleName("New messages");
    // It sits right above the first message this device hadn't shown.
    await expect(page.locator("[data-new-divider] + [data-slot=\"chat-message\"]")).toContainText("Like this:");
    // Sending reads it all: the line goes.
    await page.getByRole("textbox", { name: "Message" }).fill("Thanks");
    await page.keyboard.press("Enter");
    await expect(divider).toHaveCount(0);
  });

  test("a reply at work says what its tool is doing, with its time, and folds the steps it finished (TH.9)", async ({ page }) => {
    await open(page, { messages: EARLIER });
    let served = 0;
    await page.route(`**/api/sessions/${SESSION_ID}/replies/${REPLY_ID}/events*`, (r) => {
      // Once: a step done and one still running. A reconnect waits, so the reply stays live.
      if (served++ > 0) return new Promise<void>(() => {});
      return r.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sse([
          { type: "routing", alias: "coding", model: "anthropic/claude-sonnet-5-5", routing: "primary" },
          { type: "tool_call", call: { id: "c1", name: "set_reminder", arguments: "{}" } },
          { type: "tool_result", toolCallId: "c1", content: "ok" },
          { type: "tool_call", call: { id: "c2", name: "web_search", arguments: "{}" } },
        ]),
      });
    });
    await page.getByRole("textbox", { name: "Message" }).fill("Remind me, then look it up");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Searching the web · \d:\d\d/)).toBeVisible();
    const folded = page.locator("[data-reply-steps]");
    const line = folded.getByRole("button", { name: /^1 step · \d:\d\d$/ });
    await expect(line).toBeVisible();
    await line.click();
    await expect(folded.getByRole("list", { name: "Steps" })).toContainText(/Setting a reminder · \d:\d\d/);
  });

  test("Reply quotes a message over the composer, × takes it back, and the quote goes as a link with what's sent (TH.8)", async ({ page }) => {
    const sent: { content: string; replyTo?: { id?: string; excerpt: string } }[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url().endsWith(`/api/sessions/${SESSION_ID}/messages`)) sent.push(req.postDataJSON());
    });
    await open(page, { messages: EARLIER });
    const answer = page.locator('[data-slot="chat-message"]').filter({ hasText: "half a thou" });
    await answer.hover();
    await answer.getByRole("button", { name: "Reply" }).click();
    const quote = page.locator("[data-reply-quote]");
    // Inside the message box, over the field; who it answers is its name.
    await expect(page.locator('[data-slot="composer-box"] [data-reply-quote]')).toHaveCount(1);
    await expect(quote).toHaveAccessibleName(/^Replying to /);
    await expect(quote).toContainText("half a thou");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
    await quote.getByRole("button", { name: "Cancel reply" }).click();
    await expect(quote).toHaveCount(0);

    await answer.getByRole("button", { name: "Reply" }).click();
    await page.getByRole("textbox", { name: "Message" }).fill("Finish it");
    await page.keyboard.press("Enter");
    await expect.poll(() => sent.length).toBe(1);
    // The words are the person's own; the quote rides beside them as a link to what it answers.
    expect(sent[0]!.content).toBe("Finish it");
    expect(sent[0]!.replyTo?.excerpt).toContain("half a thou");
    await expect(quote).toHaveCount(0);
  });

  test("a sent reply shows its quote as a quote over the words, not as Markdown (TH.8)", async ({ page }) => {
    await open(page, { messages: [...EARLIER, message(5, { role: "user", content: "> half a thou\n\nFinish it", alias: "coding" })] });
    const mine = page.locator('[data-slot="chat-message"]').filter({ hasText: "Finish it" });
    await expect(mine.locator("[data-sent-quote]")).toHaveText("half a thou");
    await expect(mine).not.toContainText(">");
  });

  test("sends a message and shows the reply with its provenance", async ({ page }) => {
    await open(page);
    await pickAlias(page, "Coding");
    await page.getByRole("textbox", { name: "Message" }).fill("A question");
    await page.keyboard.press("Enter");

    await expect(page.getByText("A question")).toBeVisible();
    await expect(page.getByText("the answer")).toHaveJSProperty("tagName", "STRONG");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("");
    // The one quiet note a reply carries: the fallback answered (page review issue 5).
    await expect(page.locator('[data-slot="chat-message-meta"]').last()).toHaveText(/(answered as a fallback|Answered by the fallback)$/);
  });

  test("shows the physical model on hover", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await page.getByRole("button", { name: /Answered by Coding/ }).first().hover();
    await expect(page.getByText("qwen3-coder:30b")).toBeVisible();
  });

  test("the picker shows each alias's model, spend and fallbacks, and the chosen row", async ({ page }) => {
    await open(page, { messages: EARLIER });
    // Today's spend by alias, read again when the page comes back into view.
    await page.route("**/api/spend", (r) =>
      r.fulfill({ json: { spend: { todayUsd: 1, capUsd: 10, warning: false, aliases: [{ alias: "strongest", todayUsd: 0.42, capUsd: 10, state: "ok" }] } } }),
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    // Auto decided once: the chat's last message went to General.
    await expect(modelChip(page)).toHaveText("Auto · General");
    await modelChip(page).click();
    const popover = page.locator('[data-slot="popover-content"]');
    await expect(popover.getByText("Model", { exact: true })).toBeVisible();
    await expect(popover.getByText("Coding for code, files or errors. General otherwise.")).toBeVisible();
    // Plain names and one line each: model IDs and prices stay in Settings › Providers (page review, 2026-11-28).
    await expect(popover.getByText("Everyday questions and first drafts.", { exact: true })).toBeVisible();
    await expect(popover.getByText(/claude-opus-5-5|\$0\.42/)).toHaveCount(0);
    // Above the chip, 420 at most, and the one row chosen. Measured once it has finished sliding in.
    await popover.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const anchor = (await modelChip(page).boundingBox())!;
    const box = (await popover.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(anchor.y);
    await expect(pickerRows(page).locator('[aria-current="true"]')).toHaveText("Auto");
    await expect(pickerRows(page).getByRole("button", { name: "Auto" })).toBeFocused();
    // The chosen row carries a check mark, said with the row, not the word "Selected" (page review, model picker).
    await pickerRows(page).getByRole("button", { name: "Strongest" }).click();
    await expect(modelChip(page)).toHaveText("Strongest");
    await expect(modelChip(page)).toHaveAttribute("aria-expanded", "false");
  });

  test("the repository chip names the chat's newest task and opens the context panel on Envs", async ({ page }) => {
    const task = {
      id: "44444444-4444-4444-8444-444444444444",
      sessionId: SESSION_ID,
      title: "Run the tests",
      state: "done",
    };
    await page.route(/\/api\/tasks\?sessionId=/, (r) => r.fulfill({ json: { tasks: [taskView(task)], available: true } }));
    await open(page, { messages: EARLIER });
    const repo = page.getByRole("button", { name: "snds/lockdown · main" });
    await expect(repo).toBeVisible();
    await expect(repo).not.toHaveAttribute("aria-pressed", /.*/);
    await repo.click();
    await expect(page.locator('[data-slot="context-panel"]')).toHaveAttribute("data-state", "open");
    await expect(page.getByRole("tab", { name: /^Envs/ })).toHaveAttribute("aria-selected", "true");
  });

  test("a reply carries no label; where its words went is in its details", async ({ page }) => {
    await open(page, { messages: [...EARLIER, message(5, { role: "user", content: "One more", alias: "strongest" }), message(6, { content: "From the cloud.", alias: "strongest", model: "anthropic/claude-opus-5-5", routing: "primary", inputTokens: 1204, outputTokens: 380, costUsd: "0.041000" })] });
    // Page review issue 5: no alias, time or `cloud` over a reply; only a fallback gets a quiet note.
    const last = page.locator('[data-slot="chat-message"][data-role="agent"]').last();
    await expect(last.locator('[data-slot="chat-message-meta"]')).toHaveCount(0);
    // The details button opens the reply's details: model, route, tokens with thousands, cost.
    await page.getByRole("button", { name: "Answered by Strongest. Show details." }).click();
    const details = page.locator('[data-slot="popover-content"]');
    await expect(details).toContainText("claude-opus-5-5");
    await expect(details).toContainText("Cloud");
    await expect(details).toContainText("1,204 in, 380 out");
    await expect(details).toContainText("$0.04");
  });

  test("code and tables scroll inside themselves, take focus, and code copies", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, { messages: EARLIER });
    const code = page.getByRole("group", { name: "ts", exact: true });
    await expect(code).toHaveAttribute("tabindex", "0");
    expect(await code.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.getByRole("button", { name: "Copy code" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("long_name_");
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("offers Continue after a reply that was cut off", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await expect(page.locator('[data-slot="chat-message-end"]')).toHaveText("cut off");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("the answer")).toBeVisible();
  });

  test("switches conversation and starts a new one", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await expect(page.getByRole("heading", { name: "Earlier conversation" })).toBeVisible();
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.getByText("half a thou")).toHaveCount(0);
    await expect(page.getByText("What's next?")).toBeVisible();
    await page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: /Earlier conversation/ }).click();
    await expect(page.getByText("half a thou")).toBeVisible();
  });

  test("the chat's name is said once, in the title row, and is its menu: rename, pin, delete", async ({ page }) => {
    await open(page, { messages: EARLIER });
    const name = page.getByRole("button", { name: "Earlier conversation, menu" });
    await expect(name).toBeVisible();
    // Not again as a drawn heading or an overline under it (page review, 2026-11-28).
    // The page's h1 stays for a screen reader, visually hidden.
    await expect(page.getByRole("heading", { level: 1, name: "Earlier conversation" })).toHaveClass(/\bsr-only\b/);
    await expect(page.getByText(/^Chat · /)).toHaveCount(0);
    await name.click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Rename", "Pin", "Delete"]);
    await menu.getByRole("menuitem", { name: "Rename" }).click();
    await expect(page.getByRole("dialog", { name: /Rename/ })).toBeVisible();
  });

  test("uses Unicron's warning mark near the cap", async ({ page }) => {
    await open(page, { messages: EARLIER, warning: true });
    // Near the cap the sidebar foot's status line says so, with Unicron's warning mark in the line's own ink:
    // nothing here is coloured by hand. It says it in words too (Warpcore 2).
    const status = page.locator('[data-slot="sidebar-foot-status"]');
    await expect(status).toHaveText("Near today's cap of $10.00");
    const mark = status.locator('[data-icon-name="warning--alt"]');
    await expect(mark).toBeVisible();
    const ink = (el: Element) => getComputedStyle(el).color;
    expect(await mark.evaluate(ink)).toBe(await status.evaluate(ink));
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a long reply quote stays inside the message box, its × in reach", async ({ page }) => {
    const long = message(4, { content: "word ".repeat(120).trim(), alias: "coding" });
    await open(page, { messages: [...EARLIER.slice(0, 3), long] });
    const answer = page.locator('[data-slot="chat-message"]').filter({ hasText: "word word" });
    await answer.getByRole("button", { name: "Reply" }).click({ force: true });
    const box = (await page.locator('[data-slot="composer-box"]').boundingBox())!;
    const quote = (await page.locator("[data-reply-quote]").boundingBox())!;
    const cancel = (await page.getByRole("button", { name: "Cancel reply" }).boundingBox())!;
    expect(quote.x + quote.width).toBeLessThanOrEqual(box.x + box.width);
    expect(cancel.x + cancel.width).toBeLessThanOrEqual(box.x + box.width);
  });

  test("a tap shows the physical model, since nothing hovers on touch", async ({ page }) => {
    await open(page, { messages: EARLIER });
    await page.getByRole("button", { name: /Answered by Coding/ }).first().tap();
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

  test("the model picker is the drawn sheet, and a new chat has no picker to open", async ({ page }) => {
    await open(page, { messages: EARLIER });
    // From the head's Chat sheet: a phone's chat has no chips row (Warpcore U-07).
    await page.getByRole("button", { name: /Chat menu$/ }).tap();
    await page.locator('[data-chat-sheet] [data-row="who-answers"]').getByRole("button").tap();
    const sheet = page.getByRole("dialog", { name: "Model" });
    await expect(sheet.getByText("Model", { exact: true })).toBeVisible();
    await expect(pickerRows(page).getByRole("button", { name: "Strongest" })).toBeVisible();
    // Once it has slid in.
    await expect(async () => {
      const box = (await sheet.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.y + box.height).toBeLessThanOrEqual(844);
    }).toPass();
    // No chips row in a phone's chat: the bottom keeps two bars.
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-slot="composer-chips"]')).toHaveCount(0);
  });
});

/**
 * The composer's note when no model is connected. From e2e/providers.e2e.ts, with the stand-in it ran against: in
 * this describe, open() is that file's, which serves the providers setting too.
 */
test.describe("with model providers", () => {
  const start = () => [
    {
      id: "openrouter",
      label: "OpenRouter",
      keysUrl: "https://openrouter.ai/keys",
      connected: false,
      aliases: [
        { alias: "draft", model: "openrouter/qwen/qwen3.6-35b-a3b" },
        { alias: "reason", model: "openrouter/qwen/qwen3.6-35b-a3b" },
        { alias: "code-fast", model: "openrouter/qwen/qwen3-coder-30b-a3b-instruct" },
      ],
    },
    { id: "deepinfra", label: "DeepInfra", keysUrl: "https://deepinfra.com/dash/api_keys", connected: false, aliases: [{ alias: "draft", model: "deepinfra/Qwen/Qwen3.6-35B-A3B" }] },
  ];

  async function open(page: Page, providers = start()) {
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
    await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
    await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
    await page.route("**/api/aliases", (r) => {
      const hosted = providers.filter((p) => p.connected).flatMap((p) => p.aliases.filter((a) => a.alias === "draft").map((a) => a.model));
      return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted }] } });
    });
    await page.route("**/api/providers", (r) => r.fulfill({ json: { providers, hidden: [], canEdit: true } }));
    await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: [], keysAllowed: true } }));
    await page.goto("/new");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    return providers;
  }

  test("with no models, Send is off and its line's Connect opens Settings at Models", async ({ page }) => {
    // The first run's step was put away on this device (Warpcore U-26), so the chat opens with its note.
    await page.addInitScript(() => localStorage.setItem("warpcore.firstRun", "not-now"));
    await open(page);
    // Registered after `open`, so it wins over its aliases.
    await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
    await page.reload();
    // In place of the new chat's words, for an owner: Connect a model.
    await expect(page.getByText("Providers · 0 connected")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Connect a model", exact: true })).toBeVisible();
    await expect(page.getByText("Your desktop's, or a provider's. Nothing answers until one is connected.")).toBeVisible();
    const reason = page.locator('[data-slot="composer-reason"]');
    await expect(reason).toContainText("Connect a model to send.");
    const send = page.getByRole("button", { name: "Send" });
    await expect(send).toHaveAccessibleDescription(/Connect a model to send\./);
    await page.getByRole("textbox", { name: "Message" }).fill("Anyone there?");
    await expect(send).toBeDisabled();
    await expectNoBlockingViolations(page);
    // One Connect on the screen (Warpcore 15): the empty state's. The reason above the box is a line.
    await expect(reason.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Connect" })).toHaveCount(1);
    await page.getByRole("button", { name: "Connect" }).click();
    const heading = page.getByRole("heading", { name: "Providers", exact: true });
    await expect(heading).toBeInViewport();
    await expect(heading).toBeFocused();
  });
});

/**
 * Spend caps (inf-06, dec-02) as a conversation shows them. From e2e/spend.e2e.ts, with the stand-in it ran against:
 * in this describe, open() is that file's.
 */
test.describe("in a conversation", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const SPEND_ALIASES = [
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

  async function open(page: Page, todayUsd: number, options: { replyFails?: boolean } = {}) {
    let caps = { dailyUsd: 10, taskUsd: 2 };
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
    await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: SPEND_ALIASES } }));
    await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: spendOf(todayUsd, caps.dailyUsd) } }));
    await page.route("**/api/spend/caps", (r) => {
      if (r.request().method() === "PUT") caps = r.request().postDataJSON() as typeof caps;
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
  }

  test("near the cap, the sidebar's foot warns, and its account row says what today cost", async ({ page }) => {
    await open(page, 8.5);
    await expect(page.locator('[data-slot="sidebar-foot-status"] [data-icon-name="warning--alt"]')).toBeVisible();
    const account = page.locator('[data-slot="sidebar-foot"] a');
    await expect(account).toContainText("$8.50 today");
    // The row is the person's own, so it opens Profile; the notice and Settings open Spend.
    await account.click();
    await expect(page).toHaveURL("/settings/profile");
    await page.goto("/spend");
    await expect(page.getByRole("heading", { name: "Spend", exact: true })).toBeVisible();
    await expect(page.locator("#settings-spend")).toBeInViewport();
    await expect(page.getByText("Near cap", { exact: true })).toBeVisible();
  });

  test("paused, it says so in a word, and a refused reply says why", async ({ page }) => {
    await open(page, 10, { replyFails: true });
    await expect(page.locator('[data-slot="sidebar-foot-status"]')).toHaveText("Paid models paused");
    await page.getByRole("textbox", { name: "Message" }).fill("Hi");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Paused: today's spend cap is reached. It resets at midnight UTC.")).toBeVisible();
    await expectNoBlockingViolations(page);
  });
});
