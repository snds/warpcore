import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Chat, type Task } from "./support/found";

/**
 * Home (Warpcore canvas 5), at the bare address: the greeting and what needs the person, the box to
 * start something, then Needs you, Projects most active first, and the newest conversations. Against
 * a small stand-in for the API. Runs in CI, never on Windows.
 */

const HARBOUR = "33333333-3333-4333-8333-333333333333";
const GARDEN = "33333333-3333-4333-8333-333333333334";
const NOW = new Date().toISOString();
const project = (id: string, name: string) => ({ id, name, folder: name.toLowerCase(), unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false });

const PLANS = chat(1, "Harbour plans", "", { projectId: HARBOUR });
const TIDES = chat(2, "Tide tables");
const SEEDS = chat(3, "Seed order", "", { projectId: GARDEN });
const QUESTION = task(1, PLANS, "Add axe to the dev dependencies", "Add axe", {
  state: "needs_you",
  projectId: HARBOUR,
  waiting: { kind: "question", question: "Can I add @axe-core/playwright?", permission: true, expiresInMs: 600_000 },
});
const RUNNING = task(2, PLANS, "Chart the harbour", "Chart it", { state: "working", projectId: HARBOUR });

async function serve(page: Page, { chats = [PLANS, TIDES, SEEDS], tasks = [QUESTION, RUNNING] }: { chats?: Chat[]; tasks?: Task[] } = {}) {
  const sent = ({ said: _said, ...row }: Chat) => row;
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1", name: "Dana" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats.map(sent) });
    if (path === "/projects") return json({ projects: [project(GARDEN, "Garden"), project(HARBOUR, "Harbour")] });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") {
      const state = url.searchParams.get("state");
      return json({ tasks: tasks.filter((t) => !state || t.state === state), available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
}

const home = (page: Page) => page.locator('[data-slot="home"]');

test("the bare address opens Home, with what needs you first", async ({ page }) => {
  await serve(page);
  await page.goto("/");
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening)/);
  await expect(home(page).getByText("1 thing needs you. 1 task is running.")).toBeVisible();
  await expect(home(page).getByRole("textbox", { name: "Message" })).toBeVisible();

  await expect(page.getByRole("list", { name: "Needs you" }).getByRole("link", { name: /Add axe to the dev dependencies/ })).toBeVisible();

  // Most active first: Harbour's chat is the newest, so it leads, with what waits and runs in it.
  const projects = page.getByRole("list", { name: "Projects" }).getByRole("listitem");
  await expect(projects).toHaveCount(2);
  await expect(projects.first()).toContainText("Harbour");
  await expect(projects.first()).toContainText("1 waiting · 1 running");
  await expect(projects.last()).toContainText("Quiet");

  const recent = page.getByRole("list", { name: "Recent conversations" });
  await expect(recent.getByRole("listitem")).toHaveCount(3);
  await home(page).getByRole("link", { name: "All conversations" }).click();
  await expect(page).toHaveURL("/chats");
});

test("with nothing waiting, Home says so in one line", async ({ page }) => {
  await serve(page, { tasks: [] });
  await page.goto("/");
  await expect(home(page).getByText("Nothing needs you.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Needs you" })).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`Home has no blocking violations, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
    await serve(page);
    await page.goto("/");
    await expect(page.getByRole("list", { name: "Projects" })).toBeVisible();
    await expectNoBlockingViolations(page);
  });
}
