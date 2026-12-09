import { expect, type Page } from "@playwright/test";

/**
 * The fake API behind Spend (`open`, which starts at /new): today's spend, its caps, and a chat to
 * spend in. Shared by spend.e2e.ts and the walkthroughs (walk-settings.e2e.ts).
 */

export const SESSION_ID = "11111111-1111-4111-8111-111111111111";
export const REPLY_ID = "22222222-2222-4222-8222-222222222222";
export const NOW = new Date(0).toISOString();
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export const ALIASES = [
  { alias: "general", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "strongest", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];

export const spendOf = (todayUsd: number, capUsd = 10) => {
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

export type Opened = { puts: unknown[] };

export async function open(page: Page, todayUsd: number): Promise<Opened> {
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
