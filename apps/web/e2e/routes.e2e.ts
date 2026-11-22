import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { DESKTOP, MEDIUM } from "./support/sizes";

/**
 * Every place has an address. Each one loads by itself, the tab that's marked is the section it's
 * really in, old addresses still open, and Back and Forward walk the pushed screens. At the two sizes
 * the top bar serves: a laptop, and an iPad in portrait, where a list and its detail are pushed screens.
 */
const NEWEST = "11111111-1111-4111-8111-111111111111";
const OLDER = "22222222-2222-4222-8222-222222222222";
const TASK = "33333333-3333-4333-8333-333333333333";
const DOC = "44444444-4444-4444-8444-444444444444";
const NOW = new Date(0).toISOString();

const session = (id: string, title: string) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW });
const SESSIONS = [session(NEWEST, "The newest chat"), session(OLDER, "An older chat")];
const message = (sessionId: string, content: string) => ({
  id: `55555555-5555-4555-8555-${sessionId.slice(0, 12).replace(/-/g, "0")}`,
  sessionId,
  seq: 1,
  role: "assistant",
  content,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "draft",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
});
const CANVAS = { id: DOC, sessionId: OLDER, title: "The plan", kind: "canvas", createdAt: NOW, updatedAt: NOW };
const DIFF = "diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+hi\n";
const WAITING = {
  id: TASK,
  sessionId: OLDER,
  sessionTitle: "An older chat",
  title: "Say hello",
  instructions: "Say hello\n- add hello.txt",
  plan: ["add hello.txt"],
  state: "needs_you",
  stopping: false,
  progress: null,
  stepsDone: 1,
  alias: "coding",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  spendCapUsd: 2,
  spentUsd: null,
  repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" },
  projectTag: "warpcore",
  waiting: { kind: "proposal", summary: "Added hello.txt.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "pull_request" },
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: 65_000,
  createdAt: NOW,
  updatedAt: NOW,
};
const TRACE = [
  { type: "started" },
  { type: "step_started", step: 0, title: "Write the file" },
  { type: "proposal", step: 0, proposalId: "p", summary: "Added hello.txt.", diff: "" },
].map((event, at) => ({ seq: at + 1, at: NOW, event }));
const PROVIDERS = { providers: [{ id: "openrouter", label: "OpenRouter", keysUrl: "https://openrouter.ai/keys", connected: false, aliases: [{ alias: "draft", model: "openrouter/qwen/qwen3.6-35b-a3b" }] }], hidden: [], canEdit: true };

/** `quiet`: the task runs rather than waits, so no needs-you block takes the screen's primary from the top bar's create. */
type World = { spend?: { todayUsd: number; capUsd: number; warning: boolean; state: string }; aliases?: object[]; update?: boolean; quiet?: boolean };

/** The server, answered by address. Anything it has no answer for is a 404, as from the real one. */
async function serve(page: Page, world: World = {}) {
  const { spend = { todayUsd: 3.4, capUsd: 10, warning: false, state: "ok" }, aliases = [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } = world;
  const task = world.quiet ? { ...WAITING, state: "working", waiting: null, progress: { step: 1, of: 1 } } : WAITING;
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases });
    if (path === "/spend") return json({ spend: { ...spend, aliases: [] } });
    if (path === "/spend/caps") return json({ caps: { dailyUsd: 10, taskUsd: 2 } });
    if (path === "/providers") return json(PROVIDERS);
    if (path === "/sources") return json({ sources: [], keysAllowed: true });
    if (path === "/updates" && world.update) {
      return json({ status: { version: "0.1.0", enabled: true, off: null, autoCheck: true, state: "available", step: null, offered: "0.2.0", byHand: false, error: null, checkedAt: NOW, link: null, install: null, canReload: false, blockers: [], history: [] } });
    }
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") ? [] : SESSIONS });
    if (path === "/sessions/search") return json({ results: [] });
    // The one-doc read (Warpcore 13).
    if (path === `/docs/${DOC}`) return json({ doc: { ...CANVAS, sessionTitle: "An older chat", snippet: null } });
    if (path === "/docs") return json({ items: url.searchParams.get("kind") === "note" ? [] : [{ ...CANVAS, sessionTitle: "An older chat", snippet: null }] });
    if (path === "/tasks") {
      const sessionId = url.searchParams.get("sessionId");
      const state = url.searchParams.get("state");
      return json({ tasks: (!sessionId || sessionId === OLDER) && (!state || state === task.state) ? [task] : [], available: true });
    }
    if (path === `/tasks/${TASK}`) return json({ task, trace: TRACE });
    if (path === `/tasks/${TASK}/diff`) return json({ diff: DIFF });
    const chat = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path);
    const found = chat && SESSIONS.find((s) => s.id === chat[1]);
    if (found) {
      if (!chat[2]) return json({ session: found });
      if (chat[2] === "/messages") return json({ messages: [message(found.id, `Inside ${found.title}`)] });
      if (chat[2] === "/replies/active") return json({ reply: null });
      if (chat[2] === "/docs") return json({ docs: found.id === OLDER ? [CANVAS] : [] });
      if (chat[2] === "/tasks") return json({ tasks: found.id === OLDER ? [task] : [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
}

const bar = (page: Page) => page.locator('[data-slot="app-frame-top-bar"]');
const sections = (page: Page) => page.getByRole("navigation", { name: "Sections", exact: true });
const tab = (page: Page, name: string) => sections(page).getByRole("link", { name: new RegExp(`^${name}`) });
const settingsButton = (page: Page) => bar(page).getByRole("button", { name: /^Settings/ });
const searchButton = (page: Page) => bar(page).getByRole("button", { name: "Search", exact: true });
const spendStatus = (page: Page) => bar(page).locator('[data-slot="status-item"]');
const chatList = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const docsList = (page: Page) => page.getByRole("region", { name: "Docs" });
const tasksList = (page: Page) => page.getByRole("region", { name: "Tasks" });
const openTask = (page: Page) => page.getByRole("region", { name: "Task", exact: true });

type Section = "Chat" | "Docs" | "Tasks" | null;
/** Where the frame says the person is. It's true: one tab under a section, none on Search, Spend and Settings, which mark their own way in. */
async function expectPlace(page: Page, section: Section, also: "settings" | "spend" | "search" | null = null) {
  await expect(sections(page).locator('[aria-current="page"]')).toHaveCount(section ? 1 : 0);
  if (section) await expect(tab(page, section)).toHaveAttribute("aria-current", "page");
  if (also === "settings") await expect(settingsButton(page)).toHaveAttribute("aria-current", "page");
  else await expect(settingsButton(page)).not.toHaveAttribute("aria-current");
  if (also === "search") await expect(searchButton(page)).toHaveAttribute("aria-current", "page");
  else await expect(searchButton(page)).not.toHaveAttribute("aria-current");
  if (also === "spend") await expect(spendStatus(page)).toHaveAttribute("aria-current", "page");
  else await expect(spendStatus(page)).not.toHaveAttribute("aria-current");
}

const focused = (heading: Locator) => expect(heading).toBeFocused();

for (const size of [DESKTOP, MEDIUM]) {
  const medium = size.name === "medium";

  test.describe(`${size.name}, ${size.width} × ${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    /** Every address: where it lands, what proves it's there, and which section is marked. */
    const PLACES: { address: string; lands: string | RegExp; section: Section; also?: "settings" | "spend" | "search"; /** It opens the chat's panel, which is a sheet at medium width. */ panel?: true; /** It opens this form over the place. */ layer?: string; there: (page: Page) => Promise<unknown> }[] = [
      { address: "/", lands: `/c/${NEWEST}`, section: "Chat", there: (page) => expect(page.getByText("Inside The newest chat")).toBeVisible() },
      { address: "/new", lands: "/new", section: "Chat", there: (page) => expect(page.getByText("What's next?")).toBeVisible() },
      { address: `/c/${OLDER}`, lands: `/c/${OLDER}`, section: "Chat", there: (page) => expect(page.getByText("Inside An older chat")).toBeVisible() },
      // What stands beside a chat is in its address (U-10): beside it from 1024 px; at medium width the pane has the column.
      { address: `/c/${OLDER}?beside=task:${TASK}`, lands: `/c/${OLDER}?beside=task:${TASK}`, section: "Chat", there: (page) => expect(medium ? page.getByRole("complementary", { name: "Say hello" }) : page.getByText("Inside An older chat")).toBeVisible() },
      medium
        ? { address: "/chats", lands: "/chats", section: "Chat", there: (page) => expect(chatList(page).getByRole("link", { name: /An older chat/ })).toBeVisible() }
        : { address: "/chats", lands: `/c/${NEWEST}`, section: "Chat", there: (page) => expect(chatList(page).getByRole("link", { name: /An older chat/ })).toBeVisible() },
      { address: "/docs", lands: "/docs", section: "Docs", there: (page) => expect(docsList(page).getByRole("listitem")).toHaveCount(1) },
      // A doc's address is its own (Warpcore 13); an old link's ?chat= still opens it.
      { address: `/docs/${DOC}`, lands: `/docs/${DOC}`, section: "Docs", there: (page) => expect(page.getByRole("heading", { name: "The plan" })).toBeVisible() },
      { address: `/docs/${DOC}?chat=${OLDER}`, lands: `/docs/${DOC}?chat=${OLDER}`, section: "Docs", there: (page) => expect(page.getByRole("heading", { name: "The plan" })).toBeVisible() },
      { address: "/tasks", lands: "/tasks", section: "Tasks", there: (page) => expect(tasksList(page).getByRole("listitem")).toHaveCount(1) },
      // The New task form is a layer over the list, so its address becomes the list's.
      { address: "/tasks/new", lands: "/tasks", section: "Tasks", layer: "New task", there: (page) => expect(page.getByRole("dialog", { name: "New task" }).getByRole("textbox", { name: "Task" })).toBeFocused() },
      { address: `/tasks/${TASK}`, lands: `/tasks/${TASK}`, section: "Tasks", there: (page) => expect(openTask(page).getByRole("heading", { name: "Say hello" })).toBeVisible() },
      {
        address: `/tasks/${TASK}/review`,
        lands: `/tasks/${TASK}/review`,
        section: "Tasks",
        there: async (page) => {
          // The review is a screen of its own: the changes, and the way back to the task.
          await expect(openTask(page).getByRole("region", { name: "Changes" })).toBeInViewport();
          await expect(openTask(page).getByRole("region", { name: "Steps" })).toHaveCount(0);
        },
      },
      // Search is a place under no section: its own button is the one marked.
      { address: "/search?q=plan&in=docs", lands: "/search?q=plan&in=docs", section: null, also: "search", there: (page) => expect(page.getByRole("searchbox", { name: "Search tasks, docs, chats" })).toHaveValue("plan") },
      { address: "/search", lands: "/search", section: null, also: "search", there: (page) => expect(page.getByRole("searchbox", { name: "Search tasks, docs, chats" })).toBeFocused() },
      { address: "/spend", lands: "/spend", section: null, also: "spend", there: (page) => expect(page.getByRole("region", { name: "Spend", exact: true }).first().getByRole("group", { name: "Daily cap" })).toContainText("$10.00") },
      { address: "/settings", lands: "/settings", section: null, also: "settings", there: (page) => expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible() },
      { address: "/settings/models", lands: "/settings/models", section: null, also: "settings", there: (page) => focused(page.getByRole("heading", { name: "Models", exact: true })) },
      { address: "/settings/tasks", lands: "/settings/tasks", section: null, also: "settings", there: (page) => focused(page.getByRole("heading", { name: "Tasks", exact: true })) },
      { address: "/settings/appearance", lands: "/settings/appearance", section: null, also: "settings", there: (page) => focused(page.getByRole("heading", { name: "Appearance", exact: true })) },
      { address: "/settings/about", lands: "/settings/about", section: null, also: "settings", there: (page) => focused(page.getByRole("heading", { name: "About", exact: true })) },
      { address: "/settings/models/openrouter", lands: "/settings/models/openrouter", section: null, also: "settings", layer: "OpenRouter", there: (page) => expect(page.getByRole("dialog", { name: "OpenRouter" })).toBeVisible() },
    ];

    for (const place of PLACES) {
      test(`${place.address} loads, and the frame says where it is`, async ({ page }) => {
        await serve(page);
        await page.goto(place.address);
        await place.there(page);
        await expect(page).toHaveURL(place.lands);
        if (medium && place.panel) {
          // A sheet is on top, and the frame behind it is out of reach until it's closed.
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog", { name: "Context" })).toHaveCount(0);
        }
        if (place.layer) {
          // A form is on top, and the frame behind it is out of reach until it's closed.
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog", { name: place.layer })).toHaveCount(0);
        }
        await expectPlace(page, place.section, place.also ?? null);
        // The page itself never scrolls: each place scrolls inside the frame.
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
      });
    }

    test("the bare address opens the newest chat, and writes its address in place of its own", async ({ page }) => {
      await serve(page);
      await page.goto("/new");
      await expect(page.getByText("What's next?")).toBeVisible();
      const steps = await page.evaluate(() => window.history.length);
      await page.evaluate(() => window.location.assign("/"));
      await expect(page.getByText("Inside The newest chat")).toBeVisible();
      await expect(page).toHaveURL(`/c/${NEWEST}`);
      // One step for the visit, none for the bare address it stood in for.
      expect(await page.evaluate(() => window.history.length)).toBe(steps + 1);
      await page.goBack();
      await expect(page).toHaveURL("/new");
    });

    for (const [old, now, there] of [
      ["/library", "/docs", (page: Page) => expect(docsList(page).getByRole("listitem")).toHaveCount(1)],
      ["/settings/updates", "/settings/about", (page: Page) => focused(page.getByRole("heading", { name: "About", exact: true }))],
      // Back from a provider's sign-in page, as the server still sends the browser.
      ["/new?settings=providers&signin=connected", "/settings/models", (page: Page) => expect(page.locator("[data-sonner-toast]").filter({ hasText: "Connected OpenRouter" })).toBeVisible()],
      [`/c/${OLDER}?settings=providers&signin=failed`, "/settings/models", (page: Page) => focused(page.getByRole("heading", { name: "Models", exact: true }))],
    ] as const) {
      test(`the old address ${old} opens ${now}`, async ({ page }) => {
        await serve(page);
        await page.goto(old);
        await there(page);
        // Nothing of the old address is left, and the sign-in's answer is read once, then gone.
        await expect(page).toHaveURL(now);
      });
    }

    test("what used to open the Settings sheet at a place goes to that place's address", async ({ page }) => {
      // No model is connected, so the chat offers the way to connect one: once `openSettings("providers")`.
      // The first run's step was put away on this device (Warpcore U-26), so the app opens on the chat.
      await page.addInitScript(() => localStorage.setItem("warpcore.firstRun", "not-now"));
      await serve(page, { aliases: [] });
      await page.goto("/new");
      // The empty state's Connect: the Send line says why in words and holds no second one (Warpcore 15).
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await expect(page).toHaveURL("/settings/models");
      await focused(page.getByRole("heading", { name: "Models", exact: true }));
      await expectPlace(page, null, "settings");
      await page.goBack();
      await expect(page).toHaveURL("/new");
    });

    test("Back and Forward walk the pushed screens, one each, and the frame keeps up", async ({ page }) => {
      await serve(page);
      await page.goto(`/c/${OLDER}`);
      await expect(page.getByText("Inside An older chat")).toBeVisible();

      await tab(page, "Tasks").click();
      await expect(page).toHaveURL("/tasks");
      await tasksList(page).getByRole("listitem").first().getByRole("link", { name: "Say hello" }).click();
      await expect(page).toHaveURL(`/tasks/${TASK}`);
      await expect(openTask(page).getByRole("heading", { name: "Say hello" })).toBeVisible();
      await settingsButton(page).click();
      await expect(page).toHaveURL("/settings");
      await spendStatus(page).getByRole("link").click();
      await expect(page).toHaveURL("/spend");
      await tab(page, "Docs").click();
      await expect(page).toHaveURL("/docs");
      await expectPlace(page, "Docs");

      await page.goBack();
      await expect(page).toHaveURL("/spend");
      await expectPlace(page, null, "spend");
      await page.goBack();
      await expect(page).toHaveURL("/settings");
      await expectPlace(page, null, "settings");
      await page.goBack();
      await expect(page).toHaveURL(`/tasks/${TASK}`);
      await expect(openTask(page).getByRole("heading", { name: "Say hello" })).toBeVisible();
      await expectPlace(page, "Tasks");
      await page.goBack();
      await expect(page).toHaveURL("/tasks");
      // No task is open: at most the list's first row stands beside it (lane A, A3), with no way back.
      await expect(openTask(page).getByRole("button", { name: /^Back/ })).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(`/c/${OLDER}`);
      await expect(page.getByText("Inside An older chat")).toBeVisible();
      await expectPlace(page, "Chat");

      await page.goForward();
      await expect(page).toHaveURL("/tasks");
      await page.goForward();
      await expect(page).toHaveURL(`/tasks/${TASK}`);
      await expect(openTask(page).getByRole("heading", { name: "Say hello" })).toBeVisible();
      await expectPlace(page, "Tasks");
    });

    test("a task opened from the list closes back to the list; one opened from a link has the list behind it", async ({ page }) => {
      await serve(page);
      await page.goto("/tasks");
      await tasksList(page).getByRole("listitem").first().getByRole("link", { name: "Say hello" }).click();
      await expect(page).toHaveURL(`/tasks/${TASK}`);
      const steps = await page.evaluate(() => window.history.length);
      if (!medium) {
        // From 1024 px the list stands beside the task: choosing a row is the way, and no Back sits over the drawn head
        // (Desktop 01). The browser's Back still pops the screen.
        await expect(page.getByRole("button", { name: /^Back/ })).toHaveCount(0);
        await page.goBack();
        await expect(page).toHaveURL("/tasks");
        await page.goForward();
        await expect(page).toHaveURL(`/tasks/${TASK}`);
        // The review takes the whole content, so its head holds the way back to the task.
        await page.goto(`/tasks/${TASK}/review`);
        await expect(openTask(page).getByRole("region", { name: "Changes" })).toBeVisible();
        await expect(page.getByRole("button", { name: /^Back/ })).toHaveCount(1);
        await page.getByRole("button", { name: "Back to the task" }).click();
        await expect(page).toHaveURL(`/tasks/${TASK}`);
        await expect(openTask(page).getByRole("region", { name: "Steps" })).toBeVisible();
        await expect(tasksList(page).getByRole("listitem")).toHaveCount(1);
        return;
      }
      // The way back pops the screen, as the browser's Back does. Pushed at medium width it's the bar's button, and the only one.
      const back = bar(page).getByRole("button", { name: "Back", exact: true });
      await expect(page.getByRole("button", { name: /^Back/ })).toHaveCount(1);
      await back.click();
      await expect(page).toHaveURL("/tasks");
      expect(await page.evaluate(() => window.history.length)).toBe(steps);
      await page.goForward();
      await expect(page).toHaveURL(`/tasks/${TASK}`);

      // Arrived at straight from a link, there's no screen of this app behind it: it goes to the list, not out of the app.
      // The review's way back is the task; the task's is the list.
      await page.goto(`/tasks/${TASK}/review`);
      await expect(openTask(page).getByRole("region", { name: "Changes" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Back/ })).toHaveCount(1);
      await back.click();
      await expect(page).toHaveURL(`/tasks/${TASK}`);
      await expect(openTask(page).getByRole("region", { name: "Steps" })).toBeVisible();
      await back.click();
      await expect(page).toHaveURL("/tasks");
      await expect(tasksList(page).getByRole("listitem")).toHaveCount(1);
    });

    test("a sheet, a menu and a popover add no step, and Escape closes the one on top", async ({ page }) => {
      await serve(page);
      await page.goto(`/c/${OLDER}`);
      await expect(page.getByText("Inside An older chat")).toBeVisible();
      const steps = () => page.evaluate(() => window.history.length);
      const before = await steps();

      await page.locator("[data-model-picker]").click();
      await expect(page.getByRole("list", { name: "Who answers" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("list", { name: "Who answers" })).toHaveCount(0);

      if (medium) {
        // The chat's panel is a sheet here.
        await page.getByRole("button", { name: /^Show context/ }).click();
        const sheet = page.getByRole("dialog", { name: "Context" });
        await expect(sheet).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
      } else {
        await chatList(page).getByRole("listitem").first().getByRole("button", { name: "Conversation actions" }).click();
        await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menuitem", { name: "Rename" })).toHaveCount(0);
      }
      expect(await steps()).toBe(before);
      await expect(page).toHaveURL(`/c/${OLDER}`);
      await expect(page.getByText("Inside An older chat")).toBeVisible();
    });

    test("the create button follows the section, and opens the form that makes each", async ({ page }) => {
      await serve(page);
      await page.goto(`/c/${OLDER}`);
      const create = (name: string) => bar(page).getByRole("button", { name, exact: true });
      await expect(create("New chat")).toBeVisible();
      await tab(page, "Docs").click();
      await expect(create("New doc")).toBeVisible();
      await tab(page, "Tasks").click();
      await expect(create("New task")).toBeVisible();
      await settingsButton(page).click();
      await expect(create("New chat")).toBeVisible();

      // A task and a doc each have a form, which opens over the section and adds no step to go back through.
      await tab(page, "Tasks").click();
      const steps = await page.evaluate(() => window.history.length);
      await create("New task").click();
      const newTask = page.getByRole("dialog", { name: "New task" });
      await expect(newTask.getByRole("textbox", { name: "Task" })).toBeFocused();
      await expect(page).toHaveURL("/tasks");
      // Outside any chat it starts on a new one.
      await expect(newTask.getByRole("button", { name: "Chat New chat" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(newTask).toHaveCount(0);
      await expect(create("New task")).toBeFocused();

      await tab(page, "Docs").click();
      await create("New doc").click();
      const newDoc = page.getByRole("dialog", { name: "New doc" });
      await expect(newDoc.getByRole("button", { name: "Create canvas" })).toBeVisible();
      await expect(page).toHaveURL("/docs");
      await newDoc.getByRole("button", { name: "Cancel" }).click();
      await expect(newDoc).toHaveCount(0);
      expect(await page.evaluate(() => window.history.length)).toBe(steps + 1);

      await settingsButton(page).click();
      await create("New chat").click();
      await expect(page).toHaveURL("/new");
      await expect(page.getByText("What's next?")).toBeVisible();
    });

    test("Ctrl + comma opens Settings, and Ctrl + backslash shows and hides the chat list", async ({ page }) => {
      await serve(page);
      await page.goto(`/c/${OLDER}`);
      await expect(page.getByText("Inside An older chat")).toBeVisible();
      if (medium) {
        await page.keyboard.press("Control+\\");
        await expect(page).toHaveURL("/chats");
        await expect(chatList(page)).toBeVisible();
        await page.keyboard.press("Control+\\");
        await expect(page).toHaveURL(`/c/${OLDER}`);
      } else {
        await expect(chatList(page)).toBeVisible();
        await page.keyboard.press("Control+\\");
        await expect(chatList(page)).toHaveCount(0);
        await page.keyboard.press("Control+\\");
        await expect(chatList(page)).toBeVisible();
      }
      // From inside the message box too.
      await page.getByRole("textbox", { name: "Message" }).focus();
      await page.keyboard.press("Control+,");
      await expect(page).toHaveURL("/settings");
      await expectPlace(page, null, "settings");
    });

    test("the sections can be walked with the arrow keys", async ({ page }) => {
      await serve(page);
      await page.goto("/tasks");
      await tab(page, "Tasks").focus();
      await page.keyboard.press("ArrowLeft");
      await expect(tab(page, "Docs")).toBeFocused();
      await page.keyboard.press("Home");
      await expect(tab(page, "Chat")).toBeFocused();
      await page.keyboard.press("End");
      await expect(tab(page, "Tasks")).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL("/docs");
    });

    for (const theme of ["light", "dark"] as const) {
      test(`the bar with everything in it reads, fits and passes axe, ${theme}`, async ({ page }) => {
        await page.addInitScript((chosen) => localStorage.setItem("warpcore.theme", chosen), theme);
        await serve(page, { spend: { todayUsd: 10, capUsd: 10, warning: true, state: "paused" }, update: true });
        await page.goto("/tasks");
        await expect(tasksList(page).getByRole("listitem")).toHaveCount(1);
        // How many tasks need you, the spend paused, and an update on offer.
        await expect(tab(page, "Tasks")).toHaveAccessibleName("Tasks, 1 needs you");
        await expect(tab(page, "Tasks").locator('[data-slot="nav-mark"][data-tone="needs-you"]')).toBeVisible();
        await expect(spendStatus(page)).toHaveAttribute("data-tone", "critical");
        await expect(spendStatus(page).getByRole("link")).toHaveAccessibleName("Spend // paused // $10.00 of $10.00");
        await expect(settingsButton(page)).toHaveAccessibleName("Settings, update ready");
        await expect(bar(page).getByRole("button", { name: "New task", exact: true })).toBeVisible();

        // In order along the bar, none of it cut off, and the spend never hidden.
        const boxes = [];
        for (const part of [tab(page, "Chat"), tab(page, "Docs"), tab(page, "Tasks"), spendStatus(page), bar(page).getByRole("button", { name: "New task", exact: true }), settingsButton(page)]) {
          await expect(part).toBeInViewport({ ratio: 1 });
          boxes.push((await part.boundingBox())!);
        }
        for (let at = 1; at < boxes.length; at++) expect(boxes[at]!.x).toBeGreaterThanOrEqual(boxes[at - 1]!.x + boxes[at - 1]!.width);
        const edge = (await bar(page).boundingBox())!;
        expect(edge.x).toBe(medium ? 24 : 48);
        expect(edge.x + edge.width).toBe(size.width - (medium ? 24 : 48));
        await page.evaluate(() => document.fonts.ready);
        await expectNoBlockingViolations(page);
      });
    }
  });
}

test.describe("the Chat tab", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("goes back to the chat last open after Settings, not to the newest (Warpcore 3)", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OLDER}`);
    await expect(page.getByText("Inside An older chat")).toBeVisible();
    await settingsButton(page).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(tab(page, "Chat")).toHaveAttribute("href", `/c/${OLDER}`);
    await tab(page, "Chat").click();
    await expect(page).toHaveURL(`/c/${OLDER}`);
    await expect(page.getByText("Inside An older chat")).toBeVisible();
  });
});

test.describe("as the bar runs out of room", () => {
  test("it gives up the status's words, the wordmark, the button's word, then the tabs' words, and never the spend", async ({ page }) => {
    await page.setViewportSize({ width: 1023, height: 900 });
    // Nothing waits: the top bar's New task is the screen's primary, with its word to give up.
    await serve(page, { spend: { todayUsd: 8.2, capUsd: 10, warning: true, state: "warning" }, quiet: true });
    await page.goto("/tasks");
    await expect(tasksList(page).getByRole("listitem")).toHaveCount(1);
    const full = spendStatus(page).locator('[data-slot="status-item-text"]');
    const short = spendStatus(page).locator('[data-slot="status-item-short"]');
    const wordmark = bar(page).locator('[data-slot="app-lockup-name"]');
    const word = bar(page).locator('[data-slot="app-frame-top-bar-action"]');
    const label = tab(page, "Docs").locator('[data-slot="top-tab-label"]');
    const hidden = (part: Locator) => part.evaluate((el) => !el.checkVisibility() || el.getBoundingClientRect().width <= 1);

    await expect(full).toBeVisible();
    let given = 0;
    for (let width = 1023; width >= 600; width -= 20) {
      await page.setViewportSize({ width, height: 900 });
      // The bar fits itself after the resize.
      await expect.poll(() => bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const now = [await hidden(full), await hidden(wordmark), await hidden(word), await hidden(label)];
      // In that order: nothing later goes before something earlier has.
      for (let at = 1; at < now.length; at++) if (now[at]) expect(now[at - 1], `at ${width} px`).toBe(true);
      given = Math.max(given, now.filter(Boolean).length);
      // The spend is always there, in words or as the amount, and always the way into Spend.
      await expect(now[0] ? short : full).toBeVisible();
      await expect(spendStatus(page).getByRole("link")).toHaveAccessibleName("Spend // near cap // $8.20 of $10.00");
      // Every control keeps its name, whatever it gave up.
      await expect(bar(page).getByRole("button", { name: "New task", exact: true })).toBeVisible();
      await expect(tab(page, "Docs")).toHaveAccessibleName("Docs");
      expect((await bar(page).boundingBox())!.x).toBe(24);
    }
    // By 600 px it has given something up.
    expect(given).toBeGreaterThan(0);
  });
});
