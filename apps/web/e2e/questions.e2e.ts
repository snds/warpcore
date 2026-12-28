import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat } from "./support/found";

/**
 * One question, wherever it shows (coordination canvas, Answers): in the thread that asked, in its project's chat and
 * on Home, answered once, with Something else always there. Against a stand-in for the API. Runs in CI, never on Windows.
 */
const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();
const PROJECT = { id: PROJECT_ID, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false };
const TWO = { question: "One old link points to a page that’s gone. Where should it go?", choices: [{ label: "Settings" }, { label: "Remove the link" }], recommended: "Settings" };
const FIVE = { ...TWO, choices: [{ label: "Settings", what: "Where most of the old page’s contents went" }, { label: "Appearance", what: "Closest match by name" }, { label: "Help", what: "Explains the change to people who follow it" }, { label: "Home", what: "Safe, but they have to look again" }, { label: "Remove the link", what: "The page that links to it loses a line" }] };
type Asked = { question: string; choices: { label: string; what?: string }[]; recommended?: string };
type Row = Record<string, unknown> & { id: string };

async function serve(page: Page, asked: Asked) {
  const own = chat(1, "Harbour", "", { projectId: PROJECT_ID, kind: "project_chat" });
  const links = chat(2, "Broken settings links", "", { projectId: PROJECT_ID, kind: "conversation" });
  const answers: { id: string; body: { callId: string; choice?: string; words?: string } }[] = [];
  let open = true;
  const message = (sessionId: string, seq: number, role: string, content: string, more: object = {}) => ({ id: `77777777-7777-4777-8777-${sessionId.slice(-4)}${String(seq).padStart(8, "0")}`, sessionId, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, sources: null, createdAt: NOW, ...more });
  const messages: Record<string, unknown[]> = {
    [own.id]: [
      message(own.id, 1, "user", "Some old settings links are broken."),
      message(own.id, 2, "assistant", "That has its own thread.", { threads: [{ id: links.id, title: links.title, way: "started" }] }),
      message(own.id, 3, "assistant", "Three of the four old links work again.", { threads: [{ id: links.id, title: links.title, way: "from" }] }),
    ],
    [links.id]: [
      message(links.id, 1, "user", "Some old settings links are broken. Find them and fix them.", { threads: [{ id: own.id, title: own.title, way: "from" }] }),
      message(links.id, 2, "assistant", "Three of the four old links work again.", { toolCalls: [{ id: "q1", name: "ask_person", arguments: JSON.stringify(asked) }] }),
    ],
  };
  const rows = (): Row[] => [own, { ...links, asking: open, ask: open ? "needs_you" : "working", question: open ? { ...asked, callId: "q1" } : null }].map(({ said: _said, ...row }: Row) => row as Row);
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown, status = 200) => r.fulfill({ json: body, status });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : rows() });
    if (path === "/projects") return json({ projects: [PROJECT] });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") return json({ tasks: [], available: true });
    const [, id = "", rest = ""] = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path) ?? [];
    const found = rows().find((it) => it.id === id);
    if (found) {
      if (!rest) return json({ session: found });
      if (rest === "/answers") {
        const body = r.request().postDataJSON() as (typeof answers)[number]["body"];
        if (!open) return json({ error: { code: "conflict", message: "That was already answered." } }, 409);
        open = false;
        answers.push({ id, body });
        const said = message(id, 3, "user", body.choice ?? body.words!, { answered: { callId: "q1", question: asked.question, how: body.choice ? "chose" : "said" } });
        messages[id]!.push(said);
        return json({ message: said, reply: null }, 201);
      }
      if (rest === "/turns/last") {
        open = true;
        return json({ message: messages[id]!.pop() });
      }
      if (rest.startsWith("/messages")) return json({ messages: messages[id] ?? [] });
      if (rest === "/replies/active") return json({ reply: null });
      if (rest === "/docs") return json({ docs: [] });
      if (rest === "/tasks") return json({ tasks: [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  return { own: own.id, links: links.id, answers, answerElsewhere: () => (open = false) };
}
const card = (page: Page) => page.locator("[data-question]");
const box = (page: Page) => page.locator('[data-slot="composer-field"]');

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`${size}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test("a thread's question is answered in its project's chat", async ({ page }, info) => {
        const served = await serve(page, TWO);
        await page.goto(`/c/${served.own}`);
        await expect(card(page).getByRole("button", { name: "Settings" })).toBeVisible();
        await expect(card(page).getByRole("button", { name: "Something else" })).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("project-chat.png") });
        await card(page).getByRole("button", { name: "Settings" }).click();
        await expect(page.getByText("You chose Settings")).toBeVisible();
        await expect(card(page)).toHaveCount(0);
        expect(served.answers).toEqual([{ id: served.links, body: { callId: "q1", choice: "Settings" } }]);
        await page.screenshot({ path: info.outputPath("project-chat-answered.png") });
      });

      test("three choices or more are a list, and Something else turns the box into the answer", async ({ page }, info) => {
        const served = await serve(page, FIVE);
        await page.goto(`/c/${served.links}`);
        await expect(card(page).getByRole("button", { name: /^Appearance/ })).toBeVisible();
        await expect(card(page).getByText("Recommended")).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("thread.png") });
        await card(page).getByRole("button", { name: "Something else" }).click();
        await expect(page.locator("[data-answering]")).toBeVisible();
        await expect(box(page)).toBeFocused();
        await box(page).fill("Send it to the new Help page");
        await page.screenshot({ path: info.outputPath("answering.png") });
        await page.getByRole("button", { name: "Send", exact: true }).click();
        await expect(page.getByText("You said: Send it to the new Help page")).toBeVisible();
        await expect(page.locator("[data-answering]")).toHaveCount(0);
        expect(served.answers).toEqual([{ id: served.links, body: { callId: "q1", words: "Send it to the new Help page" } }]);
        await page.screenshot({ path: info.outputPath("answered.png") });
        await page.getByRole("button", { name: "Change" }).click();
        await expect(card(page)).toBeVisible();
        await expect(box(page)).toHaveValue("Send it to the new Help page");
      });

      test("Home answers it without opening the chat", async ({ page }, info) => {
        const served = await serve(page, TWO);
        await page.goto("/");
        await card(page).getByRole("button", { name: "Something else" }).click();
        const field = card(page).getByRole("textbox");
        await expect(field).toBeFocused();
        await field.fill("The new Help page");
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("home.png") });
        await field.press("Enter");
        await expect(card(page).getByRole("button", { name: "Undo" })).toBeVisible();
        await expect(card(page)).toHaveCount(0, { timeout: 9_000 });
        expect(served.answers).toEqual([{ id: served.links, body: { callId: "q1", words: "The new Help page" } }]);
      });
    });
  }
}

test("typing marks the box as the answer, and × makes it a message again", async ({ page }) => {
  const served = await serve(page, TWO);
  await page.goto(`/c/${served.links}`);
  await expect(card(page)).toBeVisible();
  await expect(page.locator("[data-answering]")).toHaveCount(0);
  await box(page).fill("Why is it gone?");
  await expect(page.locator("[data-answering]")).toBeVisible();
  await page.locator("[data-answering]").getByRole("button").click();
  await expect(page.locator("[data-answering]")).toHaveCount(0);
  await expect(box(page)).toHaveValue("Why is it gone?");
});

test("one answered somewhere else first says so", async ({ page }) => {
  const served = await serve(page, TWO);
  await page.goto(`/c/${served.links}`);
  await expect(card(page)).toBeVisible();
  served.answerElsewhere();
  await card(page).getByRole("button", { name: "Remove the link" }).click();
  await expect(page.getByText("That was already answered.")).toBeVisible();
  expect(served.answers).toEqual([]);
});
