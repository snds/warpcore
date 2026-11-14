import { Server } from "@hocuspocus/server";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { WebSocket } from "ws";

/** What belongs to a conversation sits beside it, changes with it, and isn't another place. */
const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();

const session = (id: string, title: string, fields: object = {}) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW, ...fields });
const SESSIONS = [session(FIRST, "On the desktop", { projectTag: "warpcore" }), session(SECOND, "In the cloud")];

const message = (sessionId: string, seq: number, role: string, fields: object = {}) => ({
  id: `33333333-3333-4333-8333-${sessionId.slice(0, 2)}${String(seq).padStart(10, "0")}`,
  sessionId,
  seq,
  role,
  content: `${role} text`,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "coding",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
  ...fields,
});

const MESSAGES: Record<string, object[]> = {
  [FIRST]: [message(FIRST, 1, "user"), message(FIRST, 2, "assistant", { model: "ollama_chat/qwen3-coder:30b", routing: "primary", inputTokens: 1234, outputTokens: 9, costUsd: "0" })],
  [SECOND]: [message(SECOND, 1, "user"), message(SECOND, 2, "assistant", { model: "anthropic/claude-sonnet-5-5", routing: "fallback", inputTokens: 50, outputTokens: 9, costUsd: "0.0300" })],
};

async function open(page: Page, path = `/c/${FIRST}`, theme?: "light" | "dark") {
  if (theme) await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "coding", description: "Code", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: SESSIONS } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: SESSIONS.find((s) => r.request().url().endsWith(s.id)) } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: MESSAGES[r.request().url().split("/sessions/")[1]!.slice(0, 36)] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: [] } }));
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}

const opener = (page: Page) => page.getByRole("button", { name: "Show conversation panel" });
const beside = (page: Page) => page.getByRole("complementary", { name: "Conversation panel" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Conversation panel" });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("starts closed, opens beside the messages, and remembers", async ({ page }) => {
    await open(page);
    await expect(beside(page)).toHaveCount(0);
    await opener(page).click();
    await expect(beside(page)).toBeVisible();
    await expect(page.getByText("user text")).toBeVisible();
    await expect(opener(page)).toHaveCount(0);

    const conversation = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const box = (await beside(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(conversation.x + conversation.width);

    await page.reload();
    await expect(beside(page)).toBeVisible();
    await page.getByRole("button", { name: "Close Conversation panel" }).click();
    await expect(beside(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(beside(page)).toHaveCount(0);
  });

  test("opening and closing it doesn't rebuild the conversation", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
    await page.locator('[data-slot="app-frame-companion-main"]').evaluate((el) => el.setAttribute("data-kept", "yes"));
    await opener(page).click();
    await page.getByRole("button", { name: "Close Conversation panel" }).click();
    await expect(page.locator('[data-slot="app-frame-companion-main"]')).toHaveAttribute("data-kept", "yes");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
  });

  test("describes the conversation that's open, and changes with it", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await expect(beside(page)).toContainText("Your desktop");
    await expect(beside(page)).toContainText("qwen3-coder:30b");
    await expect(beside(page)).toContainText("1,234 tokens");
    await expect(beside(page)).toContainText("warpcore");
    await expect(beside(page)).not.toContainText("left your desktop");

    await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: /In the cloud/ }).click();
    await expect(beside(page)).toContainText("left your desktop");
    await expect(beside(page)).toContainText("Cloud, as a fallback");
    await expect(beside(page)).toContainText("$0.03");
    await expect(beside(page)).not.toContainText("warpcore");
  });

  test("isn't there for a conversation that doesn't exist yet", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("warpcore.panelOpen", "1"));
    await open(page, "/new");
    await expect(beside(page)).toHaveCount(0);
    await expect(opener(page)).toHaveCount(0);
    await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: /On the desktop/ }).click();
    await expect(beside(page)).toBeVisible();
  });

  test("one section stays marked whatever's beside the messages", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await expect(page.getByRole("navigation", { name: "Sections" }).locator('[aria-current="page"]')).toHaveCount(1);
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["folded Duo", 382, 580],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("covers the screen, with a way back to where you were", async ({ page }) => {
      await open(page);
      await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
      await opener(page).click();
      await expect(sheet(page)).toContainText("Your desktop");
      const box = (await sheet(page).boundingBox())!;
      expect(box.width).toBe(width);
      await sheet(page).getByRole("button", { name: "Close" }).click();
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
    });
  });
}

test.describe("an iPad in portrait", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("slides over part of the screen, and doesn't come back open by itself", async ({ page }) => {
    await open(page);
    await opener(page).click();
    const box = (await sheet(page).boundingBox())!;
    expect(box.width).toBeLessThan(820);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("becomes a column when turned sideways, closed if it was only a sheet", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(sheet(page)).toHaveCount(0);
    await expect(beside(page)).toHaveCount(0);
    await opener(page).click();
    await expect(beside(page)).toBeVisible();
  });
});

const check = async (page: Page) => {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
  });
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
};

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme}`, () => {
    test.describe("laptop", () => {
      test.use({ viewport: { width: 1440, height: 900 } });
      test("beside the messages", async ({ page }) => {
        await open(page, `/c/${SECOND}`, theme);
        await opener(page).click();
        await expect(beside(page)).toBeVisible();
        await check(page);
      });
    });

    test.describe("phone", () => {
      test.use({ viewport: { width: 390, height: 844 } });
      test("as a sheet", async ({ page }) => {
        await open(page, `/c/${SECOND}`, theme);
        await opener(page).click();
        await expect(sheet(page)).toBeVisible();
        await check(page);
      });
    });
  });
}

/**
 * What a chat has made, in its panel: its tasks and its canvases. The task's own screens are in
 * tasks.e2e.ts and the editor's in canvas.e2e.ts; these are about the panel holding them.
 */
test.describe("this chat's tasks and canvases", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const TASK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const taskOf = (n: number, over: Record<string, unknown> = {}) => ({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`,
    sessionId: FIRST,
    sessionTitle: "On the desktop",
    title: `Task ${n}`,
    instructions: `Task ${n}`,
    plan: ["add hello.txt", "tidy the README"],
    state: "planned",
    stopping: false,
    progress: null,
    stepsDone: 0,
    alias: "coding",
    spendCapUsd: 2,
    spentUsd: null,
    repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" },
    projectTag: "warpcore",
    waiting: null,
    outcome: null,
    resolution: null,
    resultUrl: null,
    context: null,
    elapsedMs: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  });
  const DOC = "44444444-4444-4444-8444-444444444444";
  const plan = { id: DOC, sessionId: FIRST, title: "The plan", kind: "canvas", createdAt: NOW, updatedAt: NOW };

  let sync: Server;
  test.beforeAll(async () => {
    sync = new Server({ port: 0, quiet: true, debounce: 10, maxDebounce: 50 });
    await sync.listen();
  });
  test.afterAll(async () => {
    await sync.destroy();
  });

  /** Hands the browser's sync connection on to the test's server, so a canvas really opens. */
  function pipe(route: WebSocketRoute) {
    const upstream = new WebSocket(sync.webSocketURL);
    const waiting: (string | Buffer)[] = [];
    upstream.on("open", () => {
      for (const message of waiting.splice(0)) upstream.send(message);
    });
    upstream.on("message", (data: Buffer) => route.send(data));
    upstream.on("close", () => void route.close().catch(() => {}));
    upstream.on("error", () => {});
    route.onMessage((message) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(message);
      else waiting.push(message);
    });
    route.onClose(() => upstream.close());
  }

  /** The chat with its panel open, holding these tasks and docs. Routes added last are asked first. */
  async function openWith(page: Page, has: { tasks?: Record<string, unknown>[]; docs?: object[] }) {
    const state = { tasks: has.tasks ?? [], docs: [...(has.docs ?? [])], made: [] as unknown[] };
    await page.addInitScript(() => localStorage.setItem("warpcore.panelOpen", "1"));
    await page.routeWebSocket("**/api/docs/sync", pipe);
    await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
      const url = new URL(r.request().url());
      const wanted = url.searchParams.get("state");
      const of = url.searchParams.get("sessionId");
      return r.fulfill({ json: { tasks: state.tasks.filter((t) => (!wanted || t.state === wanted) && (!of || t.sessionId === of)), available: true } });
    });
    await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => {
      const found = state.tasks.find((t) => r.request().url().endsWith(String(t.id)));
      return r.fulfill({ json: { task: found, trace: [{ seq: 1, at: NOW, event: { type: "started" } }, { seq: 2, at: NOW, event: { type: "step_started", step: 0, title: "Add hello.txt" } }, { seq: 3, at: NOW, event: { type: "step_done", step: 0, summary: "Added hello.txt." } }] } });
    });
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/tasks$/, (r) => {
      const body = r.request().postDataJSON() as { instructions: string; repo: object };
      state.made.push(body);
      const created = { ...taskOf(9, { instructions: body.instructions, repo: body.repo, title: "Say hello" }), id: TASK };
      state.tasks = [created, ...state.tasks];
      return r.fulfill({ status: 201, json: { task: created } });
    });
    await open(page);
    // After `open`, whose own answer for a chat's docs is an empty list.
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => {
      if (r.request().method() !== "POST") return r.fulfill({ json: { docs: r.request().url().includes(FIRST) ? state.docs : [] } });
      const asked = r.request().postDataJSON() as { title: string; kind: string };
      const created = { ...plan, id: "55555555-5555-4555-8555-555555555555", title: asked.title, kind: asked.kind };
      state.docs.push(created);
      return r.fulfill({ status: 201, json: { doc: created } });
    });
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(beside(page)).toBeVisible();
    return state;
  }

  const tasks = (page: Page) => beside(page).getByRole("region", { name: "Tasks" });
  const canvases = (page: Page) => beside(page).getByRole("region", { name: "Canvases" });
  const editor = (page: Page) => page.locator(".bn-editor");

  test("lists this chat's tasks: what waits on you, what's running, and what has ended, folded to a line", async ({ page }) => {
    await openWith(page, {
      tasks: [
        taskOf(1, { state: "done", stepsDone: 2, elapsedMs: 65_000, outcome: "Changes rejected.", resolution: "rejected" }),
        taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }),
        taskOf(3, { state: "needs_you", waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 } }),
        // Another chat's task is not this chat's.
        taskOf(4, { sessionId: SECOND, sessionTitle: "In the cloud", state: "working" }),
      ],
    });
    // What waits comes first, with its question in the list itself.
    const cards = tasks(page).locator("[data-task]");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toHaveAttribute("data-state", "needs_you");
    await expect(cards.first().locator("[data-prompt]")).toContainText("Can I install vitest?");
    await expect(cards.nth(1).getByRole("img", { name: "Working 1/2" })).toBeVisible();
    await expect(cards.nth(1).getByRole("button", { name: "Stop task" })).toBeVisible();
    // Ended: one line, how long and how many steps.
    const folded = tasks(page).locator('[data-run="done"]');
    await expect(folded).toContainText("Task 1");
    await expect(folded).toContainText("1m 05s · 2 steps");
    await expect(tasks(page)).not.toContainText("Task 4");
  });

  test("a task opened from it takes the panel over, and its way back is the chat's own things", async ({ page }) => {
    await openWith(page, { tasks: [taskOf(1, { state: "done", stepsDone: 1, elapsedMs: 65_000, outcome: "Changes rejected.", resolution: "rejected" }), taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 })] });
    // Ended: the line opens the trace again.
    await tasks(page).locator('[data-run="done"]').getByRole("button").click();
    await expect(beside(page).getByRole("heading", { name: "Task 1" })).toBeVisible();
    await expect(beside(page).getByRole("region", { name: "Steps" })).toContainText("Add hello.txt");
    await expect(beside(page).getByText("Changes rejected.", { exact: true })).toBeVisible();
    // The chat stays where it is: the task is beside it, not in place of it.
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(tasks(page)).toHaveCount(0);
    await beside(page).getByRole("button", { name: "Back to the conversation's things" }).click();
    await expect(tasks(page).locator('[data-run="done"]')).toBeVisible();

    // One that's running opens the same way.
    await tasks(page).getByRole("button", { name: "Open task" }).click();
    await expect(beside(page).getByRole("heading", { name: "Task 2" })).toBeVisible();
    await expect(beside(page).getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  });

  test("New task starts on this chat, and the planned task opens at its own address", async ({ page }) => {
    const state = await openWith(page, { tasks: [taskOf(1, { state: "done", repo: { remote: "https://github.com/snds/earlier.git", baseRef: "dev" } })] });
    await tasks(page).getByRole("button", { name: "New task" }).click();
    const form = page.getByRole("dialog", { name: "New task" });
    await expect(form.getByRole("button", { name: "Chat On the desktop" })).toBeVisible();
    // The chat's last task says where its work happens.
    await expect(form.getByRole("textbox", { name: "Repo" })).toHaveValue("https://github.com/snds/earlier.git");
    await expect(form.getByRole("textbox", { name: "Branch" })).toHaveValue("dev");
    await expect(form.getByRole("button", { name: "Plan" })).toBeDisabled();
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello");
    await form.getByRole("button", { name: "Plan" }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    expect(state.made).toEqual([{ instructions: "Say hello", repo: { remote: "https://github.com/snds/earlier.git", baseRef: "dev" }, policy: "auto", urgent: false }]);
    await expect(page.getByRole("region", { name: "Task", exact: true }).getByRole("list", { name: "Plan" })).toBeVisible();
    // Back is the chat it was made from, with the task in its list.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(tasks(page).locator(`[data-task="${TASK}"]`)).toBeVisible();
  });

  test("starts with no canvases, makes one in this chat, and opens it in the panel", async ({ page }) => {
    await openWith(page, {});
    await expect(canvases(page)).toContainText("Shared work");
    await canvases(page).getByRole("button", { name: "New canvas" }).click();
    await expect(editor(page)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Title of this canvas" })).toHaveValue("Untitled canvas");
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await page.getByRole("button", { name: /^Back/ }).click();
    await expect(canvases(page).getByRole("button", { name: /Untitled canvas/ })).toBeVisible();
  });

  test("a canvas closes when the chat changes, because it belongs to the old one", async ({ page }) => {
    await openWith(page, { docs: [plan] });
    await canvases(page).getByRole("button", { name: /The plan/ }).click();
    await expect(editor(page)).toBeVisible();
    await page.getByRole("button", { name: "New conversation" }).first().click();
    await expect(editor(page)).toHaveCount(0);
    await expect(beside(page)).toHaveCount(0);
  });

  test("a note in the panel adds its text to this chat's message box, unsent", async ({ page }) => {
    await openWith(page, { docs: [{ ...plan, id: "66666666-6666-4666-8666-666666666666", title: "A reminder", kind: "note" }] });
    const notes = beside(page).getByRole("region", { name: "Notes" });
    await notes.getByRole("button", { name: /A reminder/ }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).click();
    await page.keyboard.type("Remember the fold");
    await page.getByRole("button", { name: "Add to message" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(/Remember the fold/);
    await expect(beside(page).getByText("It isn't sent yet")).toBeVisible();
  });
});
