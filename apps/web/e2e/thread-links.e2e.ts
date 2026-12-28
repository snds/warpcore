import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat } from "./support/found";

/**
 * A project's chat and its threads (coordination canvas, Inside one project): what a message started hangs under it,
 * what it came from stands over it, and each leads there. Against a stand-in for the API. Runs in CI, never on Windows.
 */
const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();
const PROJECT = { id: PROJECT_ID, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false };
const OWN = chat(1, "Harbour", "", { projectId: PROJECT_ID, kind: "project_chat" });
const MENUS = chat(2, "Shorter settings menus", "", { projectId: PROJECT_ID, kind: "conversation" });
const LINKS = chat(3, "Broken settings links", "", { projectId: PROJECT_ID, kind: "conversation" });
const message = (sessionId: string, seq: number, role: string, content: string, threads: object[] | null = null) => ({ id: `77777777-7777-4777-8777-${sessionId.slice(-4)}${String(seq).padStart(8, "0")}`, sessionId, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, sources: null, createdAt: NOW, threads });
const link = (to: { id: string; title: string | null }, way: string) => ({ id: to.id, title: to.title, way });

async function serve(page: Page) {
  const chats = [OWN, { ...MENUS, working: true, ask: "working" }, { ...LINKS, ask: "done" }].map(({ said: _said, ...row }) => row);
  const messages: Record<string, unknown[]> = {
    [OWN.id]: [
      message(OWN.id, 1, "user", "Settings menus are too tall on a phone. Also, some old settings links are broken."),
      message(OWN.id, 2, "assistant", "Those are two separate jobs, so each has its own thread.", [link(MENUS, "started"), link(LINKS, "started")]),
      message(OWN.id, 3, "assistant", "All four old links open the right page now.", [link(LINKS, "from")]),
    ],
    [LINKS.id]: [message(LINKS.id, 1, "user", "Some old settings links are broken. Find them and fix them.", [link(OWN, "from")]), message(LINKS.id, 2, "assistant", "All four old links open the right page now.")],
  };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats });
    if (path === "/projects") return json({ projects: [PROJECT] });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") return json({ tasks: [], available: true });
    const [, id, rest] = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path) ?? [];
    const found = chats.find((it) => it.id === id);
    if (found) {
      if (!rest) return json({ session: found });
      if (rest.startsWith("/messages")) return json({ messages: messages[found.id] ?? [] });
      if (rest === "/replies/active") return json({ reply: null });
      if (rest === "/docs") return json({ docs: [] });
      if (rest === "/tasks") return json({ tasks: [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
}

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`${size}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });
      test("each thread hangs off the message that started it, and its result comes back", async ({ page }, info) => {
        await serve(page);
        await page.goto(`/c/${OWN.id}`);
        const started = page.locator('[data-thread-links="started"]');
        await expect(started.getByRole("link", { name: "Shorter settings menus Working" })).toBeVisible();
        await expect(started.getByRole("link", { name: "Broken settings links Finished" })).toBeVisible();
        const back = page.locator('[data-thread-links="from"]').getByRole("link", { name: "Broken settings links" });
        await expect(back).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("chat.png") });
        await back.click();
        await expect(page).toHaveURL(new RegExp(LINKS.id));
        await expect(page.locator('[data-thread-links="from"]').getByRole("link", { name: "Harbour" })).toBeVisible();
        await page.screenshot({ path: info.outputPath("thread.png") });
      });
    });
  }
}
