import { expect, test, type Page } from "@playwright/test";

/** Auto, from what the person sees: it picks once, says what it picked, and is one tap to change. */
const ID = "11111111-1111-4111-8111-111111111111";
const REPLY = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const session = { id: ID, title: "A conversation", projectTag: null, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW };

const ALIASES = [
  { alias: "general", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "coding", description: "Writing code", model: "ollama_chat/qwen3-coder:30b", fallback: "anthropic/claude-sonnet-5-5" },
  { alias: "strongest", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];

const message = (seq: number, role: string, alias: string, content = "Earlier") => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId: ID,
  seq,
  role,
  content,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias,
  model: "ollama_chat/a",
  routing: "primary",
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
});

async function open(page: Page, path: string, existing: object[] = []) {
  const sent: { messages: string[]; replies: string[] } = { messages: [], replies: [] };
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) =>
    r.request().method() === "POST" ? r.fulfill({ status: 201, json: { session } }) : r.fulfill({ json: { sessions: existing.length ? [session] : [] } }),
  );
  await page.route(`**/api/sessions/${ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${ID}/messages*`, (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { messages: existing } });
    const { content, alias } = r.request().postDataJSON() as { content: string; alias: string };
    sent.messages.push(alias);
    return r.fulfill({ status: 201, json: { message: message(9, "user", alias, content) } });
  });
  await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${ID}/replies`, (r) => {
    sent.replies.push((r.request().postDataJSON() as { alias: string }).alias);
    return r.fulfill({ status: 202, json: { reply: { id: REPLY, sessionId: ID, alias: "general", state: "running" } } });
  });
  await page.route(`**/api/sessions/${ID}/replies/${REPLY}/events*`, (r) =>
    r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: `id: 1\ndata: ${JSON.stringify({ type: "done", message: null })}\n\n` }),
  );
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return sent;
}

const picker = (page: Page) => page.getByRole("button", { name: /^Alias:/ });
const box = (page: Page) => page.getByRole("textbox", { name: "Message" });

test("starts on Auto, and says what it would pick as you type", async ({ page }) => {
  await open(page, "/new");
  await expect(picker(page)).toHaveText(/Auto · General/);
  await box(page).fill("Why does shell.tsx crash?");
  await expect(picker(page)).toHaveText(/Auto · Coding/);
  await box(page).fill("How do tides work?");
  await expect(picker(page)).toHaveText(/Auto · General/);
});

test("sends with the alias it picked", async ({ page }) => {
  const sent = await open(page, "/new");
  await box(page).fill("Why does shell.tsx crash?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.replies).toEqual(["coding"]);
  expect(sent.messages).toEqual(["coding"]);
});

test("decides once: a conversation keeps what it started with", async ({ page }) => {
  const sent = await open(page, `/c/${ID}`, [message(1, "user", "coding"), message(2, "assistant", "coding", "Answered")]);
  await expect(page.getByText("Answered")).toBeVisible();
  await expect(picker(page)).toHaveText(/Auto · Coding/);
  await box(page).fill("Thanks. How do tides work?");
  await expect(picker(page)).toHaveText(/Auto · Coding/);
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.replies).toEqual(["coding"]);
});

test("a conversation from before the rename keeps its place under the new name", async ({ page }) => {
  await open(page, `/c/${ID}`, [message(1, "user", "code-deep"), message(2, "assistant", "code-deep", "Answered")]);
  await expect(picker(page)).toHaveText(/Auto · Coding/);
  await expect(page.getByRole("button", { name: "Answered by Coding. Show details." })).toBeVisible();
});

test("one tap overrules it, and that's remembered", async ({ page }) => {
  const sent = await open(page, "/new");
  await picker(page).click();
  await page.getByRole("option", { name: /^Strongest/ }).click();
  await expect(picker(page)).toHaveText(/^Strongest/);
  await box(page).fill("Why does shell.tsx crash?");
  await expect(picker(page)).toHaveText(/^Strongest/);
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.replies).toEqual(["strongest"]);

  await page.goto("/new");
  await expect(picker(page)).toHaveText(/^Strongest/);
  await picker(page).click();
  await page.getByRole("option", { name: /^Auto/ }).click();
  await expect(picker(page)).toHaveText(/Auto · General/);
});

test("a choice left over from the old names goes back to Auto", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("warpcore.alias", "frontier");
    localStorage.setItem("warpcore.aliasChoice", "retired");
  });
  await open(page, "/new");
  await expect(picker(page)).toHaveText(/Auto · General/);
});

test("Auto never starts on the billed model", async ({ page }) => {
  await open(page, "/new");
  await box(page).fill("The hardest problem you can imagine, with no code in it.");
  await expect(picker(page)).not.toHaveText(/Strongest/);
});
