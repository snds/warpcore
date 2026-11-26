import { Server } from "@hocuspocus/server";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { WebSocket } from "ws";
import { expectNoBlockingViolations } from "./support/axe";

/**
 * The chat workspace's context panel (Warpcore U-09): what belongs to a chat, beside it. Four tabs,
 * always all four; three states beside the chat (open, the rail it starts as, hidden), kept on the
 * device; a sheet narrower than that. The task's own screens are in tasks.e2e.ts and the editor's in
 * canvas.e2e.ts; these are about the panel holding them. Its widths and the drag are in panes.e2e.ts.
 */
const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const LATER = new Date(60_000).toISOString();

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
  [FIRST]: [
    message(FIRST, 1, "user"),
    // A page in a reply: an artifact, but not counted (only the loaded messages are known).
    message(FIRST, 2, "assistant", { content: "Here's a page.\n\n```html\n<title>Flow</title><p>Hi</p>\n```", model: "ollama_chat/qwen3-coder:30b", routing: "primary", inputTokens: 1234, outputTokens: 9, costUsd: "0", createdAt: LATER }),
  ],
  [SECOND]: [message(SECOND, 1, "user"), message(SECOND, 2, "assistant", { model: "anthropic/claude-sonnet-5-5", routing: "fallback", inputTokens: 50, outputTokens: 9, costUsd: "0.0300" })],
};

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
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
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
const question = (text: string) => ({ kind: "question", question: text, permission: true, expiresInMs: 29 * 60_000 });
const proposal = (files: { path: string; change: string }[]) => ({ kind: "proposal", summary: "Done.", files, applyBlocked: null, applyAs: null });
const DOC = "44444444-4444-4444-8444-444444444444";
const plan = { id: DOC, sessionId: FIRST, title: "The plan", kind: "canvas", createdAt: NOW, updatedAt: NOW };

type Has = { tasks?: Record<string, unknown>[]; docs?: object[]; available?: boolean; diffs?: Record<string, string>; sources?: object[] };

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
    for (const m of waiting.splice(0)) upstream.send(m);
  });
  upstream.on("message", (data: Buffer) => route.send(data));
  upstream.on("close", () => void route.close().catch(() => {}));
  upstream.on("error", () => {});
  route.onMessage((m) => {
    if (upstream.readyState === WebSocket.OPEN) upstream.send(m);
    else waiting.push(m);
  });
  route.onClose(() => upstream.close());
}

/** The chat, holding these tasks and docs, with the panel as the device last left it. */
async function open(page: Page, { path = `/c/${FIRST}`, theme, kept, has = {} }: { path?: string; theme?: "light" | "dark"; kept?: { state?: string; tab?: string }; has?: Has } = {}) {
  const state = { tasks: has.tasks ?? [], docs: [...(has.docs ?? [])], made: [] as unknown[], madeDocs: [] as { title: string; kind: string }[] };
  await page.addInitScript(
    ([t, s, tab]) => {
      if (t) localStorage.setItem("warpcore.theme", t);
      if (s) localStorage.setItem("warpcore.context", s);
      if (tab) localStorage.setItem("warpcore.contextTab", tab);
    },
    [theme ?? null, kept?.state ?? null, kept?.tab ?? null] as const,
  );
  await page.routeWebSocket("**/api/docs/sync", pipe);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "coding", description: "Code", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: SESSIONS } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: SESSIONS.find((s) => r.request().url().endsWith(s.id)) } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: MESSAGES[r.request().url().split("/sessions/")[1]!.slice(0, 36)] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { docs: r.request().url().includes(FIRST) ? state.docs : [] } });
    const asked = r.request().postDataJSON() as { title: string; kind: string };
    state.madeDocs.push(asked);
    const created = { ...plan, id: "55555555-5555-4555-8555-555555555555", title: asked.title, kind: asked.kind };
    state.docs.push(created);
    return r.fulfill({ status: 201, json: { doc: created } });
  });
  await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: has.sources ?? [], keysAllowed: true } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const url = new URL(r.request().url());
    const wanted = url.searchParams.get("state");
    const of = url.searchParams.get("sessionId");
    return r.fulfill({ json: { tasks: state.tasks.filter((t) => (!wanted || t.state === wanted) && (!of || t.sessionId === of)), available: has.available ?? true } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => {
    const found = state.tasks.find((t) => r.request().url().endsWith(String(t.id)));
    return r.fulfill({ json: { task: found, trace: [{ seq: 1, at: NOW, event: { type: "started" } }] } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => {
    const id = r.request().url().split("/tasks/")[1]!.slice(0, 36);
    const diff = has.diffs?.[id];
    return diff === undefined ? r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No diff." } } }) : r.fulfill({ json: { diff } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/tasks$/, (r) => {
    const body = r.request().postDataJSON() as { instructions: string; repo: object };
    state.made.push(body);
    const created = { ...taskOf(9, { instructions: body.instructions, repo: body.repo, title: "Say hello" }), id: TASK };
    state.tasks = [created, ...state.tasks];
    return r.fulfill({ status: 201, json: { task: created } });
  });
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return state;
}

/** The panel beside the chat, in whatever state it is: `data-state` says which. */
const panel = (page: Page) => page.locator('[data-slot="context-panel"]');
/** The Tasks tab's folded Ended section's toggle. */
const endedToggle = (page: Page) => page.getByRole("tabpanel").getByRole("region", { name: "Ended" }).getByRole("button").first();
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const body = (page: Page) => page.getByRole("tabpanel");
const sheet = (page: Page) => page.locator("[data-context-sheet]");
const showContext = (page: Page) => page.getByRole("button", { name: /^Show context/ });
/** The phone's chat head: the whole head is one button. */
const chatMenu = (page: Page) => page.getByRole("button", { name: /Chat menu$/ });
const chatSheet = (page: Page) => page.locator("[data-chat-sheet]");
/** A row of the Chat sheet's "This chat": who-answers, tasks, artifacts, envs, files. */
const chatRow = (page: Page, row: string) => chatSheet(page).locator(`[data-row="${row}"]`).getByRole("button");
const strip = (page: Page) => page.locator("[data-context-strip]");
/** The pane beside the chat (U-10): a complementary region named by its title. */
const besidePane = (page: Page, title: string) => page.getByRole("complementary", { name: title, exact: true });
const besidePaneGone = (page: Page) => expect(page.locator("[data-beside]")).toHaveCount(0);

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("starts as the rail, opens, collapses, hides and comes back, remembering each on the device", async ({ page }) => {
    await open(page);
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
    // All four tabs, as rail items. Their counts wait on Unicron (label in name); the open tabs carry them.
    for (const name of ["Tasks", "Artifacts", "Envs", "Files"]) await expect(panel(page).getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
    await expect(showContext(page)).toHaveCount(0);

    await page.getByRole("button", { name: "Expand context" }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(page.getByRole("tablist", { name: "Context" }).getByRole("tab")).toHaveCount(4);
    await expect(tab(page, "Tasks")).toBeFocused();
    const conversation = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(conversation.x + conversation.width);
    // Edge to edge: the panel's ground and its rule run the columns' full height, not 24 in from each end.
    const columns = (await page.locator('[data-slot="app-frame-columns"]').boundingBox())!;
    const pane = (await panel(page).locator("..").boundingBox())!;
    expect(Math.abs(pane.y - columns.y)).toBeLessThan(1);
    expect(Math.abs(pane.y + pane.height - (columns.y + columns.height))).toBeLessThan(1);
    await page.reload();
    await expect(panel(page)).toHaveAttribute("data-state", "open");

    await page.getByRole("button", { name: "Collapse context" }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
    await expect(page.getByRole("button", { name: "Expand context" })).toBeFocused();

    // The rail is its tiles alone: Expand, then the tabs, one shape (Sean, 2026-11-25). No second control at its foot.
    await expect(page.getByRole("button", { name: "Hide context" })).toHaveCount(0);
    const tiles = panel(page).locator('[data-slot="rail-item"]');
    const first = (await tiles.first().boundingBox())!;
    const last = (await tiles.last().boundingBox())!;
    expect([last.width, last.height]).toEqual([first.width, first.height]);

    // A chat kept hidden on the device: Show context in the head brings it back.
    await open(page, { kept: { state: "hidden" } });
    await expect(panel(page)).toHaveCount(0);
    await showContext(page).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(tab(page, "Tasks")).toBeFocused();
  });

  test("the chat has even gutters on both sides, open or as the rail", async ({ page }) => {
    for (const state of ["open", "rail"]) {
      await open(page, { kept: { state } });
      const gaps = await page.evaluate(() => {
        const conversation = document.querySelector('[aria-label="Conversation"]')!;
        const column = conversation.closest('[data-slot="app-frame-column"]')!.getBoundingClientRect();
        const divider = document.querySelector('[data-slot="context-panel"]')!.parentElement!.getBoundingClientRect();
        const reading = conversation.getBoundingClientRect();
        return { left: reading.left - column.left, right: divider.left - reading.right };
      });
      // Sean, 2026-11-25: the chat sat 16 from its left edge and 37 from the panel's rule. Within 4: the column keeps a few px for its focus ring.
      expect(Math.abs(gaps.left - gaps.right), `${state}: ${JSON.stringify(gaps)}`).toBeLessThanOrEqual(4);
    }
  });

  test("Cmd or Ctrl + period opens it and puts it back, and each project keeps its own", async ({ page }) => {
    const A = "aaaaaaaa-0000-4000-8000-00000000000a";
    const B = "bbbbbbbb-0000-4000-8000-00000000000b";
    await open(page);
    // The two chats in two projects.
    const inProjects = SESSIONS.map((s) => ({ ...s, projectId: s.id === FIRST ? A : B }));
    await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: inProjects } }));
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: inProjects.find((s) => r.request().url().endsWith(s.id)) } }));
    await page.reload();
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
    await page.getByRole("textbox", { name: "Message" }).focus();
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(panel(page)).toHaveAttribute("data-state", "open");

    // A project not seen yet starts as the last one was left; then it keeps its own.
    await page.goto(`/c/${SECOND}`);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(panel(page)).toHaveAttribute("data-state", "rail");

    await page.goto(`/c/${FIRST}`);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await page.goto(`/c/${SECOND}`);
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
  });

  test("a rail item opens the panel on its own tab", async ({ page }) => {
    await open(page);
    await panel(page).getByRole("button", { name: /^Files/ }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(tab(page, "Files")).toHaveAttribute("aria-selected", "true");
    await expect(body(page)).toContainText("No files yet.");
  });

  test("the tabs are a tablist: the arrow keys move, and the panel follows", async ({ page }) => {
    await open(page, { kept: { state: "open" } });
    await tab(page, "Tasks").focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(page, "Artifacts")).toBeFocused();
    await expect(tab(page, "Artifacts")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(tab(page, "Files")).toHaveAttribute("aria-selected", "true");
    // The tab is kept on the device too.
    await page.reload();
    await expect(tab(page, "Files")).toHaveAttribute("aria-selected", "true");
  });

  test("changing state doesn't rebuild the conversation", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
    await page.getByRole("region", { name: "Conversation" }).evaluate((el) => el.setAttribute("data-kept", "yes"));
    await page.getByRole("button", { name: "Expand context" }).click();
    await page.getByRole("button", { name: "Collapse context" }).click();
    await page.getByRole("button", { name: "Expand context" }).click();
    await expect(page.getByRole("region", { name: "Conversation" })).toHaveAttribute("data-kept", "yes");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
  });

  test("each tab says when it has nothing, and shows no count of 0", async ({ page }) => {
    await open(page, { path: `/c/${SECOND}`, kept: { state: "open" } });
    for (const name of ["Tasks", "Artifacts", "Envs", "Files"]) await expect(tab(page, name)).toHaveText(name);
    await expect(body(page)).toContainText("Tasks · 0");
    await expect(body(page)).toContainText("No tasks in this chat.");
    await expect(body(page).getByRole("button", { name: "New task" })).toHaveCount(1);
    await tab(page, "Artifacts").click();
    // The page in this chat's reply is the only thing it made, and that's another chat's: here, nothing.
    await expect(body(page)).toContainText("Artifacts · 0");
    await expect(body(page)).toContainText("Nothing made yet.");
    await expect(body(page).getByRole("button", { name: "New canvas" })).toHaveCount(1);
    // Envs is never empty: who answered, the project, and where tasks may download from.
    await tab(page, "Envs").click();
    await expect(body(page).getByRole("region", { name: "Model" })).toContainText("Alias");
    await expect(body(page).getByRole("region", { name: "This chat" })).toContainText("Project");
    await expect(body(page).getByRole("region", { name: "Repository" })).toHaveCount(0);
    await expect(body(page).getByRole("region", { name: "Workspace" })).toHaveCount(0);
    await expect(body(page).getByRole("list", { name: "Download sources" })).toContainText("npm registry");
    await tab(page, "Files").click();
    await expect(body(page)).toContainText("Files · 0");
    await expect(body(page)).toContainText("No files yet.");
  });

  test("a tab's count is what it lists: tasks not ended; canvases, notes and diffs but not pages; each file once", async ({ page }) => {
    const context = { state: "attached", skills: ["readme"], files: [{ path: "docs/a.md", tokens: 2400 }, { path: "src/b.ts", tokens: 300 }], tokens: 2700, left: ["docs/c.md", "docs/d.md"] };
    await open(page, {
      kept: { state: "open" },
      has: {
        docs: [plan, { ...plan, id: "66666666-6666-4666-8666-666666666666", title: "A reminder", kind: "note" }],
        tasks: [
          taskOf(1, { state: "needs_you", waiting: proposal([{ path: "src/b.ts", change: "modified" }, { path: "src/e.ts", change: "added" }]), context }),
          taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }),
          taskOf(3, { state: "planned" }),
          taskOf(4, { state: "done", resolution: "applied" }),
        ],
        diffs: { "aaaaaaaa-aaaa-4aaa-8aaa-000000000004": "diff --git a/old.ts b/old.ts\ndeleted file mode 100644\n" },
      },
    });
    // Three not ended; the page in the reply isn't an artifact that counts. The ended one is folded away under Ended.
    await expect(tab(page, "Tasks")).toHaveText("Tasks 3");
    await expect(body(page).locator("[data-task]")).toHaveCount(2);
    await expect(endedToggle(page)).toHaveText(/Ended/);
    await expect(tab(page, "Artifacts")).toHaveText("Artifacts 4");
    await tab(page, "Artifacts").click();
    await expect(body(page).getByRole("region", { name: "Canvases" })).toContainText("The plan");
    await expect(body(page).getByRole("region", { name: "Canvases" })).toContainText("Canvas · edited");
    await expect(body(page).getByRole("region", { name: "Notes" })).toContainText("A reminder");
    // Two diffs: the waiting proposal (its diff unread here, so the proposal's files) and the applied one, measured.
    const diffs = body(page).getByRole("list", { name: "Diffs" });
    await expect(diffs.locator("[data-diff]")).toHaveCount(2);
    await expect(diffs.locator('[data-diff="aaaaaaaa-aaaa-4aaa-8aaa-000000000004"]')).toContainText("Diff · 1 file · +0 \u22120");
    await expect(diffs.locator('[data-diff="aaaaaaaa-aaaa-4aaa-8aaa-000000000001"]')).toContainText("Diff · 2 files");
    // The page is listed, but not counted: no version text anywhere.
    await expect(body(page).getByRole("list", { name: "Pages in view" }).locator("[data-page]")).toHaveCount(1);
    await expect(body(page).getByRole("list", { name: "Pages in view" })).toContainText("Flow");
    await expect(body(page).getByRole("list", { name: "Pages in view" })).toContainText("HTML · 1 line");
    await expect(body(page)).not.toContainText(/\bv\d/);

    // Files: read a.md and b.ts, changed b.ts, e.ts and old.ts: four paths, b.ts once.
    await tab(page, "Files").click();
    await expect(tab(page, "Files")).toHaveText("Files 4");
    await expect(body(page).getByRole("region", { name: "Read by tasks" }).locator("[data-path]")).toHaveCount(2);
    await expect(body(page).getByRole("region", { name: "Read by tasks" })).toContainText("~2k");
    await expect(body(page).getByRole("region", { name: "Read by tasks" })).toContainText("readme");
    await body(page).getByRole("button", { name: "2 more didn't fit" }).click();
    await expect(body(page).getByRole("list", { name: "Didn't fit" })).toContainText("docs/c.md");
    const changed = body(page).getByRole("region", { name: "Changed by tasks" });
    await expect(changed.locator("[data-path]")).toHaveCount(3);
    await expect(changed.locator('[data-path="src/e.ts"]')).toContainText("Added");
    await expect(changed.locator('[data-path="old.ts"]')).toContainText("Deleted");
    // A changed file opens its task's diff beside the chat (U-10).
    await changed.locator('[data-path="src/e.ts"]').getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=diff:aaaaaaaa-aaaa-4aaa-8aaa-000000000001$`));
  });

  test("says why a task read nothing from the workspace", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "files" }, has: { tasks: [taskOf(1, { context: { state: "locked", skills: [], files: [], tokens: 0, left: [] } })] } });
    await expect(body(page)).toContainText("Workspace locked. Unlock it, then edit the task to pick again.");
  });

  test("the Tasks tab is live while one of this chat's tasks runs, in the rail too", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 })] } });
    await expect(panel(page).getByRole("button", { name: /^Tasks/ })).toHaveAttribute("data-state", "live");
    await expect(panel(page).getByRole("button", { name: /^Artifacts/ })).toHaveAttribute("data-state", "default");
  });

  test("Envs describes the chat that's open, and changes with it", async ({ page }) => {
    const sources = [
      { id: "77777777-7777-4777-8777-777777777771", name: "Company registry", url: "https://npm.example.com/", projects: ["warpcore"], keyHeader: "Authorization", createdAt: NOW },
      { id: "77777777-7777-4777-8777-777777777772", name: "Docs mirror", url: "https://docs.example.com/mirror", projects: [], keyHeader: null, createdAt: NOW },
      { id: "77777777-7777-4777-8777-777777777773", name: "Vale only", url: "https://vale.example.com/", projects: ["vale"], keyHeader: null, createdAt: NOW },
    ];
    const context = { state: "attached", skills: [], files: [{ path: "docs/a.md", tokens: 2400 }], tokens: 2400, left: [] };
    await open(page, { kept: { state: "open", tab: "envs" }, has: { sources, tasks: [taskOf(1, { state: "done", context, repo: { remote: "https://github.com/snds/lockdown.git", baseRef: "main" } })] } });
    const model = body(page).getByRole("region", { name: "Model" });
    // The route first: where the last reply came from (it was "The last reply left your desktop").
    await expect(model.locator('[data-slot="field-row"]').first()).toContainText("Your desktop");
    await expect(model).toContainText("qwen3-coder:30b");
    await expect(model).toContainText("1,234 tokens");
    await expect(model.getByRole("link", { name: "Spend" })).toHaveAttribute("href", "/spend");
    await expect(body(page).getByRole("region", { name: "This chat" })).toContainText("warpcore");
    const repo = body(page).getByRole("region", { name: "Repository" });
    await expect(repo).toContainText("snds/lockdown");
    await expect(repo).toContainText("From this chat's latest task.");
    await expect(body(page).getByRole("region", { name: "Workspace" })).toContainText("Attached · 1 file");
    // npm first, then the sources for every project and this chat's, each with its risk in words.
    const list = body(page).getByRole("list", { name: "Download sources" });
    await expect(list.locator("[data-source]")).toHaveCount(3);
    await expect(list.locator("[data-source]").first()).toContainText("npm registry");
    await expect(list).toContainText("npm.example.com");
    await expect(list).toContainText("Higher risk");
    await expect(list).not.toContainText("Vale only");
    await expect(body(page)).not.toContainText(/Machines|This Mac/);

    await page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: /In the cloud/ }).click();
    await expect(body(page).getByRole("region", { name: "Model" })).toContainText("Cloud, as a fallback");
    await expect(body(page).getByRole("region", { name: "Model" })).toContainText("$0.03");
    await expect(body(page).getByRole("region", { name: "This chat" })).toContainText("None");
    await expect(body(page).getByRole("region", { name: "Repository" })).toHaveCount(0);
    await expect(body(page).getByRole("list", { name: "Download sources" }).locator("[data-source]")).toHaveCount(2);
    await body(page).getByRole("button", { name: "Manage" }).click();
    await expect(page).toHaveURL(/\/settings\/tasks$/);
  });

  test("Envs' Change opens the Project dialog for this chat", async ({ page }) => {
    let patched: unknown = null;
    await open(page, { kept: { state: "open", tab: "envs" } });
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
      if (r.request().method() !== "PATCH") return r.fallback();
      patched = r.request().postDataJSON();
      return r.fulfill({ json: { session: { ...SESSIONS[0], projectTag: "lockdown" } } });
    });
    await body(page).getByRole("region", { name: "This chat" }).getByRole("button", { name: "Change" }).click();
    const dialog = page.getByRole("dialog", { name: "Project" });
    await dialog.getByRole("textbox", { name: "Project" }).fill("lockdown");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
    expect(patched).toEqual({ projectTag: "lockdown" });
  });

  test("isn't there for a chat that doesn't exist yet", async ({ page }) => {
    await open(page, { path: "/new", kept: { state: "open" } });
    await expect(panel(page)).toHaveCount(0);
    await expect(showContext(page)).toHaveCount(0);
    await page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: /On the desktop/ }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
  });

  test("one place stays marked whatever's beside the messages: the open chat", async ({ page }) => {
    await open(page, { kept: { state: "open" } });
    await expect(page.getByRole("navigation", { name: "Places", exact: true }).locator('[aria-current="page"]')).toHaveCount(1);
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["folded Duo", 382, 580],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("covers the screen, with the same four tabs, and a way back to where you were", async ({ page }) => {
      await open(page);
      await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
      await chatMenu(page).click();
      await chatRow(page, "tasks").click();
      await expect(sheet(page)).toBeVisible();
      const box = (await sheet(page).boundingBox())!;
      expect(box.width).toBe(width);
      await expect(sheet(page).getByRole("radiogroup", { name: "Context tabs" }).getByRole("radio")).toHaveCount(4);
      await sheet(page).getByRole("radio", { name: /^Envs/ }).click();
      await expect(sheet(page)).toContainText("Your desktop");
      await sheet(page).getByRole("button", { name: "Close" }).click();
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
    });
  });
}

test.describe("an iPad in portrait", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("is a side sheet from the focus head, and doesn't come back open by itself", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await showContext(page).click();
    // From the right edge, once it has slid in.
    await expect.poll(async () => Math.round((await sheet(page).boundingBox())!.x + (await sheet(page).boundingBox())!.width)).toBe(820);
    expect((await sheet(page).boundingBox())!.width).toBeLessThan(820);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("turned sideways, the sheet goes and the panel stands beside the chat as it was kept", async ({ page }) => {
    await open(page);
    await showContext(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(sheet(page)).toHaveCount(0);
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
  });
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme}`, () => {
    test.describe("laptop", () => {
      test.use({ viewport: { width: 1440, height: 900 } });
      const tasks = [taskOf(1, { state: "needs_you", waiting: question("Can I install vitest?"), updatedAt: NOW }), taskOf(2, { state: "needs_you", waiting: question("And jsdom?"), updatedAt: LATER }), taskOf(3, { state: "working", progress: { step: 1, of: 2 } }), taskOf(4, { state: "done" })];
      for (const name of ["Tasks", "Artifacts", "Envs", "Files"]) {
        test(`open on ${name}`, async ({ page }) => {
          await open(page, { path: `/c/${FIRST}`, theme, kept: { state: "open", tab: name.toLowerCase() }, has: { tasks, docs: [plan] } });
          await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
          await expectNoBlockingViolations(page);
        });
      }
      test("the rail", async ({ page }) => {
        await open(page, { theme, has: { tasks } });
        await expect(panel(page)).toHaveAttribute("data-state", "rail");
        await expectNoBlockingViolations(page);
      });
      test("hidden, with the focus head", async ({ page }) => {
        await open(page, { theme, kept: { state: "hidden" } });
        await expect(showContext(page)).toBeVisible();
        await expectNoBlockingViolations(page);
      });
    });

    test.describe("phone", () => {
      test.use({ viewport: { width: 390, height: 844 } });
      for (const name of ["Tasks", "Artifacts", "Envs", "Files"]) {
        test(`the context sheet on ${name}`, async ({ page }) => {
          await open(page, { theme, has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 } }), taskOf(4, { state: "done", resolution: "applied" })], docs: [plan] } });
          await chatMenu(page).click();
          await chatRow(page, name.toLowerCase()).click();
          await expect(sheet(page).getByRole("radio", { name: new RegExp(`^${name}`) })).toBeChecked();
          // The Chat sheet fades out as the context sheet comes in: axe reads its half-faded words as low contrast.
          await expect(page.locator("[data-chat-sheet]")).toHaveCount(0);
          await expectNoBlockingViolations(page);
        });
      }
      test("the Chat sheet", async ({ page }) => {
        await open(page, { path: `/c/${SECOND}`, theme });
        await chatMenu(page).click();
        await expect(chatSheet(page)).toBeVisible();
        await expectNoBlockingViolations(page);
      });
      test("a thread's rows and its apps menu", async ({ page }) => {
        await open(page, { theme, has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 } })] } });
        await page.getByRole("button", { name: "Tabs: Home, Board, Projects, Chats" }).click();
        await expect(page.getByRole("menu")).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
        await expectNoBlockingViolations(page);
      });
    });
  });
}

/**
 * What a chat has made, in its panel: its tasks and its canvases. Moved in by F4 and kept, for the
 * tabs that now hold them.
 */
test.describe("this chat's tasks and canvases", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const editor = (page: Page) => page.locator(".bn-editor");

  test("Tasks: the oldest waiting task's block, the other waiting ones as rows, this chat's own, and other chats' under Elsewhere", async ({ page }) => {
    await open(page, {
      kept: { state: "open" },
      has: {
        tasks: [
          taskOf(1, { state: "done", stepsDone: 2, elapsedMs: 65_000, outcome: "Changes rejected.", resolution: "rejected" }),
          taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }),
          taskOf(3, { state: "needs_you", waiting: question("Can I install vitest?"), updatedAt: NOW }),
          taskOf(5, { state: "needs_you", waiting: proposal([{ path: "a.ts", change: "added" }]), updatedAt: LATER }),
          taskOf(6, { state: "planned" }),
          // Another chat's: running, so it's listed under Elsewhere, and never as this chat's.
          taskOf(4, { sessionId: SECOND, sessionTitle: "In the cloud", state: "working" }),
        ],
      },
    });
    // The block: the task that has waited longest, with its question in place. It's the screen's one needs-you.
    await expect(body(page).locator('[data-needs-you="question"]')).toContainText("Can I install vitest?");
    await expect(body(page).locator('[data-needs-you="question"]')).toHaveAttribute("data-more", "1");
    // The other waiting task: an ordinary row, its button saying what it opens.
    const waiting = body(page).getByRole("list", { name: "Waiting on you" });
    await expect(waiting.locator("[data-task]")).toHaveCount(1);
    await expect(waiting.getByRole("button", { name: "Review" })).toBeVisible();
    // This chat's own: planned, running. The ended one folds away under Ended, like a resolved thread (Sean, 2026-11-25).
    const here = body(page).getByRole("list", { name: "This chat" });
    await expect(here.locator("[data-task]")).toHaveCount(2);
    await expect(here.locator("[data-task]").nth(0)).toHaveAttribute("data-state", "planned");
    await expect(here.locator("[data-task]").nth(1)).toHaveAttribute("data-state", "working");
    await expect(body(page).getByRole("list", { name: "Ended" })).toHaveCount(0);
    await endedToggle(page).click();
    await expect(body(page).getByRole("list", { name: "Ended" }).locator("[data-task]")).toHaveAttribute("data-state", "done");
    await expect(here).not.toContainText("Task 4");
    const elsewhere = body(page).getByRole("list", { name: "Elsewhere" });
    await expect(elsewhere).toContainText("Task 4");
    await expect(elsewhere.getByRole("link", { name: "Task 4" })).toHaveAttribute("href", "/tasks/aaaaaaaa-aaaa-4aaa-8aaa-000000000004");
    // The Review button opens the diff beside the chat (U-10).
    await waiting.getByRole("button", { name: "Review" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=diff:aaaaaaaa-aaaa-4aaa-8aaa-000000000005$`));
    await expect(besidePane(page, "Task 5")).toBeVisible();
  });

  test("a task's row opens it beside the chat, where the panel and the list were; Close gives focus back to the row, and Back is the chat", async ({ page }) => {
    await open(page, { kept: { state: "open" }, has: { tasks: [taskOf(1, { state: "done", stepsDone: 1, elapsedMs: 65_000, outcome: "Changes rejected.", resolution: "rejected" })] } });
    await endedToggle(page).click();
    const row = body(page).getByRole("link", { name: "Task 1" });
    await row.focus();
    await row.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000001$`));
    const pane = besidePane(page, "Task 1");
    await expect(pane).toContainText("Task · Done");
    await expect(pane.getByRole("heading", { name: "Task 1" }).first()).toBeFocused();
    // The panel, its rail and the chat list give the pane their room.
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Chats" })).toHaveCount(0);
    // Open in Tasks goes to the task's own place.
    await expect(pane.getByRole("button", { name: "Open in Tasks" })).toBeVisible();
    await pane.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(body(page).getByRole("link", { name: "Task 1" })).toBeFocused();

    await body(page).getByRole("link", { name: "Task 1" }).click();
    await expect(besidePane(page, "Task 1")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await besidePaneGone(page);
    await body(page).getByRole("link", { name: "Task 1" }).click();
    await besidePane(page, "Task 1").getByRole("button", { name: "Open in Tasks" }).click();
    await expect(page).toHaveURL(/\/tasks\/aaaaaaaa-aaaa-4aaa-8aaa-000000000001$/);
  });

  test("with a pane beside the chat, Cmd or Ctrl + \\ folds the sidebar and the pane stays (Warpcore 12)", async ({ page }) => {
    await open(page, { kept: { state: "open" }, has: { tasks: [taskOf(1, { state: "done", stepsDone: 1, elapsedMs: 65_000 })] } });
    await endedToggle(page).click();
    await body(page).getByRole("link", { name: "Task 1" }).click();
    const pane = besidePane(page, "Task 1");
    await expect(pane).toBeVisible();
    const places = page.getByRole("navigation", { name: "Places", exact: true });
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(places).toHaveAttribute("data-state", "rail");
    // Folding the sidebar never loses the open artifact.
    await expect(page).toHaveURL(/\?beside=task:/);
    await expect(pane).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(places).not.toHaveAttribute("data-state", "rail");
    await expect(pane).toBeVisible();
  });

  test("says when the server can't run tasks", async ({ page }) => {
    await open(page, { kept: { state: "open" }, has: { available: false } });
    await expect(body(page)).toContainText("Tasks can't run on this server yet.");
  });

  test("each task sits among the messages where it was made, live while it runs", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000, createdAt: new Date(30_000).toISOString() })] } });
    const messages = page.getByRole("group", { name: "Messages" });
    const inline = messages.getByRole("list", { name: "Tasks in this chat" });
    await expect(inline.locator('[data-task][data-state="working"]')).toContainText("Running");
    // After the person's message (at 0) and before the reply (at 60 s).
    const y = async (text: string) => (await messages.getByText(text).first().boundingBox())!.y;
    const row = (await inline.boundingBox())!.y;
    expect(row).toBeGreaterThan(await y("user text"));
    expect(row).toBeLessThan(await y("Here's a page."));
    // It opens beside the chat (U-10).
    await inline.getByRole("link", { name: "Task 2" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000002$`));
  });

  test("New task starts on this chat, and the planned task opens beside it", async ({ page }) => {
    const state = await open(page, { kept: { state: "open" }, has: { tasks: [taskOf(1, { state: "done", repo: { remote: "https://github.com/snds/earlier.git", baseRef: "dev" } })] } });
    await body(page).getByRole("button", { name: "New task" }).click();
    const form = page.getByRole("dialog", { name: "New task" });
    await expect(form.getByRole("button", { name: "Chat On the desktop" })).toBeVisible();
    // The chat's last task says where its work happens.
    await expect(form.getByRole("textbox", { name: "Repo" })).toHaveValue("https://github.com/snds/earlier.git");
    await expect(form.getByRole("textbox", { name: "Branch" })).toHaveValue("dev");
    await expect(form.getByRole("button", { name: "Plan" })).toBeDisabled();
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello");
    await form.getByRole("button", { name: "Plan" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=task:${TASK}$`));
    expect(state.made).toEqual([{ instructions: "Say hello", repo: { remote: "https://github.com/snds/earlier.git", baseRef: "dev" }, policy: "auto", urgent: false }]);
    await expect(besidePane(page, "Say hello").getByRole("list", { name: "Plan" })).toBeVisible();
    // Back is the chat it was made from, with the task in its list.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(body(page).locator(`[data-task="${TASK}"]`)).toBeVisible();
  });

  test("New canvas and New note make one in this chat at once and open it", async ({ page }) => {
    const state = await open(page, { kept: { state: "open", tab: "artifacts" } });
    // Nothing made yet: the empty state's one action.
    await body(page).getByRole("button", { name: "New canvas" }).click();
    // Beside the chat (U-10).
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=canvas:55555555-5555-4555-8555-555555555555$`));
    await expect(besidePane(page, "Untitled canvas")).toContainText("Canvas · edited");
    await expect(editor(page)).toBeVisible();
    await page.goBack();
    await expect(tab(page, "Artifacts")).toHaveText("Artifacts 1");
    await expect(body(page).getByRole("list", { name: "Canvases" })).toContainText("Untitled canvas");
    await body(page).getByRole("region", { name: "Notes" }).getByRole("button", { name: "New note" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=note:55555555-5555-4555-8555-555555555555$`));
    expect(state.madeDocs).toEqual([
      { title: "Untitled canvas", kind: "canvas" },
      { title: "Untitled note", kind: "note" },
    ]);
  });

  test("a card opens what it shows beside the chat: a canvas, a diff, a page; Close gives focus back to the card", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "artifacts" }, has: { docs: [plan], tasks: [taskOf(4, { state: "done", resolution: "applied" })], diffs: { "aaaaaaaa-aaaa-4aaa-8aaa-000000000004": "diff --git a/a.ts b/a.ts\n+a\n" } } });
    await body(page).getByRole("link", { name: /The plan/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=canvas:${DOC}$`));
    const doc = besidePane(page, "The plan");
    await expect(doc.getByRole("heading", { name: "The plan" }).first()).toBeFocused();
    await expect(editor(page)).toBeVisible();
    await doc.getByRole("button", { name: "Close" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(body(page).getByRole("link", { name: /The plan/ })).toBeFocused();

    await body(page).getByRole("link", { name: /Task 4/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=diff:aaaaaaaa-aaaa-4aaa-8aaa-000000000004$`));
    const diff = besidePane(page, "Task 4");
    await expect(diff).toContainText("Diff · 1 file · +1 −0");
    await expect(diff.getByRole("button", { name: "Patch" })).toBeVisible();
    // Escape from inside closes it.
    await diff.getByRole("button", { name: "Patch" }).focus();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(body(page).getByRole("link", { name: /Task 4/ })).toBeFocused();

    await body(page).getByRole("button", { name: /Flow/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=page:2\\.1$`));
    await expect(besidePane(page, "Flow").getByRole("radio", { name: "Page" })).toBeChecked();
  });

  test("a canvas beside one chat closes when the chat changes, and a reload keeps it open", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=canvas:${DOC}`, has: { docs: [plan] } });
    await expect(besidePane(page, "The plan")).toBeVisible();
    await expect(editor(page)).toBeVisible();
    await page.reload();
    await expect(besidePane(page, "The plan")).toBeVisible();
    // Another chat: the pane belonged to the first.
    await page.evaluate((id) => {
      history.pushState({ pushed: 1 }, "", `/c/${id}`);
      dispatchEvent(new PopStateEvent("popstate"));
    }, SECOND);
    await expect(page).toHaveURL(new RegExp(`/c/${SECOND}$`));
    await besidePaneGone(page);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });

  test("what isn't there any more says so, with Close", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=note:66666666-6666-4666-8666-666666666666` });
    const gone = besidePane(page, "Doc");
    await expect(gone).toContainText("This isn't here any more.");
    await gone.getByRole("button", { name: "Close" }).last().click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
  });

  test("axe: a task, a diff and a doc beside the chat", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000004`, has: { docs: [plan], tasks: [taskOf(4, { state: "done", resolution: "applied" })], diffs: { "aaaaaaaa-aaaa-4aaa-8aaa-000000000004": "diff --git a/a.ts b/a.ts\n+a\n" } } });
    await expect(besidePane(page, "Task 4")).toContainText("Task · Done");
    await expectNoBlockingViolations(page);
    await page.goto(`/c/${FIRST}?beside=diff:aaaaaaaa-aaaa-4aaa-8aaa-000000000004`);
    await expect(besidePane(page, "Task 4")).toContainText("Diff · 1 file");
    await expectNoBlockingViolations(page);
    await page.goto(`/c/${FIRST}?beside=canvas:${DOC}`);
    await expect(editor(page)).toBeVisible();
    await expectNoBlockingViolations(page);
  });

  test("a note opened from the tab adds its text to this chat's message box, unsent", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "artifacts" }, has: { docs: [{ ...plan, id: "66666666-6666-4666-8666-666666666666", title: "A reminder", kind: "note" }] } });
    await body(page).getByRole("region", { name: "Notes" }).getByRole("link", { name: /A reminder/ }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).click();
    await page.keyboard.type("Remember the fold");
    // Add to message is in the note's own menu (lane C, C3), and says so in a toast.
    await page.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: "Add to message" }).click();
    await expect(page.getByText("Added to your message, not sent")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(/Remember the fold/);
  });
});

/**
 * The phone's way into a chat's context and to other chats (Warpcore U-07, chat workspace M1 and M2):
 * the head opens the Chat sheet, whose rows open the context sheet on each tab; the context strip opens it too.
 */
test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the head is the Chat menu: who answers, this chat's tabs with counts, then the other chats", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 } }), taskOf(3, { state: "planned" })], docs: [plan] } });
    await expect(page.locator("[data-chat-head]")).toContainText("Chat · warpcore · Coding");
    await expect(chatMenu(page)).toHaveAccessibleName("On the desktop, Chat menu");
    await chatMenu(page).click();
    const menu = chatSheet(page);
    await expect(menu).toHaveAccessibleName("On the desktop");
    const here = menu.getByRole("list", { name: "This chat" });
    await expect(here.getByRole("listitem")).toHaveCount(5);
    await expect(here.locator('[data-row="who-answers"]')).toContainText("Auto");
    await expect(here.locator('[data-row="tasks"]')).toContainText("2");
    await expect(here.locator('[data-row="artifacts"]')).toContainText("1");
    await expect(here.locator('[data-row="envs"]')).not.toContainText(/\d/);
    const chats = menu.getByRole("list", { name: "Chats" });
    await expect(chats.getByRole("link", { name: /In the cloud/ })).toBeVisible();
    await expect(chats.getByRole("link", { name: /On the desktop/ })).toHaveCount(0);
    // Who answers is the picker, in its sheet.
    await chatRow(page, "who-answers").click();
    const picker = page.getByRole("dialog", { name: "Who answers" });
    await picker.getByRole("button", { name: /Coding/ }).click();
    await expect(picker).toHaveCount(0);
    await expect(chatMenu(page)).toBeFocused();
    // Another chat, from the sheet.
    await chatMenu(page).click();
    await chats.getByRole("link", { name: /In the cloud/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${SECOND}$`));
    await expect(chatSheet(page)).toHaveCount(0);
    // All chats: the list.
    await chatMenu(page).click();
    await chatSheet(page).getByRole("link", { name: "All chats" }).click();
    // All chats: the list, as the pushed /chats screen (Warpcore U-06).
    await expect(page).toHaveURL("/chats");
    await expect(page.getByRole("region", { name: "Chats" }).getByRole("navigation", { name: "Chats" })).toBeVisible();
  });

  test("the Chat sheet reaches every context tab, whatever strip shows", async ({ page }) => {
    // A task waiting on the person: the shell's yellow strip is the one strip, and the context strip stands down.
    // A proposal, not a question: lane A's question opens its own sheet on a phone, over the context sheet, at a
    // time of its own, which made this test flaky (B5's hand-off). The strip is the same yellow either way.
    await open(page, { has: { tasks: [taskOf(3, { state: "needs_you", waiting: proposal([{ path: "a.ts", change: "added" }]) })] } });
    await expect(page.locator('[data-slot="accessory"][data-tone="needs-you"]')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
    for (const name of ["Tasks", "Artifacts", "Envs", "Files"]) {
      await chatMenu(page).click();
      await chatRow(page, name.toLowerCase()).click();
      await expect(chatSheet(page)).toHaveCount(0);
      await expect(sheet(page).getByRole("radio", { name: new RegExp(`^${name}`) })).toBeChecked();
      await expect(sheet(page).getByRole("heading", { name: name === "Envs" ? "Environment" : name, exact: true })).toBeVisible();
      await sheet(page).getByRole("button", { name: "Close" }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
  });

  test("a thread: Back and Show context on top, the apps button beside the composer, and one bar at the foot", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, title: "Full test suite" }), taskOf(1, { state: "done" })] } });
    const top = page.locator('[data-slot="app-frame-top-row"]');
    await expect(top.getByRole("button", { name: /^Back to (Chats|the project)$/ })).toBeVisible();
    // Warpcore canvas, Phone (in a thread): the tab bar folds into the apps button, so the foot is the composer alone.
    await expect(page.locator('[data-slot="app-frame-bottom-row"]')).toHaveCount(0);
    await expect(strip(page)).toHaveCount(0);
    const apps = (await page.getByRole("button", { name: "Tabs: Home, Board, Projects, Chats" }).boundingBox())!;
    const composer = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(apps.x + apps.width).toBeLessThan(composer.x);
    await top.getByRole("button", { name: "Show context" }).click();
    await expect(sheet(page).getByRole("radio", { name: /^Tasks/ })).toBeChecked();
  });

  test("the apps button opens the sections and Search", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Tabs: Home, Board, Projects, Chats" }).click();
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Home", "Board", "Projects", "Chats", "Search"]);
    await page.getByRole("menuitem", { name: "Board" }).click();
    await expect(page).toHaveURL(/\/tasks$/);
  });
});

test.describe("on a phone on its side", () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test("the context strip still says what's running, and opens the context sheet", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, title: "Full test suite" })] } });
    await expect(strip(page)).toContainText("Context · 1 running");
    await strip(page).getByRole("button").first().click();
    await expect(sheet(page).getByRole("radio", { name: /^Tasks/ })).toBeChecked();
  });
});
