import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat } from "./support/found";

/**
 * One project asking another (coordination canvas, Asking and States): the draft, what's pressed, and what comes back,
 * in the thread, its project's chat, the other project's chat and Home. Against a stand-in for the API. Runs in CI, never on Windows.
 */
const HARBOUR = "33333333-3333-4333-8333-333333333333";
const PARTS = "44444444-4444-4444-8444-444444444444";
const ASK = "55555555-5555-4555-8555-555555555555";
const NOW = new Date().toISOString();
const project = (id: string, name: string, icon: string, swatch: number) => ({ id, name, folder: name.toLowerCase(), icon, swatch, unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false });
const PROJECTS = [project(HARBOUR, "Harbour", "folder", 8), project(PARTS, "Parts", "book", 4)];
const WORDS = "Can menus have a compact size? Ours are too tall on a phone, so the last two items are cut off.";
const QUESTION = { question: "Do any of your menus have two lines in a row?", choices: [{ label: "Yes" }, { label: "No, one line each" }], callId: "q1" };
type Row = Record<string, unknown> & { id: string };

async function serve(page: Page, start: Record<string, unknown> = {}) {
  const own = chat(1, "Harbour", "", { projectId: HARBOUR, kind: "project_chat" });
  const menus = chat(2, "Shorter settings menus", "", { projectId: HARBOUR, kind: "conversation" });
  const parts = chat(3, "Parts", "", { projectId: PARTS, kind: "project_chat" });
  const ask: Record<string, unknown> = { id: ASK, sessionId: menus.id, to: { id: PARTS, name: "Parts" }, words: WORDS, state: "draft", answer: null, chatId: null, question: null, via: [], updatedAt: NOW, ...start };
  const presses: { press: string; body: unknown }[] = [];
  const message = (sessionId: string, seq: number, role: string, content: string, threads: object[] | null = null) => ({ id: `77777777-7777-4777-8777-${sessionId.slice(-4)}${String(seq).padStart(8, "0")}`, sessionId, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, sources: null, createdAt: NOW, threads });
  const messages: Record<string, unknown[]> = {
    [own.id]: [
      message(own.id, 1, "user", "Settings menus are too tall on a phone."),
      message(own.id, 2, "assistant", "That has its own thread.", [{ id: menus.id, title: menus.title, way: "started" }]),
      message(own.id, 3, "assistant", "The menus come from Parts, so it has to make them shorter.", [{ id: menus.id, title: menus.title, way: "from" }]),
    ],
    [menus.id]: [
      message(menus.id, 1, "user", "Settings menus are too tall on a phone. Make them fit.", [{ id: own.id, title: own.title, way: "from" }]),
      message(menus.id, 2, "assistant", "The menus are cut off because Parts has only one size. I need a smaller one from there.", [{ id: ASK, title: "Parts", way: "asked" }]),
    ],
    [parts.id]: [message(parts.id, 1, "user", WORDS, [{ id: menus.id, title: menus.title, way: "from", project: "Harbour", ask: ASK }]), message(parts.id, 2, "assistant", "I’ll add a compact size.")],
  };
  const rows = (): Row[] => {
    const draft = ask.state === "draft";
    const open = draft || ["sent", "working", "needs_you"].includes(ask.state as string);
    return [own, { ...menus, asking: draft, ask: draft ? "needs_you" : open ? "working" : "done", permit: draft ? { askId: ASK, project: "Parts", words: ask.words } : null, waitingFor: open && !draft ? ["Parts"] : [] }, parts].map(({ said: _said, ...row }: Row) => row as Row);
  };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown, status = 200) => r.fulfill({ json: body, status });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : rows() });
    if (path === "/projects") return json({ projects: PROJECTS });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") return json({ tasks: [], available: true });
    const links = /^\/projects\/[0-9a-f-]{36}\/links(\/.*)?$/.exec(path);
    if (links) {
      if (r.request().method() === "PUT") presses.push({ press: "link", body: r.request().postDataJSON() });
      return json({ links: [{ project: { id: PARTS, name: "Parts" }, asks: "always", reads: false }] });
    }
    const [, press] = /^\/project-asks\/[0-9a-f-]{36}\/(.*)$/.exec(path) ?? [];
    if (press) {
      const body = r.request().postDataJSON() as { words?: string };
      presses.push({ press, body });
      Object.assign(ask, press === "allow" ? { state: "working", chatId: parts.id, words: body.words ?? ask.words } : press === "again" ? { state: "working", answer: null } : { state: press === "decline" ? "declined" : "taken_back" });
      return json({ ask });
    }
    const [, id = "", rest = ""] = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path) ?? [];
    const found = rows().find((it) => it.id === id);
    if (found) {
      if (!rest) return json({ session: found });
      if (rest === "/asks") return json({ asks: id === menus.id ? [ask] : [] });
      if (rest.startsWith("/messages")) return json({ messages: messages[id] ?? [] });
      if (rest === "/replies/active") return json({ reply: null });
      if (rest === "/docs") return json({ docs: [] });
      if (rest === "/tasks") return json({ tasks: [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  return { own: own.id, menus: menus.id, parts: parts.id, presses, set: (change: Record<string, unknown>) => Object.assign(ask, change) };
}
const card = (page: Page) => page.locator("[data-project-ask]");

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`${size}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test("goes when it's allowed, and shows what comes back", async ({ page }, info) => {
        const served = await serve(page);
        await page.goto(`/c/${served.menus}`);
        await expect(card(page).getByText("Ask Parts?")).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("1-draft.png") });
        await card(page).getByRole("button", { name: "Change the words" }).click();
        await card(page).getByRole("textbox").fill("Please add a compact menu size, 40 px a row.");
        await page.screenshot({ path: info.outputPath("2-editing.png") });
        await card(page).getByRole("button", { name: "Always, both ways" }).click();
        await expect(card(page).getByText("Working")).toBeVisible();
        expect(served.presses).toEqual([{ press: "allow", body: { always: true, words: "Please add a compact menu size, 40 px a row." } }]);
        await page.screenshot({ path: info.outputPath("3-working.png") });
        served.set({ state: "needs_you", question: { ...QUESTION, sessionId: served.parts } });
        await expect(card(page).getByRole("button", { name: "No, one line each" })).toBeVisible({ timeout: 9_000 });
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("4-needs-you.png") });
        served.set({ state: "answered", question: null, answer: "Menus now have a **compact** size, with 40 px rows. It's ready to use.", via: ["Tokens"] });
        await expect(card(page).getByText("Parts answered")).toBeVisible({ timeout: 9_000 });
        await expect(card(page).getByText("First from Tokens")).toBeVisible();
        await page.screenshot({ path: info.outputPath("5-answered.png") });
      });

      test("shows in both projects' chats and on Home", async ({ page }, info) => {
        const served = await serve(page);
        await page.goto(`/c/${served.own}`);
        await expect(card(page).getByRole("button", { name: "Allow once" })).toBeVisible();
        await page.screenshot({ path: info.outputPath("6-project-chat.png") });
        await card(page).getByRole("button", { name: "Allow once" }).click();
        await expect(card(page).getByRole("button", { name: "Take it back" })).toBeVisible();
        await expect(page.getByText("Waiting for Parts")).toBeVisible();
        await page.screenshot({ path: info.outputPath("7-project-chat-sent.png") });
        await page.goto(`/c/${served.parts}`);
        await expect(page.getByRole("group", { name: "Harbour asks" })).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("8-other-project.png") });
        served.set({ state: "draft" });
        await page.goto("/");
        await expect(page.getByText("Ask Parts?")).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.screenshot({ path: info.outputPath("9-home.png") });
      });

      test("what two projects may do is set in either one's settings", async ({ page }, info) => {
        const served = await serve(page);
        await page.goto(`/projects/${HARBOUR}/settings/links`);
        const asks = page.getByRole("combobox", { name: "Harbour and Parts ask each other" });
        await expect(asks).toHaveValue("always");
        await expectNoBlockingViolations(page);
        await asks.selectOption("Never");
        await page.getByRole("combobox", { name: "What Parts reads here" }).selectOption("Notes");
        await expect.poll(() => served.presses).toEqual([{ press: "link", body: { asks: "never" } }, { press: "link", body: { reads: true } }]);
        await page.screenshot({ path: info.outputPath("c-settings.png") });
      });

      test("says why it couldn't, and takes back and asks again", async ({ page }, info) => {
        const served = await serve(page, { state: "cant", answer: "Menus are being redrawn this week, so nothing can change in them.", chatId: "00000000-0000-4000-8000-000000000003" });
        await page.goto(`/c/${served.menus}`);
        await expect(card(page).getByText("Parts couldn’t do it")).toBeVisible();
        await page.screenshot({ path: info.outputPath("a-couldnt.png") });
        await card(page).getByRole("button", { name: "Ask again" }).click();
        await card(page).getByRole("button", { name: "Take it back" }).click();
        await expect(card(page).getByText("You took this back")).toBeVisible();
        await page.screenshot({ path: info.outputPath("b-taken-back.png") });
        expect(served.presses.map((it) => it.press)).toEqual(["again", "take-back"]);
      });
    });
  }
}

test("Home waits a moment, so a slip can be undone", async ({ page }) => {
  const served = await serve(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Allow once" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect.poll(() => served.presses, { timeout: 9_000 }).toEqual([{ press: "decline", body: {} }]);
});
