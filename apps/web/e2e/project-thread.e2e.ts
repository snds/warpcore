import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task } from "./support/found";

/**
 * A project to a thread and back (navigation canvas; Sean, 2027-01-01): on a desktop a thread opens in the panel beside
 * the project's chat, and Back is its list. With no room for both, the thread has the screen. Against a stand-in for
 * the API. Runs in CI, never on Windows.
 */
const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();
const PROJECT = { id: PROJECT_ID, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false };
const OWN = chat(1, "Harbour", "", { projectId: PROJECT_ID, kind: "project_chat", lastSeq: 2 });
const LOGIN = chat(2, "Move the login to passkeys", "", { projectId: PROJECT_ID, kind: "conversation", lastSeq: 2 });
const MENUS = chat(3, "Shorter settings menus", "", { projectId: PROJECT_ID, kind: "conversation", lastSeq: 2 });
const WORK = task(1, LOGIN, "Move the login to passkeys", "Move the login", { state: "working", projectId: PROJECT_ID, updatedAt: NOW });
const message = (sessionId: string, seq: number, role: string, content: string, threads: object[] | null = null) => ({ id: `77777777-7777-4777-8777-${sessionId.slice(-4)}${String(seq).padStart(8, "0")}`, sessionId, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, sources: null, createdAt: NOW, threads });
const started = (to: { id: string; title: string | null }) => ({ id: to.id, title: to.title, way: "started" });

async function serve(page: Page, sent: { to: string; content: string }[] = []) {
  const rows = [OWN, LOGIN, MENUS].map(({ said: _said, ...row }) => row);
  const gone = new Set<string>();
  const messages: Record<string, unknown[]> = {
    [OWN.id]: [message(OWN.id, 1, "user", "Passkeys, please. And the settings menus are too tall."), message(OWN.id, 2, "assistant", "Those are two jobs, so each has its own thread.", [started(LOGIN), started(MENUS)])],
    [LOGIN.id]: [message(LOGIN.id, 1, "user", "Move the login to passkeys."), message(LOGIN.id, 2, "assistant", "The old login stays on until each account has moved.")],
    [MENUS.id]: [message(MENUS.id, 1, "user", "Make the settings menus shorter."), message(MENUS.id, 2, "assistant", "They fit on a phone now.")],
  };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    const chats = rows.filter((it) => !gone.has(it.id));
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats });
    if (path === "/projects") return json({ projects: [PROJECT] });
    if (path === `/projects/${PROJECT_ID}/made`) return json({ items: [] });
    if (path === "/pulls") return json({ pulls: [] });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") {
      const state = url.searchParams.get("state");
      const of = url.searchParams.get("sessionId");
      return json({ tasks: [WORK].filter((t) => (!state || t.state === state) && (!of || t.sessionId === of)), available: true });
    }
    const [, id, rest] = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path) ?? [];
    const found = chats.find((it) => it.id === id);
    if (found) {
      if (!rest && r.request().method() === "DELETE") {
        gone.add(found.id);
        return r.fulfill({ status: 204 });
      }
      if (!rest) return json({ session: found });
      if (rest === "/messages" && r.request().method() === "POST") {
        const { content } = r.request().postDataJSON() as { content: string };
        sent.push({ to: found.id, content });
        const said = message(found.id, 3, "user", content);
        messages[found.id]!.push(said);
        return json({ message: said });
      }
      if (rest.startsWith("/messages")) return json({ messages: messages[found.id] ?? [] });
      if (rest === "/replies/active") return json({ reply: null });
      if (rest === "/docs") return json({ docs: [] });
      if (rest === "/tasks") return json({ tasks: found.id === LOGIN.id ? [WORK] : [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
}

const listed = (page: Page, name: RegExp) => page.locator('[data-slot="project-threads"]').getByRole("link", { name });
const thread = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const own = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a thread opens beside the project's chat, which stays; Back is the list, with focus on its row", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    await own(page).getByRole("textbox", { name: "Message" }).fill("Half a thought");
    await listed(page, /Move the login/).click();
    await expect(page).toHaveURL(new RegExp(`/c/${OWN.id}\\?thread=${LOGIN.id}$`));
    const open = thread(page, LOGIN.title!);
    await expect(open.getByText("The old login stays on until each account has moved.")).toBeVisible();
    await expect(open.getByRole("heading", { name: LOGIN.title! })).toBeFocused();
    await expect(own(page).getByText("Those are two jobs, so each has its own thread.")).toBeVisible();
    await expect(own(page).getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
    await expect(open.getByRole("textbox", { name: "Message" })).toHaveValue("");
    // The panel keeps its tabs. Another one and back leaves the thread as it was, and so does its link pressed again.
    const tabs = page.getByRole("tablist", { name: "Chat panel" });
    await tabs.getByRole("tab", { name: "Files" }).click();
    await expect(open).toHaveCount(0);
    await page.locator('[data-thread-links="started"]').getByRole("link", { name: /Move the login/ }).click();
    await expect(open).toBeVisible();
    await open.getByRole("button", { name: "Back to threads" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${OWN.id}$`));
    await expect(open).toHaveCount(0);
    await expect(listed(page, /Move the login/)).toBeFocused();
    await expect(own(page).getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
    // Back went over the thread, so forward is where it is now.
    await page.goForward();
    await expect(open).toBeVisible();
  });

  test("what's typed in the thread goes to the thread", async ({ page }) => {
    const sent: { to: string; content: string }[] = [];
    await serve(page, sent);
    await page.goto(`/c/${OWN.id}?thread=${MENUS.id}`);
    const box = thread(page, MENUS.title!).getByRole("textbox", { name: "Message" });
    await box.fill("On a tablet too?");
    await box.press("Enter");
    await expect(thread(page, MENUS.title!).getByText("On a tablet too?")).toBeVisible();
    expect(sent).toEqual([{ to: MENUS.id, content: "On a tablet too?" }]);
    await expect(own(page).getByText("On a tablet too?")).toHaveCount(0);
  });

  test("a thread named in the project's chat opens there too; straight from its address, Back is still the list", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    await page.locator('[data-thread-links="started"]').getByRole("link", { name: /Shorter settings menus/ }).click();
    await expect(thread(page, MENUS.title!)).toBeVisible();
    await page.reload();
    await expect(thread(page, MENUS.title!).getByText("They fit on a phone now.")).toBeVisible();
    await thread(page, MENUS.title!).getByRole("button", { name: "Back to threads" }).click();
    await expect(listed(page, /Shorter settings menus/)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/${OWN.id}$`));
  });

  test("its menu opens it full page, and deleting it goes back to the list", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}?thread=${MENUS.id}`);
    const more = thread(page, MENUS.title!).getByRole("button", { name: "More", exact: true });
    await more.click();
    await page.getByRole("menuitem", { name: "Open full page" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${MENUS.id}$`));
    await page.goBack();
    await more.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${OWN.id}$`));
    await expect(listed(page, /Move the login/)).toBeVisible();
    await expect(listed(page, /Shorter settings menus/)).toHaveCount(0);
  });

  test("with the window too narrow for both, the thread has it", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}?thread=${LOGIN.id}`);
    await expect(thread(page, LOGIN.title!)).toBeVisible();
    await page.setViewportSize({ width: 820, height: 1000 });
    await expect(page).toHaveURL(new RegExp(`/c/${LOGIN.id}$`));
    await expect(own(page).getByText("The old login stays on until each account has moved.")).toBeVisible();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`a thread in the panel has no blocking violations, ${theme}`, async ({ page }, info) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await serve(page);
      await page.goto(`/c/${OWN.id}`);
      await listed(page, /Move the login/).click();
      await expect(thread(page, LOGIN.title!).getByText("The old login stays on until each account has moved.")).toBeVisible();
      await expectNoBlockingViolations(page);
      await page.screenshot({ path: info.outputPath("thread.png") });
    });
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a thread opens as its chat, and Back is the project's threads", async ({ page }) => {
    await serve(page);
    await page.goto(`/projects/${PROJECT_ID}`);
    await listed(page, /Move the login/).click();
    await expect(page).toHaveURL(new RegExp(`/c/${LOGIN.id}$`));
    await expect(page.getByText("The old login stays on until each account has moved.")).toBeVisible();
    await page.getByRole("button", { name: "Back to the project" }).click();
    await expect(listed(page, /Move the login/)).toBeVisible();
  });
});
