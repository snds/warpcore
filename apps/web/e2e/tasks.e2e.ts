import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Tasks in the Tasks section: the list at `/tasks`, a task at `/tasks/<id>`, its changes at
 * `/tasks/<id>/review`, and the New task form over any of them. Against a fake API whose task the
 * test moves along by hand; the API's own tests cover the real lifecycle. What a chat's panel does
 * with its tasks is in conversation-panel.e2e.ts. Runs in CI, never on Windows.
 */
const SESSION = "11111111-1111-4111-8111-111111111111";
const OTHER = "33333333-3333-4333-8333-333333333333";
const TASK = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const DIFF = "diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+hi\n";
const BLOCKED = "Accept needs a GitHub token on the server. Save the patch to apply it yourself.";

/** w6-01: what Synapse picked for the task, as the server shows it. */
const CONTEXT = {
  state: "attached",
  skills: ["readme", "voice"],
  files: [
    { path: "03-skills/readme/SKILL.md", tokens: 840 },
    { path: "02-shared-references/voice-and-tone.md", tokens: 2400 },
  ],
  tokens: 3240,
  left: [],
};

type Fake = { task: Record<string, unknown> | null; trace: { seq: number; at: string; event: Record<string, unknown> }[]; sent: { path: string; body: unknown }[] };

const baseTask = (over: Record<string, unknown> = {}) => ({
  id: TASK,
  sessionId: SESSION,
  sessionTitle: "Repo work",
  title: "Say hello",
  instructions: "Say hello\n- add hello.txt\n- tidy the README",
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
  context: CONTEXT,
  elapsedMs: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const session = (id: string, title: string, needsYou: boolean) => ({ id, title, projectTag: "warpcore", partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW, needsYou });

async function open(page: Page, path: string, fake: Fake) {
  const view = () => (fake.task ? [fake.task] : []);
  const trace = (event: Record<string, unknown>) => fake.trace.push({ seq: fake.trace.length + 1, at: NOW, event });
  const respond = (over: Record<string, unknown>) => {
    fake.task = { ...fake.task!, ...over, updatedAt: new Date().toISOString() };
    return { json: { task: fake.task } };
  };

  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) =>
    r.fulfill({ json: { sessions: [session(SESSION, "Repo work", fake.task?.state === "needs_you"), session(OTHER, "Something else", false)] } }),
  );
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
    const id = r.request().url().split("/sessions/")[1]!.slice(0, 36);
    return r.fulfill({ json: { session: session(id, id === SESSION ? "Repo work" : "Something else", false) } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: [] } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/tasks$/, (r) => {
    const body = r.request().postDataJSON() as { instructions: string; repo: { remote: string; baseRef: string } };
    fake.sent.push({ path: "create", body });
    fake.task = baseTask({ instructions: body.instructions, repo: body.repo });
    return r.fulfill({ status: 201, json: { task: fake.task } });
  });
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const url = new URL(r.request().url());
    const state = url.searchParams.get("state");
    const sessionId = url.searchParams.get("sessionId");
    return r.fulfill({ json: { tasks: view().filter((t) => (!state || t.state === state) && (!sessionId || t.sessionId === sessionId)), available: true } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}(\/[a-z]+)?$/, (r) => {
    const action = r.request().url().split(`${TASK}`)[1]!.replace("/", "");
    const method = r.request().method();
    if (method === "GET" && action === "") return r.fulfill({ json: { task: fake.task, trace: fake.trace } });
    if (method === "GET" && action === "diff") return r.fulfill({ json: { diff: DIFF } });
    fake.sent.push({ path: action || method, body: r.request().postDataJSON() });
    if (method === "PATCH") return r.fulfill(respond({ plan: (r.request().postDataJSON() as { plan: string[] }).plan }));
    if (action === "start") {
      trace({ type: "started" });
      trace({ type: "step_started", step: 0, title: "Add hello.txt" });
      return r.fulfill(respond({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 1000 }));
    }
    if (action === "answer") {
      trace({ type: "answered", how: "always", answer: "Yes. That's allowed in this project from now on." });
      return r.fulfill(respond({ state: "thinking", waiting: null }));
    }
    if (action === "approve") return r.fulfill({ status: 409, json: { error: { code: "conflict", message: BLOCKED } } });
    if (action === "reject") {
      trace({ type: "rejected" });
      return r.fulfill(respond({ state: "done", waiting: null, resolution: "rejected", outcome: "Changes rejected." }));
    }
    if (action === "stop") return r.fulfill(respond({ stopping: true }));
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  await page.goto(path);
}

/** What the run would do next, as the server would report it on the next look. */
function askQuestion(fake: Fake) {
  fake.trace.push({ seq: fake.trace.length + 1, at: NOW, event: { type: "needs_input", step: 0, question: "Can I install vitest?" } });
  fake.task = { ...fake.task!, state: "needs_you", progress: null, waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 }, updatedAt: new Date().toISOString() };
}
function propose(fake: Fake) {
  for (const event of [
    { type: "started" },
    { type: "step_started", step: 1, title: "Write the file" },
    { type: "file_changed", step: 1, path: "hello.txt", change: "added" },
    { type: "proposal", step: 1, proposalId: "p", summary: "Added hello.txt.", diff: "" },
    { type: "step_done", step: 1, summary: "Added hello.txt." },
  ])
    fake.trace.push({ seq: fake.trace.length + 1, at: NOW, event });
  fake.task = {
    ...fake.task!,
    state: "needs_you",
    stepsDone: 2,
    elapsedMs: 65_000,
    waiting: { kind: "proposal", summary: "Added hello.txt.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: BLOCKED, applyAs: "pull_request" },
    updatedAt: new Date().toISOString(),
  };
}

const newFake = (task: Record<string, unknown> | null = null): Fake => ({ task, trace: [], sent: [] });
const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
/** The Tasks section's way in: a link in the top bar, a button in a phone's bottom row. */
const tasksNav = (page: Page) => sections(page).getByRole("link", { name: /^Tasks/ }).or(sections(page).getByRole("button", { name: /^Tasks/ }));
/** Unicron's mark on a section that waits on the person: a square in the needs-you yellow, with the count in the name. */
const attention = (page: Page) => tasksNav(page).locator("[data-slot=nav-mark][data-tone=needs-you]:visible");
/** The list of every task. */
const place = (page: Page) => page.getByRole("region", { name: "Tasks" });
/** The task that's open: beside the list on a laptop, a screen over it when narrower. */
const detail = (page: Page) => page.getByRole("region", { name: "Task", exact: true });
const row = (page: Page) => place(page).getByRole("listitem");

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("plans first, asks inside the task, and reviews its changes at their own address", async ({ page }) => {
    // A long walk, and the list and the nav each look at the server only every 15 seconds while nothing runs.
    test.setTimeout(90_000);
    const fake = newFake();
    await open(page, "/tasks", fake);

    // The top bar's New task opens the form over the list. It asks which chat first.
    await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task", exact: true }).click();
    const form = page.getByRole("dialog", { name: "New task" });
    await expect(form.getByRole("textbox", { name: "Task" })).toBeFocused();
    await form.getByRole("button", { name: "Chat New chat" }).click();
    const picker = page.getByRole("dialog", { name: "Chat" });
    await expect(picker.getByRole("option").first()).toHaveText(/New chat/);
    await picker.getByRole("combobox").fill("repo");
    await expect(picker.getByRole("option")).toHaveCount(2);
    await picker.getByRole("option", { name: /Repo work/ }).click();
    await expect(form.getByRole("button", { name: "Chat Repo work" })).toBeVisible();
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello\n- add hello.txt\n- tidy the README");
    await form.getByRole("textbox", { name: "Repo" }).fill("https://github.com/snds/hello.git");
    await form.getByRole("button", { name: "Plan" }).click();

    // The task opens on its plan, at its own address. The plan waits, however long: nothing starts it but Start.
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    await expect(form).toHaveCount(0);
    const plan = detail(page).getByRole("list", { name: "Plan" });
    await expect(plan.getByRole("textbox", { name: "Step 1" })).toHaveValue("add hello.txt");
    await page.waitForTimeout(3000);
    expect(fake.sent.map((s) => s.path)).toEqual(["create"]);
    expect(fake.sent[0]!.body).toMatchObject({ instructions: "Say hello\n- add hello.txt\n- tidy the README", repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" } });

    await detail(page).getByRole("button", { name: "Start" }).click();
    await expect(detail(page).getByRole("img", { name: "Working 1/2" })).toBeVisible();
    // The list beside it says the same, in its own words, by its next look at the server.
    await expect(row(page).first()).toContainText("+ Running", { timeout: 20_000 });

    askQuestion(fake);
    const prompt = detail(page).locator("[data-prompt]").filter({ hasText: "Can I install vitest?" });
    await expect(prompt).toBeVisible({ timeout: 10_000 });
    await expect(prompt.getByRole("timer")).toHaveAccessibleName(/^Deny in 2\d:\d\d$/);
    await expect(attention(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(tasksNav(page)).toHaveAccessibleName("Tasks, 1 needs you");

    await prompt.getByRole("button", { name: "Always for warpcore" }).click();
    expect(fake.sent.at(-1)).toEqual({ path: "answer", body: { how: "always" } });
    await expect(prompt).toHaveCount(0);
    await expect(attention(page)).toHaveCount(0);

    propose(fake);
    await detail(page).getByRole("button", { name: "Review diff" }).click({ timeout: 10_000 });
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}/review$`));

    const changes = detail(page).getByRole("region", { name: "Changes" });
    await changes.getByRole("button", { name: /hello\.txt/ }).click();
    await expect(changes.getByLabel("Diff")).toContainText("+hi");
    const accept = changes.getByRole("button", { name: "Accept" });
    await expect(accept).toBeDisabled();
    await accept.locator("..").hover();
    // Base UI's popup has no tooltip role; a screen reader gets the reason through aria-describedby.
    await expect(page.locator("[data-slot=tooltip-content]")).toContainText("needs a GitHub token");
    await expect(accept.locator("..")).toHaveAccessibleDescription(BLOCKED);

    // Decided, the review has nothing left to show: the task takes its place, now ended.
    await changes.getByRole("button", { name: "Reject" }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    await expect(detail(page).getByText("Changes rejected.", { exact: true })).toBeVisible();
    await expect(detail(page).getByRole("region", { name: "Steps" })).toContainText("2 steps");
    await expect(row(page).first()).toContainText("Done", { timeout: 20_000 });
  });

  test("an honest stop says stopping until the run has ended", async ({ page }) => {
    const fake = newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }));
    await open(page, `/tasks/${TASK}`, fake);
    await detail(page).getByRole("button", { name: "Stop" }).click();
    await expect(detail(page).getByRole("img", { name: "Stopping" })).toBeVisible();
    await expect(detail(page).getByRole("button", { name: "Stopping" })).toBeDisabled();
    await page.waitForTimeout(3000);
    // Still stopping: only the server's word that the run ended changes it.
    await expect(detail(page).getByRole("img", { name: "Stopping" })).toBeVisible();
    await expect(row(page).first()).toContainText("Stopping");
    fake.task = { ...fake.task!, state: "stopped", stopping: false, outcome: "Stopped." };
    await expect(detail(page).getByRole("img", { name: "Stopped" })).toBeVisible({ timeout: 10_000 });
    await expect(detail(page).getByRole("button", { name: /^Stop/ })).toHaveCount(0);
  });

  test("a task's address works from a link, and /tasks/new opens the form over the list", async ({ page }) => {
    const fake = newFake(baseTask());
    await open(page, "/tasks/new", fake);
    await expect(page.getByRole("dialog", { name: "New task" })).toBeVisible();
    await expect(page).toHaveURL(/\/tasks$/);
    // Cancel empties the form and closes it. Nothing was made.
    await page.getByRole("dialog", { name: "New task" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog", { name: "New task" })).toHaveCount(0);
    expect(fake.sent).toEqual([]);
    await row(page).first().getByRole("link", { name: "Say hello" }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    await expect(detail(page).getByRole("button", { name: "Start" })).toBeVisible();
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPad portrait", 820, 1180],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the Tasks section lists what needs you, and opens it at its own address", async ({ page }) => {
      const fake = newFake(baseTask());
      askQuestion(fake);
      await open(page, "/tasks", fake);
      await expect(row(page)).toHaveCount(1);
      // The row says what the task is, whose it is, and that it waits.
      await expect(row(page).first()).toContainText("Say hello");
      await expect(row(page).first()).toContainText("Repo work // Coding");
      await expect(row(page).first()).toContainText("Needs you");
      await expect(tasksNav(page)).toHaveAttribute("aria-current", "page");
      await expect(attention(page)).toHaveCount(1);
      const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(scrolls).toBe(false);

      await row(page).first().getByRole("link", { name: "Say hello" }).click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
      // A pushed screen on a phone has no row of sections, as the design draws it. The top bar keeps Tasks marked.
      if (width >= 600) await expect(tasksNav(page)).toHaveAttribute("aria-current", "page");
      await expect(page.locator("[data-prompt]").filter({ hasText: "Can I install vitest?" }).first()).toBeVisible();
      await page.screenshot({ path: `test-results/shots/task-question-${name.replace(/\s+/g, "-")}.png` });
      // The task is a pushed screen here: Back is the list again.
      await page.goBack();
      await expect(page).toHaveURL(/\/tasks$/);
      await expect(row(page)).toHaveCount(1);
    });
  });
}

for (const [name, width, height] of [
  ["laptop", 1440, 900],
  ["iPhone", 390, 844],
  ["iPad portrait", 820, 1180],
] as const) {
  test.describe(`workspace context, ${name}`, () => {
    test.use({ viewport: { width, height } });

    test("a planned task shows its context as a chip that opens to what's in it", async ({ page }) => {
      const fake = newFake(baseTask());
      // A planned task opens on its plan, which carries the chip.
      await open(page, `/tasks/${TASK}`, fake);
      await expect(detail(page).getByRole("list", { name: "Plan" })).toBeVisible();
      const chip = page.getByRole("button", { name: "Workspace context: 2 files, about 3k tokens. Show what's in it" });
      await expect(chip).toBeVisible();
      const box = await chip.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(24);

      await chip.focus();
      await page.keyboard.press("Enter");
      const files = page.getByRole("list", { name: "Files" });
      await expect(files.getByRole("listitem")).toHaveCount(2);
      await expect(page.getByRole("list", { name: "Skills" })).toContainText("voice");
      const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(scrolls).toBe(false);
      await page.screenshot({ path: `test-results/shots/task-context-${name.replace(/\s+/g, "-")}.png` });
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(files).toHaveCount(0);
      await expect(chip).toBeFocused();
    });
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const [name, width, height] of [
    ["laptop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test.describe(`axe, ${theme}, ${name}`, () => {
      test.use({ viewport: { width, height } });

      test("finds nothing serious in a task that needs you", async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
        const fake = newFake(baseTask());
        askQuestion(fake);
        await open(page, "/tasks", fake);
        await row(page).first().getByRole("link", { name: "Say hello" }).click();
        await expect(page.locator("[data-prompt]").filter({ hasText: "Can I install vitest?" }).first()).toBeVisible();
        // Not waiting on animations: a live orb's pulse never ends.
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `test-results/shots/task-${theme}-${name}.png` });
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
      });
    });
  }
}
