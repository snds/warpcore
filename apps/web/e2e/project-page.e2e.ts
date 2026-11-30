import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Chat, type Task } from "./support/found";

/**
 * The project page (Warpcore canvas, Project and Threads A): a chat in a project has the project's
 * threads beside it, its chat first, then Needs you, Working, Talk only, and Done behind its chip.
 * Against a small stand-in for the API. Runs in CI, never on Windows.
 */

const HARBOUR = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();
const PROJECT = { id: HARBOUR, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false };

const OWN = chat(1, "Harbour", "", { projectId: HARBOUR, kind: "project_chat" });
const PLANS = chat(2, "Harbour plans", "", { projectId: HARBOUR, kind: "conversation" });
const NOTES = chat(3, "Should notes be per device?", "", { projectId: HARBOUR, kind: "conversation" });
const ELSEWHERE = chat(4, "Weekend plan", "", { kind: "conversation" });
const QUESTION = task(1, PLANS, "Add axe to the dev dependencies", "Add axe", {
  state: "needs_you",
  projectId: HARBOUR,
  waiting: { kind: "question", question: "Can I add @axe-core/playwright?", permission: true, expiresInMs: 600_000 },
});
const RUNNING = task(2, PLANS, "Chart the harbour", "Chart it", { state: "working", projectId: HARBOUR, spentUsd: 0.4, updatedAt: NOW });
const DONE = task(3, PLANS, "Back up before each deploy", "Back up", { state: "done", projectId: HARBOUR, resultUrl: "https://github.com/snds/hello/pull/12" });
const PROPOSAL = { id: "p1", itemId: null, projectId: HARBOUR, path: "deploy.md", before: "Deploys run straight from main.", after: "Deploys back up first.", diff: "-Deploys run straight from main.\n+Deploys back up first.", state: "waiting", createdAt: NOW };

async function serve(page: Page, { chats = [OWN, PLANS, NOTES, ELSEWHERE], tasks = [QUESTION, RUNNING, DONE] }: { chats?: Chat[]; tasks?: Task[] } = {}) {
  const sent = ({ said: _said, ...row }: Chat) => row;
  const applied: string[] = [];
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats.map(sent) });
    if (path === "/projects") return json({ projects: [PROJECT] });
    if (path === "/brain/notes") return json({ notes: [], proposals: applied.length ? [] : [PROPOSAL], asOf: NOW });
    if (path === "/brain/proposals/p1/apply") {
      applied.push("p1");
      return json({ note: null });
    }
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") {
      const state = url.searchParams.get("state");
      const sessionId = url.searchParams.get("sessionId");
      return json({ tasks: tasks.filter((t) => (!state || t.state === state) && (!sessionId || t.sessionId === sessionId)), available: true });
    }
    const one = /^\/tasks\/([0-9a-f-]{36})$/.exec(path);
    if (one) {
      const found = tasks.find((t) => t.id === one[1]);
      return found ? json({ task: found, trace: [] }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such task." } } });
    }
    const conversation = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path);
    const found = conversation && chats.find((c) => c.id === conversation[1]);
    if (found && conversation) {
      if (!conversation[2]) return json({ session: sent(found) });
      if (conversation[2].startsWith("/messages")) return json({ messages: [] });
      if (conversation[2] === "/replies/active") return json({ reply: null });
      if (conversation[2] === "/docs") return json({ docs: [] });
      if (conversation[2] === "/tasks") return json({ tasks: tasks.filter((t) => t.sessionId === found.id), available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
}

const threads = (page: Page) => page.locator('[data-slot="project-threads"]');
const group = (page: Page, name: string) => threads(page).getByRole("list", { name, exact: true });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a project's chat opens with its panel on Threads, by attention, with no count on the tab (TH.5, page review issue 3)", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    // A project's panel is Threads and Context; its threads have no column of their own.
    const tabs = page.getByRole("tablist", { name: "Context" }).getByRole("tab");
    await expect(tabs).toHaveCount(2);
    await expect(tabs.first()).toHaveAccessibleName(/^Threads/);
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect(tabs.first()).toHaveText("Threads");
    await expect(tabs.nth(1)).toHaveAccessibleName(/^Context/);
    await expect(page.getByRole("complementary", { name: "Project threads" })).toHaveCount(0);
    // The chat that's open is the project's own, so neither its name nor its row repeats here.
    await expect(threads(page).getByRole("list", { name: "Project chat" })).toHaveCount(0);
    await expect(threads(page).locator("[data-thread-group]")).toHaveCount(3);
    await expect(group(page, "Needs you")).toContainText("Add axe to the dev dependencies");
    await expect(group(page, "Working")).toContainText("Chart the harbour");
    // A conversation with a task in it is that task's thread; the rest are talk.
    await expect(group(page, "Talk only").getByRole("listitem")).toHaveCount(1);
    await expect(group(page, "Talk only")).toContainText("Should notes be per device?");
    await expect(threads(page)).not.toContainText("Weekend plan");

    await threads(page).getByRole("radio", { name: "Done" }).click();
    await expect(threads(page).locator("[data-thread-group]")).toHaveCount(1);
    await expect(group(page, "Done")).toContainText("Back up before each deploy");
    await threads(page).getByRole("radio", { name: "All" }).click();
    await expect(threads(page).locator("[data-thread-group]")).toHaveCount(4);
  });

  test("a task's thread opens its chat with the task beside it, marked current", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    await group(page, "Working").getByRole("link", { name: /Chart the harbour/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${PLANS.id}\\?beside=task:${RUNNING.id}`));
  });

  test("a chat in no project keeps the conversation list", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${ELSEWHERE.id}`);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(threads(page)).toHaveCount(0);
  });

  test("the panel's Context tab: its repo, a change to accept, and its pull requests", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    const panel = page.getByRole("complementary", { name: "Context" });
    await panel.getByRole("tab", { name: /^Context/ }).click();
    const overview = page.locator('[data-slot="project-overview"]');
    await expect(overview.getByRole("heading", { name: "Harbour" })).toBeVisible();
    // No running counts or month figures (no extra numerics).
    await expect(overview).not.toContainText("1 waiting");
    await expect(overview).toContainText("snds/hello");
    await expect(overview).not.toContainText("$0.40");
    await expect(overview.getByRole("list", { name: "Pull requests" })).toContainText("snds/hello #12");
    await overview.locator("[data-proposal]").getByRole("button", { name: "Accept" }).click();
    await expect(overview.locator("[data-proposal]")).toHaveCount(0);
  });

  test("a chat in no project has neither Threads nor Context", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${ELSEWHERE.id}`);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.getByRole("button", { name: /^Show context/ }).click();
    await expect(page.getByRole("tab", { name: /^Tasks/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /^(Threads|Context)/ })).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`the Threads tab has no blocking violations, ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await serve(page);
      await page.goto(`/c/${OWN.id}`);
      await expect(group(page, "Needs you")).toBeVisible();
      await expectNoBlockingViolations(page);
    });
  }
});
