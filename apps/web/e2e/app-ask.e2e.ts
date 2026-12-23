import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Connectors, Ask first: a reply waits in the chat until the person allows what it wants to do in another app. */
const ID = "11111111-1111-4111-8111-111111111111";
const REPLY = "44444444-4444-4444-8444-444444444444";
const NOW = new Date(0).toISOString();
const session = { id: ID, title: "Launch plan", projectTag: null, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW };
const asked = { id: "33333333-3333-4333-8333-000000000001", sessionId: ID, seq: 1, role: "user", content: "Make a page for the launch plan", status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW };
const EVENTS = [
  { type: "routing", alias: "draft", model: "ollama_chat/a", routing: "primary" },
  { type: "tool_call", call: { id: "call_1", name: "notion_create_pages", arguments: JSON.stringify({ title: "Launch plan", body: "Ship on Tuesday.\nTell everyone." }) } },
  { type: "ask", toolCallId: "call_1", app: "Notion", action: "Create pages" },
];

async function open(page: Page, status = 200) {
  const answers: unknown[] = [];
  const events: object[] = [...EVENTS];
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace("/api", "");
    const json = (body: unknown, code = 200) => r.fulfill({ status: code, json: body });
    if (path === "/me") return json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions") return json({ sessions: [session] });
    if (path === `/sessions/${ID}`) return json({ session });
    if (path === `/sessions/${ID}/messages`) return json({ messages: [asked] });
    if (path === `/sessions/${ID}/replies/active`) return json({ reply: { id: REPLY, sessionId: ID, alias: "draft", state: "running" } });
    if (path === `/sessions/${ID}/replies/${REPLY}/asks/call_1`) {
      answers.push(r.request().postDataJSON());
      if (status !== 200) return json({ error: { code: "not_found", message: "Not found." } }, status);
      events.push({ type: "ask_answered", toolCallId: "call_1", answer: "allowed" });
      return json({ ok: true });
    }
    if (path === `/sessions/${ID}/replies/${REPLY}/events`) {
      const after = Number(url.searchParams.get("after") ?? 0) || Number(r.request().headers()["last-event-id"] ?? 0);
      return r.fulfill({ headers: { "content-type": "text/event-stream" }, body: `retry: 200\n\n${events.map((e, i) => (i < after ? "" : `id: ${i + 1}\ndata: ${JSON.stringify(e)}\n\n`)).join("")}` });
    }
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Create pages in Notion?")).toBeVisible();
  return answers;
}

for (const [name, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const)
  test.describe(name, () => {
    test.use({ viewport });

    test("says what it would do and send, and goes on once allowed", async ({ page }) => {
      const answers = await open(page);
      await expect(page.getByText("waiting for you").first()).toBeVisible();
      await page.getByRole("button", { name: "What it sends" }).click();
      await expect(page.getByRole("list", { name: "What it sends" })).toContainText("title: Launch plan");
      await clean(page);
      await page.getByRole("button", { name: "Allow once" }).click();
      await expect(page.getByText("Create pages in Notion?")).toBeHidden();
      expect(answers).toEqual([{ allow: true }]);
    });
  });

test("says no, and says so when it's no longer waiting", async ({ page }) => {
  const answers = await open(page, 404);
  await page.getByRole("button", { name: "Don't allow" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "It's no longer waiting." })).toBeVisible();
  expect(answers).toEqual([{ allow: false }]);
});
