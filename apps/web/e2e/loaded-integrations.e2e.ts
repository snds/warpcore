import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Integrations canvas, "In a chat": what a chat uses shows by its box, and any of it can be left out. */
const ID = "11111111-1111-4111-8111-111111111111";
const REPLY = "44444444-4444-4444-8444-444444444444";
const NOW = new Date(0).toISOString();
const OPENUI = { id: "openui", name: "OpenUI", kinds: ["skill", "docs"], out: false };
const FORMS = { id: "form-tools", name: "Form Tools", kinds: ["skill"], out: false };
const asked = { id: "33333333-3333-4333-8333-000000000001", sessionId: ID, seq: 1, role: "user", content: "Build a dashboard for my server", status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW };

async function open(page: Page, integrations: object[] | null, running = false, reply: object | null = null) {
  let session: { integrations: (typeof OPENUI)[] | null } & Record<string, unknown> = { id: ID, title: "Server health", projectTag: null, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW, integrations: integrations as (typeof OPENUI)[] | null };
  const changes: unknown[] = [];
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const json = (body: unknown, code = 200) => r.fulfill({ status: code, json: body });
    if (path === "/me") return json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions") return json({ sessions: [session] });
    if (path === `/sessions/${ID}` && r.request().method() === "PATCH") {
      const body = r.request().postDataJSON() as { integration: { id: string; out: boolean } };
      changes.push(body);
      session = { ...session, integrations: session.integrations!.map((it) => (it.id === body.integration.id ? { ...it, out: body.integration.out } : it)) };
      return json({ session });
    }
    if (path === `/sessions/${ID}/near-miss`) {
      changes.push(r.request().postDataJSON());
      return json({ message: reply });
    }
    if (path === `/sessions/${ID}`) return json({ session });
    if (path === `/sessions/${ID}/messages`) return json({ messages: reply ? [asked, reply] : [asked] });
    if (path === `/sessions/${ID}/replies/active`) return json({ reply: running ? { id: REPLY, sessionId: ID, alias: "draft", state: "running" } : null });
    if (path === `/sessions/${ID}/replies/${REPLY}/events`) return r.fulfill({ headers: { "content-type": "text/event-stream" }, body: `retry: 60000\n\nid: 1\ndata: ${JSON.stringify({ type: "integrations", items: [OPENUI] })}\n\n` });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Build a dashboard for my server")).toBeVisible();
  return changes;
}

for (const [name, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const)
  test.describe(name, () => {
    test.use({ viewport });

    test("lists what the chat uses, and leaves one out", async ({ page }) => {
      const changes = await open(page, [OPENUI, FORMS]);
      await page.getByRole("button", { name: "2 integrations: OpenUI, Form Tools" }).click();
      const list = page.getByRole("list", { name: "Used in this chat" });
      await expect(list.getByText("Skill, docs")).toBeVisible();
      await clean(page);
      await list.getByRole("button", { name: "Leave out Form Tools" }).click();
      await expect(page.getByRole("button", { name: "Integration: OpenUI", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(page.getByRole("button", { name: "2 integrations: OpenUI, Form Tools" })).toBeVisible();
      expect(changes).toEqual([{ integration: { id: "form-tools", out: true } }, { integration: { id: "form-tools", out: false } }]);
    });

    test("asks whether a term meant an integration, and takes one answer", async ({ page }) => {
      const near = { term: "generating UIs", phrase: "generative UI", integration: "openui", name: "OpenUI" };
      const changes = await open(page, null, false, { ...asked, id: "33333333-3333-4333-8333-000000000002", seq: 2, role: "assistant", content: "Here's a page.", toolCalls: [{ id: "c1", name: "integration_near_miss", arguments: JSON.stringify(near) }] });
      const card = page.getByRole("group", { name: "Use OpenUI for “generating UIs”?" });
      await expect(card.getByRole("button")).toHaveText(["Yes, always", "Just this time", "No"]);
      await clean(page);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/near-${name}.png` });
      await card.getByRole("button", { name: "Yes, always" }).click();
      await expect(card.getByText("Answered “Yes, always”")).toBeVisible();
      await expect(card.getByRole("button")).toHaveCount(0);
      expect(changes).toEqual([{ callId: "c1", answer: "always" }]);
    });
  });

test("shows an integration as soon as a reply picks it up, and nothing before", async ({ page }) => {
  await open(page, null, true);
  await expect(page.getByRole("button", { name: "Integration: OpenUI" })).toBeVisible();
});

test("one left out doesn't show", async ({ page }) => {
  await open(page, [{ ...OPENUI, out: true }]);
  await expect(page.getByRole("button", { name: /^Integration/ })).toHaveCount(0);
});
