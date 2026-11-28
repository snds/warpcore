import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Chat, type Task } from "./support/found";

/**
 * Home (the IA canvas, TH.4), at the bare address: the greeting and what needs the person, the box
 * to start something, then one board of every task by state, with a project filter. Against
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
const BEANS = task(3, SEEDS, "Plant the beans", "Plant them", { state: "done", projectId: GARDEN });

let answers: unknown[] = [];

let patched: unknown[] = [];
const HARBOUR_CHAT = "cccccccc-cccc-4ccc-8ccc-000000000009";

async function serve(page: Page, { chats = [PLANS, TIDES, SEEDS], tasks = [QUESTION, RUNNING, BEANS] }: { chats?: Chat[]; tasks?: Task[] } = {}) {
  answers = [];
  patched = [];
  const sent = ({ said: _said, ...row }: Chat) => row;
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1", name: "Dana" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats.map(sent) });
    if (path === "/projects") return json({ projects: [project(GARDEN, "Garden"), project(HARBOUR, "Harbour")] });
    if (path === `/projects/${HARBOUR}` && r.request().method() === "PATCH") {
      patched.push(r.request().postDataJSON());
      return json({ project: { ...project(HARBOUR, "Harbour"), ...r.request().postDataJSON() } });
    }
    if (path === `/projects/${HARBOUR}/chat` && r.request().method() === "POST") return json({ chatId: HARBOUR_CHAT });
    if (path === `/projects/${HARBOUR}/context`)
      return json({
        context: { kind: "default", path: null, confirmed: false },
        shown: "Warpcore / projects/harbour",
        reach: "here",
        inside: [
          { role: "context", name: "context.md", present: true },
          { role: "handoff", name: "handoff.md", present: true },
          { role: "artifacts", name: "artifacts", present: true },
          { role: "briefs", name: "briefs", present: true },
        ],
        workspace: false,
        found: null,
      });
    if (path === "/projects/context/folders") return json({ folders: [], workspace: false });
    if (path === "/sources") return json({ sources: [{ id: "eeeeeeee-eeee-4eee-8eee-000000000001", name: "npm", url: "https://registry.npmjs.org/", projects: [], keyHeader: null, createdAt: "2026-11-20T10:00:00.000Z" }], keysAllowed: false });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/automations") return json({ automations: [] });
    if (path === `/tasks/${QUESTION.id}/answer`) {
      answers.push(r.request().postDataJSON());
      return json({ task: { ...QUESTION, state: "working", waiting: null } });
    }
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

  // A question is an Ask Row: answered right here, the safe answer recommended.
  const ask = page.getByRole("list", { name: "Needs you" }).getByRole("group", { name: "Can I add @axe-core/playwright?" });
  await expect(ask).toContainText("Harbour");
  await expect(ask.getByRole("button", { name: "Deny" })).toBeVisible();
  await expect(ask.getByRole("button", { name: "Allow once" })).toBeVisible();

  // One board across projects (TH.4): each group with its rows, and each row's one action.
  const board = page.getByRole("region", { name: "All tasks" });
  const working = board.getByRole("list", { name: "Working" });
  await expect(working).toContainText("Chart the harbour");
  await expect(working).toContainText("Harbour");
  await expect(working.getByRole("link", { name: "Open" })).toHaveAttribute("href", `/tasks/${RUNNING.id}`);
  // Done stays folded until it's opened.
  await expect(board.getByRole("button", { name: /^Done/ })).toHaveAttribute("aria-expanded", "false");
  await expect(board.getByText("Plant the beans")).toBeHidden();
  await board.getByRole("button", { name: /^Done/ }).click();
  await expect(board.getByText("Plant the beans")).toBeVisible();

  // The chips pick one group; the select picks a project.
  await board.getByRole("radio", { name: /^Working/ }).click();
  await expect(board.getByRole("list", { name: "Needs you" })).toHaveCount(0);
  await expect(working).toBeVisible();
  await board.getByRole("radio", { name: "All" }).click();
  await board.getByRole("combobox", { name: "Project" }).selectOption({ label: "Garden" });
  await expect(working).toHaveCount(0);
  await expect(board.getByText("Plant the beans")).toBeVisible();
  await expect(home(page).getByRole("list", { name: "Projects" })).toHaveCount(0);
});

test("a question on Home is answered in one click, with time to undo", async ({ page }) => {
  await page.clock.install();
  await serve(page);
  await page.goto("/");
  const ask = page.getByRole("group", { name: "Can I add @axe-core/playwright?" });
  await ask.getByRole("button", { name: "Allow once" }).click();
  await expect(ask).toContainText("Answered “Allow once”");
  await expect(ask.getByRole("button", { name: "Undo" })).toBeFocused();

  // Undo takes it back before anything is sent.
  await ask.getByRole("button", { name: "Undo" }).click();
  await expect(ask.getByRole("button", { name: "Deny" })).toBeVisible();
  await page.clock.runFor(6_000);
  expect(answers).toEqual([]);

  // Left alone, the answer goes once the undo time is up.
  await ask.getByRole("button", { name: "Deny" }).click();
  await page.clock.runFor(6_000);
  await expect.poll(() => answers).toEqual([{ how: "deny" }]);
  await expect(ask.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("a project's settings are a page with its own sections (decision 5)", async ({ page }) => {
  await serve(page);
  await page.goto("/");
  const sidebar = page.getByRole("navigation", { name: "Places" });
  await sidebar.getByRole("button", { name: "More actions for Harbour" }).click();
  await page.getByRole("menuitem", { name: /^Settings/ }).click();
  await expect(page).toHaveURL(`/projects/${HARBOUR}/settings`);
  await expect(page.getByRole("heading", { level: 1, name: "Harbour" })).toBeVisible();
  // General opens first on a desktop, with its name, its look and its kind.
  const sections = page.getByRole("navigation", { name: "Project settings" });
  await expect(sections.getByRole("button")).toHaveCount(8);
  await expect(page.getByText("Personal", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Rename/ })).toBeVisible();
  // Each section has its own address.
  await sections.getByRole("button", { name: /^Instructions/ }).click();
  await expect(page).toHaveURL(`/projects/${HARBOUR}/settings/instructions`);
  await page.getByRole("textbox", { name: "Instructions" }).fill("Answer in one line.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => patched.at(-1)).toEqual({ instructions: "Answer in one line." });
  // Context (import canvas): Warpcore's default folder until Synapse is connected, and what's in it.
  await sections.getByRole("button", { name: /^Context/ }).click();
  await expect(page).toHaveURL(`/projects/${HARBOUR}/settings/context`);
  await expect(page.getByRole("radio", { name: /Warpcore default/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Workspace project/ })).toBeDisabled();
  await expect(page.getByText("Warpcore / projects/harbour")).toBeVisible();
  await page.getByRole("radio", { name: /^Folder/ }).click();
  await page.getByRole("textbox", { name: "Folder path" }).fill("/Users/dana/Projects/harbour-notes");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => patched.at(-1)).toEqual({ context: { kind: "folder", path: "/Users/dana/Projects/harbour-notes" } });
  await sections.getByRole("button", { name: /^Danger zone/ }).click();
  await expect(page).toHaveURL(`/projects/${HARBOUR}/settings/danger`);
  await page.getByRole("button", { name: /^Delete/ }).click();
  const question = page.getByRole("dialog", { name: "Delete Harbour?" });
  await expect(question.getByRole("button", { name: "Delete" })).toBeDisabled();
  await question.getByRole("textbox").fill("Harbour");
  // Harbour has a task running: the question names it and stays off until it stops (audit G18).
  await expect(question.locator("[data-delete-running]")).toBeVisible();
  await expect(question.getByRole("button", { name: /^Stop (it|all)$/ })).toBeVisible();
  await expect(question.getByRole("button", { name: "Delete" })).toBeDisabled();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expectNoBlockingViolations(page);
});

test("a project's repos, connectors and notifications (Project Settings)", async ({ page }) => {
  await serve(page);
  await page.goto(`/projects/${HARBOUR}/settings/repos`);
  await page.getByRole("textbox", { name: "Repo address" }).fill("https://github.com/snds/harbour");
  await page.getByRole("button", { name: "Add" }).click();
  // The first repo is the default new tasks start in.
  await expect.poll(() => patched.at(-1)).toEqual({ repos: [{ remote: "https://github.com/snds/harbour", baseRef: "main" }], defaultRepo: "https://github.com/snds/harbour" });
  await expect(page.getByText("Projects/harbour")).toBeVisible();
  await page.goto(`/projects/${HARBOUR}/settings/connectors`);
  await expect(page.getByRole("switch", { name: "File new tasks in Linear" })).toBeChecked();
  await page.getByRole("switch", { name: "File new tasks in Linear" }).click();
  await expect.poll(() => patched.at(-1)).toEqual({ linear: false });
  await expect(page.getByRole("switch", { name: "npm" })).toBeChecked();
  await page.goto(`/projects/${HARBOUR}/settings/notifications`);
  await page.getByRole("radiogroup", { name: "Tell me when" }).getByRole("radio", { name: "Nothing" }).click();
  await expect.poll(() => patched.at(-1)).toEqual({ notify: "nothing" });
  await expectNoBlockingViolations(page);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the tabs are Home, Chats, Automations and Projects; Projects lists every project, then Docs", async ({ page }) => {
    await serve(page);
    await page.goto("/");
    const tabs = page.getByRole("navigation", { name: "Sections" });
    await expect(tabs.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    // The sidebar's order, on the phone too.
    for (const [at, name] of ["Home", "Chats", "Automations", "Projects"].entries()) await expect(tabs.getByRole("link").nth(at)).toHaveAccessibleName(new RegExp(`^${name}`));
    await tabs.getByRole("link", { name: "Projects" }).tap();
    await expect(page).toHaveURL("/projects");
    const projects = page.getByRole("list", { name: "Projects" }).getByRole("listitem");
    await expect(projects).toHaveCount(2);
    await expect(projects.first()).toContainText("Harbour");
    await expect(projects.first()).toContainText("1 waiting · 1 running");
    await page.getByRole("list", { name: "Library" }).getByRole("link", { name: /^Library/ }).tap();
    await expect(page).toHaveURL("/docs");
    // Docs sit under Projects on a phone.
    await expect(tabs.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    await tabs.getByRole("link", { name: "Chats" }).tap();
    await expect(page).toHaveURL("/chats");
    await tabs.getByRole("link", { name: "Automations" }).tap();
    await expect(page).toHaveURL("/automations");
    await expect(tabs.getByRole("link", { name: "Automations" })).toHaveAttribute("aria-current", "page");
    // New automation sits on the title's line, never wrapped under it, down to the smallest phone.
    await page.setViewportSize({ width: 320, height: 640 });
    const title = (await page.getByRole("heading", { name: "Automations", level: 1 }).boundingBox())!;
    const add = (await page.getByRole("button", { name: "New automation" }).first().boundingBox())!;
    expect(add.y).toBeLessThan(title.y + title.height);
    expect(add.y + add.height).toBeGreaterThan(title.y);
  });

  test("a project opens on its own page: Chat, Threads and Context in one control, the app's tabs below (decision 2)", async ({ page }) => {
    await serve(page);
    await page.goto("/projects");
    await page.getByRole("list", { name: "Projects" }).getByRole("link", { name: /^Harbour/ }).tap();
    await expect(page).toHaveURL(`/projects/${HARBOUR}`);
    await expect(page.getByRole("heading", { level: 1, name: "Harbour" })).toBeVisible();
    // One top row names it, with its Settings; no larger head under it (coverage canvas).
    await expect(page.locator('[data-slot="page-head"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Settings for Harbour" })).toBeVisible();
    const views = page.getByRole("tablist", { name: "Project" });
    await expect(views.getByRole("tab", { name: /^Threads/ })).toHaveAttribute("aria-selected", "true");
    // Its threads by attention, under its name.
    await expect(page.getByRole("list", { name: "Needs you" })).toContainText("Add axe to the dev dependencies");
    await expect(page.getByRole("list", { name: "Working" })).toContainText("Chart the harbour");
    // The app's tabs stay, with Projects current.
    const tabs = page.getByRole("navigation", { name: "Sections" });
    await expect(tabs.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    await views.getByRole("tab", { name: "Context" }).tap();
    await expect(page).toHaveURL(`/projects/${HARBOUR}?view=context`);
    await expect(page.locator('[data-slot="project-overview"]')).toBeVisible();
    // Back goes to every project.
    await page.locator('[data-slot="app-frame-top-row"]').getByRole("button", { name: "Back" }).tap();
    await expect(page).toHaveURL(/\/projects$/);
    await expectNoBlockingViolations(page);
  });

  test("a project with no chat yet starts one from Chat", async ({ page }) => {
    await serve(page);
    await page.goto(`/projects/${HARBOUR}`);
    await page.getByRole("tablist", { name: "Project" }).getByRole("tab", { name: "Chat" }).tap();
    await expect(page).toHaveURL(`/c/${HARBOUR_CHAT}`);
  });

  test("a project's settings: the list, then one section pushed over it (decision 5)", async ({ page }) => {
    await serve(page);
    await page.goto(`/projects/${HARBOUR}`);
    await page.getByRole("button", { name: "Settings for Harbour" }).tap();
    await expect(page).toHaveURL(`/projects/${HARBOUR}/settings`);
    // One top row with the project's name, Back to the project; no second, larger head under it.
    await expect(page.locator('[data-slot="top-bar-title"]')).toHaveText("Harbour");
    await expect(page.getByRole("button", { name: "Back to Harbour" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open project" })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Project settings" }).getByRole("button", { name: /^General/ }).tap();
    await expect(page).toHaveURL(`/projects/${HARBOUR}/settings/general`);
    await expect(page.getByRole("button", { name: /^Rename/ })).toBeVisible();
    await page.getByRole("button", { name: "Back to Settings" }).tap();
    await expect(page).toHaveURL(`/projects/${HARBOUR}/settings`);
    await expectNoBlockingViolations(page);
  });

  test("Projects has no blocking violations", async ({ page }) => {
    await serve(page);
    await page.goto("/projects");
    await expect(page.getByRole("list", { name: "Projects" })).toBeVisible();
    await expectNoBlockingViolations(page);
  });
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
    const board = page.getByRole("region", { name: "All tasks" });
    await expect(board.getByRole("list", { name: "Working" })).toBeVisible();
    // Done open too, so its rows are checked.
    await board.getByRole("button", { name: /^Done/ }).click();
    await expect(board.getByText("Plant the beans")).toBeVisible();
    await expectNoBlockingViolations(page);
  });
}
