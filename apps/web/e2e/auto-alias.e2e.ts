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

/** Model is one menu in the composer, beside Send, in a new chat and in a chat alike (page review issue 4). */
const modelChip = (page: Page) => page.locator("[data-model-picker]");
const rows = (page: Page) => page.getByRole("list", { name: "Model" });
const pick = async (page: Page, name: string) => {
  await modelChip(page).click();
  await rows(page).getByRole("button", { name, exact: true }).click();
  await expect(rows(page)).toHaveCount(0);
};
const box = (page: Page) => page.getByRole("textbox", { name: "Message" });

test("starts on Auto, and says what it would pick as you type", async ({ page }) => {
  await open(page, "/new");
  await expect(modelChip(page)).toHaveText("Auto · General");
  await box(page).fill("Why does shell.tsx crash?");
  await expect(modelChip(page)).toHaveText("Auto · Coding");
  await box(page).fill("How do tides work?");
  await expect(modelChip(page)).toHaveText("Auto · General");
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
  await expect(modelChip(page)).toHaveText("Auto · Coding");
  await box(page).fill("Thanks. How do tides work?");
  await expect(modelChip(page)).toHaveText("Auto · Coding");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.replies).toEqual(["coding"]);
});

test("a conversation from before the rename keeps its place under the new name", async ({ page }) => {
  await open(page, `/c/${ID}`, [message(1, "user", "code-deep"), message(2, "assistant", "code-deep", "Answered")]);
  await expect(modelChip(page)).toHaveText("Auto · Coding");
  await expect(page.getByRole("button", { name: "Answered by Coding. Show details." })).toBeVisible();
});

test("one tap overrules it, and that's remembered", async ({ page }) => {
  const sent = await open(page, "/new");
  await pick(page, "Strongest");
  await expect(modelChip(page)).toHaveText("Strongest");
  await box(page).fill("Why does shell.tsx crash?");
  await expect(modelChip(page)).toHaveText("Strongest");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent.replies).toEqual(["strongest"]);

  await page.goto("/new");
  await expect(modelChip(page)).toHaveText("Strongest");
  await pick(page, "Auto");
  await expect(modelChip(page)).toHaveText("Auto · General");
});

test("a choice left over from the old names goes back to Auto", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("warpcore.alias", "frontier");
    localStorage.setItem("warpcore.aliasChoice", "retired");
  });
  await open(page, "/new");
  await expect(modelChip(page)).toHaveText("Auto · General");
});

test("Auto never starts on the billed model", async ({ page }) => {
  await open(page, "/new");
  await box(page).fill("The hardest problem you can imagine, with no code in it.");
  await expect(modelChip(page)).toHaveText(/^Auto/);
  await expect(modelChip(page)).not.toHaveText(/Strongest/);
});

test("the menu sits in the composer, beside Send, and lists every choice", async ({ page }) => {
  await open(page, "/new");
  const composer = page.locator('[data-slot="composer-trailing"]');
  await expect(composer.locator("[data-model-picker]")).toHaveText("Auto · General");
  await expect(modelChip(page)).toHaveAttribute("aria-haspopup", "dialog");
  await expect(page.getByRole("radio")).toHaveCount(0);

  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [...ALIASES, { alias: "vision", description: "Pictures", model: "ollama_chat/qwen3-vl:8b", fallback: "anthropic/claude-haiku-5-5" }] } }));
  await page.reload();
  await expect(modelChip(page)).toHaveText("Auto · General");
  await modelChip(page).click();
  await expect(rows(page).getByRole("button")).toHaveCount(5);
  await rows(page).getByRole("button", { name: "Vision" }).click();
  await expect(modelChip(page)).toHaveText("Vision");
});

test("Work is a toggle with the active look", async ({ page }) => {
  await open(page, "/new");
  const work = page.getByRole("button", { name: "Work", exact: true });
  await expect(work).toHaveAttribute("aria-pressed", "false");
  const fill = (el: Element) => getComputedStyle(el).backgroundColor;
  const off = await work.evaluate(fill);
  await work.click();
  await expect(work).toHaveAttribute("aria-pressed", "true");
  // Off the chip, so no hover wash sits on the look being compared.
  await page.mouse.move(0, 0);
  // On is the chosen chip's look: a fill the off chip doesn't have.
  await expect.poll(() => work.evaluate(fill)).not.toBe(off);
  // A work chat answers only from local models: Strongest leaves the choices.
  await modelChip(page).click();
  await expect(rows(page).getByRole("button", { name: "General", exact: true })).toBeVisible();
  await expect(rows(page).getByRole("button", { name: "Strongest", exact: true })).toHaveCount(0);
});

test("the picker, by keyboard", async ({ page }) => {
  await open(page, `/c/${ID}`, [message(1, "user", "general"), message(2, "assistant", "general", "Answered")]);
  await modelChip(page).focus();
  await page.keyboard.press("Enter");
  const rows = page.getByRole("list", { name: "Model" });
  // It opens on the chosen row.
  await expect(rows.getByRole("button", { name: "Auto" })).toBeFocused();
  await expect(rows.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowDown");
  await expect(rows.getByRole("button", { name: "General" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(rows.getByRole("button", { name: "Strongest" })).toBeFocused();
  await page.keyboard.press("c");
  await expect(rows.getByRole("button", { name: "Coding" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(0);
  await expect(modelChip(page)).toHaveText("Coding");
  await expect(modelChip(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(rows.getByRole("button", { name: "Coding" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(0);
  await expect(modelChip(page)).toBeFocused();
  await expect(modelChip(page)).toHaveText("Coding");
});

/**
 * What the picker says about fallbacks, before and after a provider is connected. From e2e/providers.e2e.ts, with the
 * stand-in it ran against: in this describe, open() is that file's, which serves the providers setting too.
 */
test.describe("with model providers", () => {
  const KEY = "sk-or-a-long-enough-test-key";

  type Provider = { id: string; label: string; keysUrl: string; connected: boolean; aliases: { alias: string; model: string }[] };

  const start = (): Provider[] => [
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
    const hidden: { id: string; label: string }[] = [];
    const answer = () => ({ providers, hidden, canEdit: true });
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
    await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
    await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
    await page.route("**/api/aliases", (r) => {
      const hosted = providers.filter((p) => p.connected).flatMap((p) => p.aliases.filter((a) => a.alias === "draft").map((a) => a.model));
      // Five choices with Auto, so the new chat's model chip opens the picker.
      return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted }, ...ALIASES.slice(1), { alias: "vision", description: "Pictures", model: "ollama_chat/qwen3-vl:8b", fallback: "anthropic/claude-haiku-5-5" }] } });
    });
    await page.route("**/api/providers", (r) => r.fulfill({ json: answer() }));
    await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: [], keysAllowed: true } }));
    await page.route(/\/api\/providers\/(openrouter|deepinfra)(\/key)?$/, async (r) => {
      const [, id, key] = /\/providers\/([a-z]+)(\/key)?$/.exec(r.request().url())!;
      const index = providers.findIndex((p) => p.id === id);
      const provider = providers[index]!;
      if (r.request().method() === "PUT") provider.connected = true;
      else if (key) provider.connected = false;
      else {
        providers.splice(index, 1);
        hidden.push({ id: provider.id, label: provider.label });
      }
      return r.fulfill({ json: answer() });
    });
    await page.goto("/new");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    return providers;
  }

  const settings = async (page: Page) => {
    await page.getByRole("button", { name: "Settings", exact: true }).first().click();
    await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Providers" }).click();
    await expect(page.getByRole("heading", { name: "Providers", exact: true })).toBeVisible();
  };
  const row = (page: Page, id: string) => page.locator(`[data-provider="${id}"]`);

  test("the picker stays plain words as providers change: where a fallback goes lives in Settings", async ({ page }) => {
    await open(page);
    await page.locator("[data-model-picker]").click();
    await expect(page.getByText("Everyday questions.", { exact: true })).toBeVisible();
    await expect(page.getByText(/claude-haiku-5-5/)).toHaveCount(0);
    await page.keyboard.press("Escape");

    await settings(page);
    const openrouter = row(page, "openrouter");
    // Connecting is in the provider's detail, at its own address (U-22).
    await openrouter.getByRole("button", { name: "Connect OpenRouter" }).click();
    const layer = page.getByRole("dialog", { name: "OpenRouter" });
    await layer.getByLabel("OpenRouter API key", { exact: true }).fill(KEY);
    await layer.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(openrouter.getByText("Connected", { exact: true })).toBeVisible();
    // Settings is a page now: Back past Providers and General is the chat again.
    await page.goBack();
    await page.goBack();

    await page.locator("[data-model-picker]").click();
    await expect(page.getByText("Everyday questions.", { exact: true })).toBeVisible();
    await expect(page.getByText(/qwen3\.6|claude-haiku-5-5/)).toHaveCount(0);
  });
});
