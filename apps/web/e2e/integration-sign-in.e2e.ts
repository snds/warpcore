import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Integrations canvas, "Signing in": partway through a chat, a part that needs an account asks there. */
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const URL_AT = "https://mcp.motion.example/mcp";
const message = (seq: number, role: string, content: string, more: object = {}) => ({ id: `33333333-3333-4333-8333-00000000000${seq}`, sessionId: ID, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW, ...more });
const ask = { id: "c1", name: "sign_in_to_integration", arguments: JSON.stringify({ integration: "motion-lab", name: "Motion Lab", why: "Exporting a video needs an account" }) };
const part = { id: "app", kind: "connection", name: "Motion Lab", url: URL_AT, on: true, group: "sends", allowed: "ask-first", paused: false, licence: "MIT" };
const motion = { id: "motion-lab", name: "Motion Lab", added: "2026-12-27", on: true, projects: "all", chats: true, review: "off", permissions: { reads: "always", changes: "ask-first", runs: "ask-first", sends: "ask-first" }, parts: [part] };
const account = { id: "55555555-5555-4555-8555-555555555555", url: URL_AT, name: "Motion Lab", listed: false, addedAt: NOW, state: "connected", enabled: true, changedAt: NOW, rules: { read: "always", change: "ask", delete: "never" }, abilities: [] };

async function open(page: Page, accounts: object[]) {
  const said = [message(1, "user", "Animate the loading screen and export it as a video."), message(2, "assistant", "The animation is ready to preview. Next is the video.", { toolCalls: [ask] })];
  const session = { id: ID, title: "Loading screen", projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW, integrations: null };
  const sent: { signIns: unknown[]; answers: unknown[] } = { signIns: [], answers: [] };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const post = r.request().method() === "POST";
    const json = (body: unknown, code = 200) => r.fulfill({ status: code, json: body });
    if (path === "/me") return json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions") return json({ sessions: [session] });
    if (path === "/integrations") return json({ available: true, integrations: [motion] });
    if (path === "/connectors/apps" && post) {
      sent.signIns.push(r.request().postDataJSON());
      accounts = [account];
      return json({ app: account });
    }
    if (path === "/connectors/apps") return json({ available: true, apps: accounts });
    if (path === `/sessions/${ID}`) return json({ session });
    if (path === `/sessions/${ID}/messages`) return json({ messages: said });
    if (path === `/sessions/${ID}/replies/active`) return json({ reply: null });
    if (path === `/sessions/${ID}/answers`) {
      const body = r.request().postDataJSON() as { choice: string };
      sent.answers.push(body);
      const answer = message(3, "user", body.choice, { answered: { callId: "c1", question: "Sign in to Motion Lab?", how: "chose" } });
      said.push(answer);
      return json({ message: answer, reply: null }, 201);
    }
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("The animation is ready to preview.")).toBeVisible();
  return sent;
}

for (const [name, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const)
  test.describe(name, () => {
    test.use({ viewport });

    test("asks to sign in, then the chat goes on by itself", async ({ page }) => {
      const sent = await open(page, []);
      const card = page.getByRole("group", { name: "Sign in to Motion Lab?" });
      await expect(card.getByRole("button")).toHaveText(["Sign in", "Not now"]);
      await expect(card.getByText("Exporting a video needs an account")).toBeVisible();
      await clean(page);
      await card.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
      expect(sent).toEqual({ signIns: [{ url: URL_AT, integration: "motion-lab", chat: ID }], answers: [{ callId: "c1", choice: "Signed in" }] });
    });
  });

test("Not now goes on without it", async ({ page }) => {
  const sent = await open(page, []);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText("You chose Not now")).toBeVisible();
  expect(sent).toEqual({ signIns: [], answers: [{ callId: "c1", choice: "Not now" }] });
});

test("one signed in to somewhere else goes on without asking", async ({ page }) => {
  const sent = await open(page, [account]);
  await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
  expect(sent.answers).toEqual([{ callId: "c1", choice: "Signed in" }]);
});
