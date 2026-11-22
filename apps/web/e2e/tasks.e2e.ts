import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations, settled } from "./support/axe";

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
    await expect(detail(page).getByText(/^Working \/\/ snds\/hello \/\/ main$/)).toBeVisible();
    await expect(detail(page).locator("[data-part=run]")).toContainText("step 1 of 2");
    // The list beside it says the same, in its own words, by its next look at the server.
    await expect(row(page).first()).toContainText("+ Running", { timeout: 20_000 });

    askQuestion(fake);
    const prompt = detail(page).locator("[data-prompt]").filter({ hasText: "Can I install vitest?" });
    await expect(prompt).toBeVisible({ timeout: 10_000 });
    await expect(prompt.getByRole("timer")).toHaveAccessibleName(/^Deny in 2\d:\d\d$/);
    await expect(attention(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(tasksNav(page)).toHaveAccessibleName("Tasks, 1 needs you");

    // Settled: the question has taken focus for its safe answer, as it does on arrival.
    await expect(prompt.getByRole("button", { name: "Deny" })).toBeFocused();
    await prompt.getByRole("button", { name: "Always for warpcore" }).click();
    expect(fake.sent.at(-1)).toEqual({ path: "answer", body: { how: "always" } });
    await expect(prompt).toHaveCount(0);
    await expect(attention(page)).toHaveCount(0);

    propose(fake);
    await detail(page).getByRole("button", { name: "Review diff" }).click({ timeout: 10_000 });
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}/review$`));

    // The review: the files, the chosen file's diff, and the decision. Approving can't apply here, and says why in plain sight.
    const files = detail(page).getByRole("region", { name: "Changes" });
    await expect(files.getByRole("listitem")).toHaveCount(1);
    await expect(files.getByRole("listitem").first()).toContainText("Added");
    await expect(detail(page).getByRole("region", { name: /^Diff of / })).toContainText("hi");
    const approve = detail(page).getByRole("button", { name: "Open pull request" });
    await expect(approve).toHaveAttribute("aria-disabled", "true");
    await expect(detail(page).getByText(BLOCKED)).toBeVisible();
    await expect(approve).toHaveAccessibleDescription(BLOCKED);
    // Off, it stays in the tab order, so the reason is read with it.
    await approve.focus();
    await expect(approve).toBeFocused();
    await approve.click({ force: true });
    expect(fake.sent.map((s) => s.path)).not.toContain("approve");

    // Reject asks first, with focus on Cancel; Cancel decides nothing.
    await detail(page).getByRole("button", { name: "Reject" }).click();
    const ask = page.getByRole("alertdialog", { name: "Reject these changes?" }).or(page.getByRole("dialog", { name: "Reject these changes?" }));
    await expect(ask).toContainText("The task ends and nothing lands. The patch can still be downloaded.");
    await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expectNoBlockingViolations(page);
    await ask.getByRole("button", { name: "Cancel" }).click();
    expect(fake.sent.map((s) => s.path)).not.toContain("reject");
    await detail(page).getByRole("button", { name: "Reject" }).click();
    await ask.getByRole("button", { name: "Reject" }).click();

    // Decided, the review has nothing left to show: the task takes its place, now ended.
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    expect(fake.sent.at(-1)?.path).toBe("reject");
    await expect(detail(page).getByText(/^Done \/\/ changes rejected \/\/ snds\/hello \/\/ main$/)).toBeVisible();
    await expect(detail(page).getByText("Changes rejected.", { exact: true })).toBeVisible();
    await expect(detail(page).getByRole("region", { name: "Steps" })).toContainText("Add hello.txt");
    await expect(row(page).first()).toContainText("Done", { timeout: 20_000 });
  });

  test("an honest stop: one press, no question, and Stop keeps its word until the run has ended", async ({ page }) => {
    const fake = newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }));
    await open(page, `/tasks/${TASK}`, fake);
    const stop = detail(page).getByRole("button", { name: "Stop", exact: true });
    await stop.click();
    // Stop is one press (Warpcore 6.4): nothing asks first.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(fake.sent.map((s) => s.path)).toEqual(["stop"]);
    await expect(stop).toHaveAttribute("aria-busy", "true");
    await expect(detail(page).getByText(/^Stopping \/\/ snds\/hello \/\/ main$/)).toBeVisible();
    await page.waitForTimeout(3000);
    // Still stopping, with its word: only the server's word that the run ended changes it.
    await expect(stop).toHaveAttribute("aria-busy", "true");
    await expect(stop).toHaveText(/Stop/);
    await expect(row(page).first()).toContainText("Stopping");
    // A second press sends nothing more.
    await stop.click({ force: true });
    expect(fake.sent.map((s) => s.path)).toEqual(["stop"]);
    fake.task = { ...fake.task!, state: "stopped", stopping: false, outcome: "Stopped." };
    await expect(detail(page).getByText(/^Stopped \/\/ snds\/hello \/\/ main$/)).toBeVisible({ timeout: 10_000 });
    await expect(detail(page).getByRole("button", { name: /^Stop/ })).toHaveCount(0);
  });

  test("a question takes Deny's focus on arrival, and Y, N and 3 answer by meaning, whatever the order", async ({ page }) => {
    const fake = newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }));
    askQuestion(fake);
    await open(page, "/tasks", fake);
    await row(page).first().getByRole("link", { name: "Say hello" }).click();
    const prompt = detail(page).getByRole("group", { name: "Question from the task" });
    await expect(prompt).toContainText("Can I install vitest?");
    await expect(prompt).toContainText(/Question \/\/ denies in 2\d:\d\d/);
    // Deny is first and solid, but the keys don't follow places: Y is Allow once, the second button.
    const buttons = prompt.getByRole("button");
    await expect(buttons.nth(0)).toHaveAccessibleName("Deny");
    await expect(prompt.getByRole("button", { name: "Deny" })).toBeFocused();

    const answerWith = async (key: string, how: string) => {
      const sent = fake.sent.length;
      // Unicron's prompt hears no key for its first half second.
      await page.waitForTimeout(700);
      await page.keyboard.press(key);
      await expect.poll(() => fake.sent.length).toBe(sent + 1);
      expect(fake.sent.at(-1)).toEqual({ path: "answer", body: { how } });
    };
    await answerWith("y", "once");
    // The run asks again: the next look brings the question back.
    askQuestion(fake);
    await expect(prompt.getByRole("button", { name: "Deny" })).toBeEnabled({ timeout: 10_000 });
    await expect(prompt.getByRole("button", { name: "Deny" })).toBeFocused();
    await answerWith("n", "deny");
    askQuestion(fake);
    await expect(prompt.getByRole("button", { name: "Deny" })).toBeEnabled({ timeout: 10_000 });
    // 3 allows for good, so it answers only while focus is inside the question, as it is on arrival.
    await expect(prompt.getByRole("button", { name: "Deny" })).toBeFocused();
    await answerWith("3", "always");
  });

  test("a key typed in another field answers nothing", async ({ page }) => {
    const fake = newFake(baseTask());
    askQuestion(fake);
    fake.task = { ...fake.task!, waiting: { kind: "question", question: "Which colour?", permission: false, expiresInMs: 29 * 60_000 } };
    await open(page, `/tasks/${TASK}`, fake);
    const prompt = detail(page).getByRole("group", { name: "Question from the task" });
    const box = prompt.getByRole("textbox", { name: "Your answer" });
    await box.fill("y n 3");
    await page.waitForTimeout(700);
    expect(fake.sent).toEqual([]);
    await expect(prompt.getByRole("button", { name: "Reply" })).toBeEnabled();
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

    test("a planned task shows its context in Runs with, open, and Show opens what's in it", async ({ page }) => {
      const fake = newFake(baseTask());
      // A planned task opens on its plan, with Runs with open under it.
      await open(page, `/tasks/${TASK}`, fake);
      await expect(detail(page).getByRole("list", { name: "Plan" })).toBeVisible();
      const context = detail(page).getByRole("group", { name: "Context" });
      await expect(context).toContainText("002 files // 3k tokens");
      const show = context.getByRole("button", { name: "Show workspace context" });
      const box = await show.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(24);

      await show.focus();
      await page.keyboard.press("Enter");
      const files = page.getByRole("list", { name: "Files" });
      await expect(files.getByRole("listitem")).toHaveCount(2);
      await expect(page.getByRole("list", { name: "Skills" })).toContainText("voice");
      const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(scrolls).toBe(false);
      await page.screenshot({ path: `test-results/shots/task-context-${name.replace(/\s+/g, "-")}.png` });
      await settled(page);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(files).toHaveCount(0);
      await expect(show).toBeFocused();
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

/** Warpcore U-14 and U-15: a held task, a task paused for a game, a running one with Runs with open, and a proposal. */
const DETAIL_STATES: [string, Record<string, unknown>, (page: Page) => Promise<void>][] = [
  [
    "held by the monitor",
    { state: "needs_you", waiting: { kind: "monitor", issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: "claude://x", resumable: true } },
    async (page) => {
      const block = detail(page).getByRole("region", { name: "Monitor // BND-001 // MON-0007" });
      await expect(block.getByRole("button", { name: "Triage" })).toBeVisible();
      await expect(block.getByRole("button", { name: "Go on" })).toBeVisible();
    },
  ],
  [
    "paused for a game",
    { state: "paused", progress: { step: 1, of: 2 }, elapsedMs: 12_000, gaming: { how: "paused", fromAlias: "coding", since: NOW } },
    async (page) => {
      await expect(detail(page).getByRole("img", { name: /^Paused while the desktop games/ })).toBeVisible();
      await detail(page).getByRole("button", { name: /Runs with/ }).click();
      await expect(detail(page).getByRole("group", { name: "Context" })).toBeVisible();
      // The pointer off the heading: its hover wash isn't what a reader sees at rest.
      await page.mouse.move(0, 0);
    },
  ],
  [
    "waiting on a review",
    { state: "needs_you", spentUsd: 1.9, waiting: { kind: "proposal", summary: "Added hello.txt.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" } },
    async (page) => {
      if ((page.viewportSize()?.width ?? 0) < 600) {
        // A phone (Mobile 07, decisions §1.3): no yellow block; the bottom row's one primary opens the review, and one Stop.
        await expect(page.getByRole("button", { name: "Review diff" })).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Review diff" })).toHaveAttribute("data-kind", "primary");
        await expect(page.getByRole("button", { name: "Stop task" })).toHaveCount(0);
        await expect(page.locator("[data-slot=needs-you]")).toHaveCount(0);
        return;
      }
      await expect(detail(page).getByRole("region", { name: "Awaiting your review // 001 file" })).toBeVisible();
    },
  ],
];

for (const theme of ["light", "dark"] as const) {
  for (const [name, width, height] of [
    ["laptop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test.describe(`detail states, ${theme}, ${name}`, () => {
      test.use({ viewport: { width, height } });
      for (const [state, over, check] of DETAIL_STATES) {
        test(`a task ${state} finds nothing serious, and has one needs-you shape at most`, async ({ page }) => {
          await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
          await open(page, `/tasks/${TASK}`, newFake(baseTask(over)));
          await check(page);
          await page.evaluate(() => document.fonts.ready);
          expect(await page.locator("[data-slot=needs-you]:visible, [data-slot=agent-prompt]:visible").count()).toBeLessThanOrEqual(1);
          await expectNoBlockingViolations(page);
        });
      }
    });
  }
}

/** Warpcore U-15: a task that ended, and the review of a proposal. */
const ENDED_TRACE = [
  { type: "started" },
  { type: "step_started", step: 0, title: "Add hello.txt" },
  { type: "file_changed", step: 0, path: "hello.txt", change: "added" },
  { type: "step_done", step: 0, summary: "Added hello.txt." },
].map((event, at) => ({ seq: at + 1, at: NOW, event }));

const ENDED_STATES: [string, Record<string, unknown>, (page: Page, fake: Fake) => Promise<void>][] = [
  [
    "done, its changes applied",
    { state: "done", resolution: "applied", outcome: "Opened a pull request.", resultUrl: "https://github.com/snds/hello/pull/7" },
    async (page) => {
      await expect(detail(page).getByText(/^Done \/\/ changes applied \/\/ snds\/hello \/\/ main$/)).toBeVisible();
      const link = detail(page).getByRole("link", { name: "Pull request" });
      await expect(link).toHaveAttribute("href", "https://github.com/snds/hello/pull/7");
      await expect(link).toHaveAttribute("target", "_blank");
      // A file's row opens its diff under it, read only: nothing is decided here.
      const changes = detail(page).getByRole("region", { name: "Changes" });
      await changes.getByRole("button", { name: "hello.txt" }).click();
      await expect(changes.getByRole("region", { name: "Diff of hello.txt" })).toContainText("hi");
      await expect(page.getByRole("button", { name: /^(Reject|Approve|Open pull request|Push to)/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "New task from this one" })).toHaveCount(0);
    },
  ],
  [
    "failed",
    { state: "failed", outcome: "The task reached its spend cap.", spentUsd: 2 },
    async (page) => {
      const banner = detail(page).getByRole("alert").filter({ hasText: "Failed" });
      await expect(banner).toContainText("The task reached its spend cap.");
      await expect(detail(page).getByRole("button", { name: /Raise cap|Retry/ })).toHaveCount(0);
      await expect(detail(page).getByRole("region", { name: "Steps" }).getByRole("listitem").last()).toContainText("Not run");
    },
  ],
  [
    "stopped",
    { state: "stopped", outcome: "Stopped." },
    async (page) => {
      await expect(detail(page).getByText(/^Stopped \/\/ snds\/hello \/\/ main$/)).toBeVisible();
      await expect(detail(page).getByRole("region", { name: "Changes" }).getByRole("listitem")).toHaveCount(1);
    },
  ],
];

for (const theme of ["light", "dark"] as const) {
  for (const [name, width, height] of [
    ["laptop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test.describe(`ended and review, ${theme}, ${name}`, () => {
      test.use({ viewport: { width, height } });
      for (const [state, over, check] of ENDED_STATES) {
        test(`a task ${state} shows how it ended, and finds nothing serious`, async ({ page }) => {
          await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
          const fake = newFake(baseTask({ stepsDone: 1, elapsedMs: 65_000, ...over }));
          fake.trace = [...ENDED_TRACE];
          await open(page, `/tasks/${TASK}`, fake);
          await check(page, fake);
          await page.evaluate(() => document.fonts.ready);
          await expectNoBlockingViolations(page);
        });
      }

      test("a review whose approving is blocked says why in plain sight, and its primary stays in the tab order", async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
        const fake = newFake(baseTask());
        propose(fake);
        await open(page, `/tasks/${TASK}/review`, fake);
        const approve = page.getByRole("button", { name: "Open pull request" });
        await expect(approve).toHaveAttribute("aria-disabled", "true");
        await expect(page.getByText(BLOCKED)).toBeVisible();
        await expect(approve).toHaveAccessibleDescription(BLOCKED);
        await approve.focus();
        await expect(approve).toBeFocused();
        await expect(page.getByRole("button", { name: "Reject" })).toBeVisible();
        if (width < 600) await expect(page.getByRole("button", { name: "Patch" })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expectNoBlockingViolations(page);
      });
    });
  }
}

test.describe("a task that stopped or failed", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test("starts again with New task from this one, which opens the form filled from it", async ({ page }) => {
    const fake = newFake(baseTask({ state: "failed", outcome: "The task reached its spend cap.", instructions: "Say hello\n- add hello.txt\n- tidy the README" }));
    await open(page, `/tasks/${TASK}`, fake);
    await detail(page).getByRole("button", { name: "New task from this one" }).click();
    const form = page.getByRole("dialog", { name: "New task" });
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("Say hello\n- add hello.txt\n- tidy the README");
    await expect(form.getByRole("textbox", { name: "Repo" })).toHaveValue("https://github.com/snds/hello.git");
    await expect(form.getByRole("button", { name: "Chat Repo work" })).toBeVisible();
    expect(fake.sent).toEqual([]);
  });

  test("on a phone, Open chat and New task from this one stand in the bottom row", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fake = newFake(baseTask({ state: "stopped", outcome: "Stopped." }));
    await open(page, `/tasks/${TASK}`, fake);
    const bottom = page.locator('[data-slot="app-frame-bottom-row"]');
    await expect(bottom.getByRole("button", { name: "Open chat" })).toBeVisible();
    await bottom.getByRole("button", { name: "New task from this one" }).click();
    // A phone's New task is its own full screen, filled from the task, its plan included.
    await expect(page).toHaveURL(/\/tasks\/new$/);
    const form = page.getByRole("form", { name: "New task" });
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("Say hello\n- add hello.txt\n- tidy the README");
    await expect(form.getByRole("group", { name: "Plan" })).toContainText("02 steps // from Say hello");
  });
});

/* ── New task (U-11) and the plan review (U-12), A4 ── */

const MADE = "11111111-1111-4111-8111-000000000077";

/** The server makes a chat when asked (POST /api/sessions), and refuses the first task when told to. */
async function makingChats(page: Page, fake: Fake, refuseFirst = false) {
  let refused = !refuseFirst;
  await page.route(/\/api\/sessions$/, (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    const body = r.request().postDataJSON() as { title: string };
    fake.sent.push({ path: "session", body });
    return r.fulfill({ status: 201, json: { session: session(MADE, body.title, false) } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/tasks$/, (r) => {
    if (refused) return r.fallback();
    refused = true;
    fake.sent.push({ path: "refused", body: r.request().postDataJSON() });
    return r.fulfill({ status: 400, json: { error: { code: "invalid", message: "Check the task: what to do, and an https repo with a branch." } } });
  });
}

test.describe("New task, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a task refused after New chat leaves exactly one chat, and keeps everything typed", async ({ page }) => {
    const fake = newFake();
    await open(page, "/tasks", fake);
    await makingChats(page, fake, true);
    await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task", exact: true }).click();
    const form = page.getByRole("dialog", { name: "New task" });
    await expect(form.getByRole("button", { name: "Chat New chat" })).toBeVisible();
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello\n- add hello.txt");
    // The title mirrors the task's first line; the overline names the repo once it's a good one.
    await expect(form.getByRole("heading")).toContainText("Say hello");
    await form.getByRole("textbox", { name: "Repo" }).fill("https://github.com/snds/hello.git");
    await expect(form).toContainText("New task // snds/hello");
    await form.getByRole("button", { name: "Plan" }).click();
    await expect(form.getByRole("alert").filter({ hasText: "Check the task" })).toBeVisible();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("Say hello\n- add hello.txt");
    // The chat it made stays chosen, so the retry makes no second one.
    await expect(form.getByRole("button", { name: "Chat Say hello" })).toBeVisible();
    await form.getByRole("button", { name: "Plan" }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    expect(fake.sent.map((s) => s.path)).toEqual(["session", "refused", "create"]);
    expect(fake.sent[0]!.body).toEqual({ title: "Say hello", partition: "personal" });
  });

  test("checks the repo when focus leaves it, and refuses a cap out of range before sending", async ({ page }) => {
    const fake = newFake();
    await open(page, "/tasks/new", fake);
    await makingChats(page, fake);
    const form = page.getByRole("dialog", { name: "New task" });
    const plan = form.getByRole("button", { name: "Plan", exact: true });
    await expect(plan).toHaveAccessibleDescription("Needs a task and a repo.");
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello");
    const repo = form.getByRole("textbox", { name: "Repo" });
    await repo.fill("http://localhost/hello.git");
    await expect(repo).not.toHaveAttribute("aria-invalid", "true");
    await repo.press("Tab");
    await expect(repo).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByText("Use an https address outside this server, with no login in it.").first()).toBeVisible();
    await repo.fill("https://github.com/snds/hello.git");
    await expect(repo).not.toHaveAttribute("aria-invalid", "true");
    const cap = form.getByRole("textbox", { name: "Budget cap" });
    await expect(cap).toHaveValue("2.00");
    await cap.fill("12");
    await cap.press("Tab");
    await expect(cap).toHaveAttribute("aria-invalid", "true");
    await expect(plan).toHaveAccessibleDescription("From $0 to $10, in whole cents.");
    // Off, but still in the tab order with its reason; pressing it sends nothing.
    await plan.focus();
    await expect(plan).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.waitForTimeout(300);
    expect(fake.sent).toEqual([]);
    await cap.fill("3.5");
    await form.getByRole("textbox", { name: "Task" }).press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    expect(fake.sent.map((s) => s.path)).toEqual(["session", "create"]);
    expect(fake.sent[1]!.body).toMatchObject({ spendCapUsd: 3.5 });
  });

  test("keeps the draft when closed with Escape, and Cancel discards it", async ({ page }) => {
    const fake = newFake();
    await open(page, "/tasks/new", fake);
    const form = page.getByRole("dialog", { name: "New task" });
    await form.getByRole("textbox", { name: "Task" }).fill("Half a thought");
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task", exact: true }).click();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("Half a thought");
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toHaveCount(0);
    await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task", exact: true }).click();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("");
    await expect(form.getByRole("textbox", { name: "Task" })).toBeFocused();
    expect(fake.sent).toEqual([]);
  });

  test("New task from this one sends the earlier plan, unless it's cleared", async ({ page }) => {
    const fake = newFake(baseTask({ state: "stopped", outcome: "Stopped." }));
    await open(page, `/tasks/${TASK}`, fake);
    await detail(page).getByRole("button", { name: "New task from this one" }).click();
    const form = page.getByRole("dialog", { name: "New task" });
    await expect(form.getByRole("group", { name: "Plan" })).toContainText("02 steps // from Say hello");
    await form.getByRole("button", { name: "Plan" }).click();
    await expect(form).toHaveCount(0);
    expect(fake.sent.at(-1)!.body).toMatchObject({ plan: ["add hello.txt", "tidy the README"] });
  });

  test("the plan: edit, add and remove steps, then Start saves them and starts", async ({ page }) => {
    const fake = newFake(baseTask());
    await open(page, `/tasks/${TASK}`, fake);
    const plan = detail(page).getByRole("list", { name: "Plan" });
    await expect(detail(page).getByText("Planned // snds/hello // main")).toBeVisible();
    await expect(plan.getByRole("textbox")).toHaveCount(2);
    await plan.getByRole("textbox", { name: "Step 1" }).click();
    await page.keyboard.press("Enter");
    await expect(plan.getByRole("textbox", { name: "Step 2" })).toBeFocused();
    await detail(page).getByRole("button", { name: "Add step" }).click();
    await expect(plan.getByRole("textbox", { name: "Step 3" })).toBeFocused();
    await page.keyboard.type("run the tests");
    await detail(page).getByRole("button", { name: "Remove step 1" }).click();
    // The step that took its place has focus.
    await expect(plan.getByRole("textbox", { name: "Step 1" })).toBeFocused();
    await expect(plan.getByRole("textbox", { name: "Step 1" })).toHaveValue("tidy the README");
    expect(fake.sent).toEqual([]);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(detail(page).getByText(/^Working \/\/ snds\/hello \/\/ main$/)).toBeVisible();
    expect(fake.sent.map((s) => s.path)).toEqual(["PATCH", "start"]);
    expect(fake.sent[0]!.body).toEqual({ plan: ["tidy the README", "run the tests"] });
  });

  test("Cancel task asks first, with focus on Cancel, then ends the plan with a toast", async ({ page }) => {
    const fake = newFake(baseTask());
    await open(page, `/tasks/${TASK}`, fake);
    await detail(page).getByRole("button", { name: "Cancel task" }).click();
    const ask = page.getByRole("alertdialog", { name: "Cancel this task?" }).or(page.getByRole("dialog", { name: "Cancel this task?" }));
    await expect(ask.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await ask.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(fake.sent).toEqual([]);
    await detail(page).getByRole("button", { name: "Cancel task" }).click();
    await ask.getByRole("button", { name: "Cancel task" }).click();
    await expect(page.getByText("Cancelled Say hello")).toBeVisible();
    expect(fake.sent.map((s) => s.path)).toEqual(["stop"]);
  });
});

/** apps-contract §5: one solid action per screen. The top bar's create stands down while the page has its own. */
const primaries = (page: Page) => page.locator('button[data-variant="default"]:visible, [data-slot="float-button"][data-kind="primary"]:visible');
/** Every solid action on screen: the primaries, and a needs-you block's solid button. */
const solids = (page: Page) => page.locator('button[data-variant="default"]:visible, button[data-variant="needs-you"]:visible, [data-slot="float-button"][data-kind="primary"]:visible');

/** A second task, in another chat, that waits on the person: the shell's needs-you block shows it on every other screen. */
const WAITING = "44444444-4444-4444-8444-444444444444";
async function anotherWaits(page: Page, fake: Fake) {
  const waiting = baseTask({
    id: WAITING,
    sessionId: OTHER,
    sessionTitle: "Something else",
    title: "Tidy the docs",
    state: "needs_you",
    waiting: { kind: "proposal", summary: "Tidied.", files: [{ path: "README.md", change: "modified" }], applyBlocked: null, applyAs: "pull_request" },
  });
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const state = new URL(r.request().url()).searchParams.get("state");
    const all = [...(fake.task ? [fake.task] : []), waiting];
    return r.fulfill({ json: { tasks: all.filter((t) => !state || t.state === state), available: true } });
  });
  await page.route(`**/api/tasks/${WAITING}/diff`, (r) => r.fulfill({ json: { diff: DIFF } }));
  await page.route(`**/api/tasks/${WAITING}`, (r) => r.fulfill({ json: { task: waiting, trace: [] } }));
}

test.describe("one primary per screen, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a review, a plan and an ended task each have one, and New task is still there, neutral", async ({ page }) => {
    const fake = newFake(baseTask());
    propose(fake);
    await open(page, `/tasks/${TASK}/review`, fake);
    await expect(page.getByRole("button", { name: "Open pull request" })).toBeVisible();
    await expect(primaries(page)).toHaveCount(1);
    const create = page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task" });
    await expect(create).toBeVisible();
    await expect(create).toHaveAttribute("data-kind", "neutral");

    fake.task = baseTask({ state: "failed", outcome: "The task reached its spend cap." });
    await page.goto(`/tasks/${TASK}`);
    await expect(page.getByRole("button", { name: "New task from this one" })).toBeVisible();
    await expect(primaries(page)).toHaveCount(1);

    fake.task = baseTask({ state: "planned", plan: ["Write it"] });
    await page.goto(`/tasks/${TASK}`);
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    await expect(primaries(page)).toHaveCount(1);
  });
});

test.describe("one solid action with another task waiting, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the needs-you block's Review is the one solid action, and a page's own primary turns it to outline", async ({ page }) => {
    const fake = newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 1000 }));
    await open(page, `/tasks/${TASK}`, fake);
    await anotherWaits(page, fake);
    await page.reload();
    const block = page.locator('[data-slot="needs-you"]').filter({ hasText: "Tidy the docs" });
    const create = page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task" });
    // A running task: the block's Review is solid, and New task stands down.
    await expect(block.getByRole("button", { name: "Review" })).toHaveAttribute("data-variant", "needs-you");
    await expect(create).toHaveAttribute("data-kind", "neutral");
    await expect(solids(page)).toHaveCount(1);

    // Search, with nothing of its own to press.
    await page.goto("/search");
    await expect(block.getByRole("button", { name: "Review" })).toHaveAttribute("data-variant", "needs-you");
    await expect(solids(page)).toHaveCount(1);

    // A plan's Start is the page's own: the block's Review goes to outline.
    fake.task = baseTask({ state: "planned", plan: ["Write it"] });
    await page.goto(`/tasks/${TASK}`);
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    await expect(block.getByRole("button", { name: "Review" })).toHaveAttribute("data-variant", "needs-you-outline");
    await expect(solids(page)).toHaveCount(1);

    // An ended task's New task from this one, the same.
    fake.task = baseTask({ state: "failed", outcome: "The task reached its spend cap." });
    await page.goto(`/tasks/${TASK}`);
    await expect(page.getByRole("button", { name: "New task from this one" })).toBeVisible();
    await expect(block.getByRole("button", { name: "Review" })).toHaveAttribute("data-variant", "needs-you-outline");
    await expect(solids(page)).toHaveCount(1);
  });
});

test.describe("the review on a phone, by keyboard", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Tab to Reject keeps the top bar and the bottom row where they stand, however long the diff", async ({ page }) => {
    const fake = newFake(baseTask());
    propose(fake);
    // A diff taller than the screen, so the review's column has somewhere to scroll.
    const long = `diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1,80 @@\n${Array.from({ length: 80 }, (_, i) => `+line ${i + 1}`).join("\n")}\n`;
    await open(page, `/tasks/${TASK}/review`, fake);
    await page.route(`**/api/tasks/${TASK}/diff`, (r) => r.fulfill({ json: { diff: long } }));
    await page.reload();
    const bottom = page.locator('[data-slot="app-frame-bottom-row"]');
    const reject = bottom.getByRole("button", { name: "Reject" });
    await expect(reject).toBeVisible();
    const before = (await bottom.boundingBox())!.y;
    for (let i = 0; i < 40 && !(await reject.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(reject).toBeFocused();
    expect((await bottom.boundingBox())!.y).toBe(before);
    await expect(page.locator('[data-slot="app-frame-top-row"]').getByRole("button", { name: "Back to the task" })).toBeInViewport();
    // Scrolling the review moves the diff, never the rows.
    await page.mouse.move(195, 400);
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await bottom.boundingBox())!.y).toBe(before);
    await expect(page.locator('[data-slot="app-frame-top-row"]').getByRole("button", { name: "Back to the task" })).toBeInViewport();
  });
});

test.describe("New task and the plan, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("New task is a full screen at /tasks/new: close, its title, and a checkmark named Plan", async ({ page }) => {
    const fake = newFake();
    await open(page, "/tasks", fake);
    await makingChats(page, fake);
    await page.locator('[data-slot="app-frame-bottom-row"]').getByRole("button", { name: "New task", exact: true }).click();
    await expect(page).toHaveURL(/\/tasks\/new$/);
    const form = page.getByRole("form", { name: "New task" });
    await expect(form.getByRole("textbox", { name: "Task" })).toBeFocused();
    const top = page.locator('[data-slot="app-frame-top-row"]');
    await expect(top.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(top).toContainText("New task");
    const plan = top.getByRole("button", { name: "Plan" });
    await expect(plan).toHaveAttribute("data-kind", "primary");
    await expect(plan).toHaveAccessibleDescription("Needs a task and a repo.");
    // The chat picker is a sheet here.
    await form.getByRole("button", { name: "Chat New chat" }).click();
    await expect(page.getByRole("dialog", { name: "Chat" })).toBeVisible();
    await page.keyboard.press("Escape");
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello");
    await form.getByRole("textbox", { name: "Repo" }).fill("https://github.com/snds/hello.git");
    await page.evaluate(() => document.fonts.ready);
    await expectNoBlockingViolations(page);
    // Close keeps the draft.
    await top.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/tasks$/);
    await page.locator('[data-slot="app-frame-bottom-row"]').getByRole("button", { name: "New task", exact: true }).click();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("Say hello");
    await top.getByRole("button", { name: "Plan" }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
    expect(fake.sent.map((s) => s.path)).toEqual(["session", "create"]);
    // The form's address was replaced by the task's: Back is the list.
    await page.goBack();
    await expect(page).toHaveURL(/\/tasks$/);
  });

  test("the top row's ⋯ discards the draft, with Undo (Warpcore 24)", async ({ page }) => {
    const fake = newFake();
    await open(page, "/tasks", fake);
    await page.locator('[data-slot="app-frame-bottom-row"]').getByRole("button", { name: "New task", exact: true }).click();
    const form = page.getByRole("form", { name: "New task" });
    const top = page.locator('[data-slot="app-frame-top-row"]');
    await form.getByRole("textbox", { name: "Task" }).fill("Say hello");
    await top.getByRole("button", { name: "New task actions" }).click();
    // A phone's menu is a sheet of buttons.
    await page.getByRole("dialog", { name: "New task actions" }).getByRole("button", { name: "Discard draft" }).click();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("");
    // Undo, not a question first: the draft comes back as it was.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("Say hello");
    // Thrown away for good, it doesn't come back with the next New task.
    await top.getByRole("button", { name: "New task actions" }).click();
    // A phone's menu is a sheet of buttons.
    await page.getByRole("dialog", { name: "New task actions" }).getByRole("button", { name: "Discard draft" }).click();
    await top.getByRole("button", { name: "Close" }).click();
    await page.locator('[data-slot="app-frame-bottom-row"]').getByRole("button", { name: "New task", exact: true }).click();
    await expect(form.getByRole("textbox", { name: "Task" })).toHaveValue("");
  });

  test("the plan's bottom row: an extended Cancel task and an extended primary Start", async ({ page }) => {
    const fake = newFake(baseTask());
    await open(page, `/tasks/${TASK}`, fake);
    const bottom = page.locator('[data-slot="app-frame-bottom-row"]');
    await expect(bottom.getByRole("button", { name: "Cancel task" })).toHaveAttribute("data-kind", "neutral");
    await expect(bottom.getByRole("button", { name: "Start" })).toHaveAttribute("data-kind", "primary");
    await expect(page.locator("[data-kind=primary]:visible")).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    await expectNoBlockingViolations(page);
    await bottom.getByRole("button", { name: "Start" }).click();
    await expect(page.getByText(/^Working \/\/ snds\/hello \/\/ main$/)).toBeVisible();
    expect(fake.sent.map((s) => s.path)).toEqual(["start"]);
  });
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme}, New task and the plan on a laptop`, () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test("finds nothing serious in the form or the plan", async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      const fake = newFake(baseTask());
      await open(page, `/tasks/${TASK}`, fake);
      await expect(detail(page).getByRole("list", { name: "Plan" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expectNoBlockingViolations(page);
      await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "New task", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "New task" }).getByRole("textbox", { name: "Task" })).toBeFocused();
      await expectNoBlockingViolations(page);
    });
  });
}

test.describe("a task that's gone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("says so, with the way back", async ({ page }) => {
    await open(page, `/tasks/${TASK}`, newFake(null));
    await expect(page.getByText("That task isn't here any more.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to Tasks" })).toBeVisible();
    await expectNoBlockingViolations(page);
  });
});

/* ── The list (Warpcore U-15, A3): chips, order, the first row beside it, menus, swipes, Check again ── */

const listId = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const PROPOSAL = { kind: "proposal", summary: "Added hello.txt.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" };
const QUESTION = { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 };
/** One task in each group, with what waits on the person changed longest ago, so the order is the list's own. */
const LIST = [
  baseTask({ id: listId(1), title: "Done thing", state: "done", outcome: "Done.", updatedAt: ago(1) }),
  baseTask({ id: listId(2), title: "Running thing", state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000, updatedAt: ago(2) }),
  baseTask({ id: listId(3), title: "Planned thing", state: "planned", updatedAt: ago(3) }),
  baseTask({ id: listId(4), title: "Question thing", state: "needs_you", waiting: QUESTION, updatedAt: ago(30) }),
  baseTask({ id: listId(5), title: "Review thing", state: "needs_you", waiting: PROPOSAL, updatedAt: ago(20) }),
  baseTask({ id: listId(6), title: "Paused thing", state: "paused", updatedAt: ago(4) }),
];

type ListFake = { tasks: Record<string, unknown>[]; sent: string[]; reads: number; failing: boolean };

/** A fake API with many tasks: the list's read, one task's read, and stop. `sent` is every action, as `stop <id>`. */
async function openList(page: Page, path: string, tasks: Record<string, unknown>[]) {
  const fake: ListFake = { tasks: tasks.map((t) => ({ ...t })), sent: [], reads: 0, failing: false };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/monitor/attention", (r) => r.fulfill({ json: { paused: [], flagged: [] } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [session(SESSION, "Repo work", true)] } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: session(SESSION, "Repo work", true) } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/(docs|tasks)$/, (r) => r.fulfill({ json: r.request().url().endsWith("docs") ? { docs: [] } : { tasks: [], available: true } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const state = new URL(r.request().url()).searchParams.get("state");
    if (!state) {
      fake.reads += 1;
      if (fake.failing) return r.fulfill({ status: 503, json: { error: { code: "unavailable", message: "The server is starting." } } });
    }
    return r.fulfill({ json: { tasks: fake.tasks.filter((t) => !state || t.state === state), available: true } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}(\/[a-z]+)?$/, (r) => {
    const [, taskId, action] = /\/tasks\/([0-9a-f-]{36})(?:\/([a-z]+))?$/.exec(new URL(r.request().url()).pathname)!;
    const found = fake.tasks.find((t) => t.id === taskId);
    if (!found) return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such task." } } });
    if (r.request().method() === "GET") return r.fulfill({ json: action === "diff" ? { diff: DIFF } : { task: found, trace: [] } });
    fake.sent.push(`${action} ${taskId}`);
    if (action === "stop") Object.assign(found, found.state === "planned" ? { state: "stopped" } : { stopping: true });
    return r.fulfill({ json: { task: found } });
  });
  await page.goto(path);
  return fake;
}

/** A finger's drag across a row by `dx`, from `from` (the row's middle by default). */
async function swipeRow(page: Page, title: string, dx: number, from?: number) {
  const row = page.locator("[data-slot=swipe-row]").filter({ hasText: title });
  const box = (await row.boundingBox())!;
  await row.locator('[data-slot="swipe-row-content"]').evaluate(
    (el, { x, y, dx }) => {
      const fire = (type: string, at: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, button: type === "pointermove" ? -1 : 0, clientX: at, clientY: y }));
      fire("pointerdown", x);
      for (let step = 1; step <= 10; step++) fire("pointermove", x + (dx * step) / 10);
      fire("pointerup", x + dx);
    },
    { x: from ?? box.x + box.width / 2, y: box.y + box.height / 2, dx },
  );
  return row;
}
const chip = (page: Page, name: string) => place(page).getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: new RegExp(`^${name}`) });

test.describe("the list, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("five chips whose counts add up to All, and what needs you first", async ({ page }) => {
    await openList(page, "/tasks", LIST);
    await expect(row(page)).toHaveCount(6);
    const counts: Record<string, number> = {};
    for (const name of ["All", "Planned", "Running", "Waiting", "Done"]) counts[name] = Number(/(\d+)/.exec((await chip(page, name).textContent()) ?? "")![1]);
    expect(counts).toEqual({ All: 6, Planned: 1, Running: 2, Waiting: 2, Done: 1 });
    expect(counts.Planned! + counts.Running! + counts.Waiting! + counts.Done!).toBe(counts.All);
    await expect(place(page).getByText("Tasks // 002 running // 002 waiting on you // 001 planned")).toBeVisible();
    // What waits first, the one waiting longest at the top; then the newest change.
    expect(await row(page).getByRole("link").allInnerTexts()).toEqual(["Question thing", "Review thing", "Done thing", "Running thing", "Planned thing", "Paused thing"]);
    await chip(page, "Waiting").click();
    await expect(row(page)).toHaveCount(2);
    await chip(page, "Done").click();
    await expect(row(page)).toHaveCount(1);
  });

  test("the first row stands beside the list on arrival, marked current, with no way back and no focus taken", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    await expect(row(page).first().getByRole("link")).toHaveAttribute("aria-current", "true");
    await expect(detail(page).getByRole("heading", { name: "Question thing" })).toBeVisible();
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(detail(page).getByRole("button", { name: /^Back/ })).toHaveCount(0);
    // A question shown only because it's first doesn't take focus: a key pressed now answers nothing.
    await expect(detail(page).locator("[data-prompt] [data-safe]")).not.toBeFocused();
    await page.waitForTimeout(800);
    await page.keyboard.press("n");
    await page.keyboard.press("y");
    await page.waitForTimeout(300);
    expect(fake.sent).toEqual([]);
    await expectNoBlockingViolations(page);
  });

  test("a row's menu has Open, Open chat and Stop, by keyboard; Stop is one press", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    const link = row(page).filter({ hasText: "Running thing" }).getByRole("link");
    await link.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Open", "Open chat", "Stop"]);
    await menu.getByRole("menuitem", { name: "Stop" }).press("Enter");
    await expect.poll(() => fake.sent).toEqual([`stop ${listId(2)}`]);
    // A plan's menu ends with Cancel task, which asks first, focus on Cancel.
    await row(page).filter({ hasText: "Planned thing" }).getByRole("link").click({ button: "right" });
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Open", "Open chat", "Cancel task"]);
    await page.getByRole("menuitem", { name: "Cancel task" }).click();
    const ask = page.getByRole("alertdialog", { name: "Cancel this task?" }).or(page.getByRole("dialog", { name: "Cancel this task?" }));
    await expect(ask.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await ask.getByRole("button", { name: "Cancel task" }).click();
    await expect.poll(() => fake.sent).toEqual([`stop ${listId(2)}`, `stop ${listId(3)}`]);
    await expect(page.getByText("Cancelled Planned thing")).toBeVisible();
  });

  test("a list at the server's cap says 200+ and ends with the newest 200", async ({ page }) => {
    const many = Array.from({ length: 200 }, (_, i) => baseTask({ id: listId(100 + i), title: `Check ${i + 1}`, state: "done", updatedAt: ago(i + 1) }));
    await openList(page, "/tasks", many);
    await expect(row(page)).toHaveCount(200);
    await expect(place(page).getByText("/200+")).toBeVisible();
    await expect(chip(page, "All")).toContainText("200+");
    await expect(place(page).getByText("Showing the newest 200.")).toBeVisible();
  });

  test("an empty Waiting chip says what runs now, and Show running shows it", async ({ page }) => {
    await openList(page, "/tasks", LIST.filter((t) => t.state !== "needs_you"));
    await chip(page, "Waiting").click();
    await expect(place(page).getByText("Nothing waits on you.")).toBeVisible();
    await expect(place(page).getByText(/Two are running now\.$/)).toBeVisible();
    await expect(page.getByRole("region", { name: "Running now" }).getByRole("listitem")).toHaveCount(2);
    await place(page).getByRole("button", { name: "Show running" }).click();
    await expect(chip(page, "Running")).toHaveAttribute("aria-checked", "true");
    await expect(row(page)).toHaveCount(2);
  });

  test("a read that fails keeps the last list under a Banner with Try again", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    await expect(row(page)).toHaveCount(6);
    fake.failing = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(place(page).getByRole("alert").filter({ hasText: "Tasks couldn't be loaded." })).toBeVisible();
    await expect(row(page)).toHaveCount(6);
    fake.failing = false;
    await place(page).getByRole("button", { name: "Try again" }).click();
    await expect(place(page).getByRole("alert")).toHaveCount(0);
  });
});

test.describe("the list, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Stop never runs on a full swipe: the row opens, and the tile stops it", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    const swiped = await swipeRow(page, "Running thing", -330);
    await expect(swiped).toHaveAttribute("data-open", "trailing");
    await page.waitForTimeout(300);
    expect(fake.sent).toEqual([]);
    await swiped.locator("[data-slot=swipe-action]", { hasText: "Stop" }).click();
    await expect.poll(() => fake.sent).toEqual([`stop ${listId(2)}`]);
  });

  test("Cancel task never runs on a full swipe either, and its tile asks first", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    const swiped = await swipeRow(page, "Planned thing", -330);
    await expect(swiped).toHaveAttribute("data-open", "trailing");
    expect(fake.sent).toEqual([]);
    await swiped.locator("[data-slot=swipe-action]", { hasText: "Cancel task" }).click();
    const ask = page.getByRole("alertdialog", { name: "Cancel this task?" }).or(page.getByRole("dialog", { name: "Cancel this task?" }));
    await expect(ask.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    expect(fake.sent).toEqual([]);
  });

  test("a leading swipe only opens the screen, and none starts at the screen's edge", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    // From the back edge it's the system's gesture: the row stays.
    const edge = await swipeRow(page, "Review thing", 150, 8);
    await expect(edge).not.toHaveAttribute("data-open", /.+/);
    await swipeRow(page, "Review thing", 330);
    await expect(page).toHaveURL(new RegExp(`/tasks/${listId(5)}/review$`));
    expect(fake.sent).toEqual([]);
  });

  test("every swipe action is in the row's menu, reached by keyboard", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    await row(page).filter({ hasText: "Review thing" }).getByRole("link").focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Review", "Stop", "Open", "Open chat"]);
    await page.keyboard.press("Escape");
    await row(page).filter({ hasText: "Planned thing" }).getByRole("link").focus();
    await page.keyboard.press("ContextMenu");
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Plan", "Cancel task", "Open", "Open chat"]);
    await page.keyboard.press("Escape");
    // An ended task has no swipe, and its menu still opens.
    await row(page).filter({ hasText: "Done thing" }).getByRole("link").focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Open", "Open chat"]);
    await page.keyboard.press("Escape");
    expect(fake.sent).toEqual([]);
  });

  test("Check again reads the list again, as a pull does", async ({ page }) => {
    const fake = await openList(page, "/tasks", LIST);
    await expect(row(page)).toHaveCount(6);
    const before = fake.reads;
    await place(page).getByRole("button", { name: "Check again" }).click();
    await expect.poll(() => fake.reads).toBeGreaterThan(before);
  });
});

for (const theme of ["light", "dark"] as const) {
  for (const [name, width, height] of [
    ["laptop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test.describe(`list states, axe, ${theme}, ${name}`, () => {
      test.use({ viewport: { width, height } });
      for (const [state, tasks, chipName] of [
        ["the list", LIST, null],
        ["nothing waiting", LIST.filter((t) => t.state !== "needs_you"), "Waiting"],
        ["no tasks", [], null],
      ] as const) {
        test(`${state} finds nothing serious`, async ({ page }) => {
          await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
          await openList(page, "/tasks", [...tasks]);
          if (chipName) await chip(page, chipName).click();
          await expect(place(page)).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          await expectNoBlockingViolations(page);
        });
      }

      if (width >= 1024)
        test("a running task, selected, keeps its live status word readable", async ({ page }) => {
          await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
          await openList(page, `/tasks/${listId(2)}`, [...LIST]);
          const selected = place(page).locator('[data-slot="list-row"][data-selected]');
          await expect(selected).toContainText("Running thing");
          await expect(selected.locator('[data-slot="list-row-status"]')).toContainText("Running");
          await page.mouse.move(0, 0);
          await page.evaluate(() => document.fonts.ready);
          await expectNoBlockingViolations(page);
        });
    });
  }
}
