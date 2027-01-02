import { expect, test, type Page } from "@playwright/test";
import { recapOf, STATE_LOOK, workStateOf, type TaskView } from "@warpcore/contracts";
import { expectNoBlockingViolations } from "./support/axe";

/**
 * TX6 (T1.5): the Board. Tasks at `/tasks`, All, in Home's groups: every row shows the state's icon, a
 * headline and its line (what it needs, or what happened). At four layouts in both themes, axe clean. Against a
 * fake API; the API's own tests cover how a task's state is derived. Runs in CI, never on Windows.
 */
const VIEWPORTS = [
  { name: "ultrawide", width: 5120, height: 2160 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 390, height: 844 },
];
const THEMES = ["light", "dark"] as const;
const SESSION = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-11-21T12:00:00Z").getTime();
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const id = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;

function task(n: number, over: Partial<TaskView>, unread = false): TaskView {
  const base: TaskView = {
    id: id(n),
    sessionId: SESSION,
    projectId: "33333333-3333-4333-8333-333333333333",
    engine: "claude-code",
    asked: false,
    sessionTitle: "Repo work",
    title: `Task ${n}`,
    instructions: `Task ${n}`,
    plan: ["Read", "Change", "Test"],
    state: "planned",
    stopping: false,
    progress: null,
    stepsDone: 0,
    alias: "coding",
    policy: "auto",
    urgent: false,
    doneWhen: null,
    autonomy: "ask",
    gaming: null,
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
    createdAt: at(120),
    updatedAt: at(n),
    ...over,
  };
  const state = workStateOf(base);
  return { ...base, work: { state, group: STATE_LOOK[state].group, recap: recapOf(base), unread } };
}

const TASKS: TaskView[] = [
  task(1, { title: "Pick the branch", state: "needs_you", waiting: { kind: "question", question: "Which branch?", permission: false, expiresInMs: 600_000 } }, true),
  task(2, { title: "Build the board", state: "working", progress: { step: 2, of: 3 }, elapsedMs: 90_000, stepsDone: 1 }),
  task(3, { title: "Tidy the README", state: "needs_you", waiting: { kind: "proposal", summary: "Tidied", files: [{ path: "README.md", change: "modified" }], applyBlocked: null, applyAs: "pull_request" } }),
  task(4, { title: "Fix the flaky test", state: "failed", outcome: "The test runner crashed." }),
  task(5, { title: "Plan the migration", state: "planned" }),
  task(6, { title: "Answer a question", state: "done", outcome: "Answered in the chat." }),
  task(7, { title: "Ship the fix", state: "done", resolution: "applied", outcome: "Pushed to main." }),
];

async function open(page: Page, theme: (typeof THEMES)[number]) {
  await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) =>
    r.fulfill({ json: { sessions: [{ id: SESSION, title: "Repo work", projectTag: "warpcore", partition: "personal", lastSeq: 0, createdAt: at(200), updatedAt: at(1), needsYou: true }] } }),
  );
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const state = new URL(r.request().url()).searchParams.get("state");
    return r.fulfill({ json: { tasks: TASKS.filter((t) => !state || t.state === state), available: true } });
  });
  await page.goto("/tasks");
  await expect(page.locator("[data-board-group]").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`${viewport.name}, ${theme}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test("groups tasks by attention, what needs you first, with Done shut", async ({ page }) => {
        await open(page, theme);
        const groups = await page.locator("[data-board-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-board-group")));
        expect(groups).toEqual(["needs", "working", "coming", "done"]);
        // Done is shut until opened (D.1): its rows aren't on screen.
        await expect(page.locator(`[data-board-group="done"] [data-task]`)).toHaveCount(0);
        await expect(page.locator(`[data-board-group="needs"] [data-task]`)).toHaveCount(3);
      });

      test("every row shows an icon, a headline and its line, and the page is axe clean", async ({ page }) => {
        await open(page, theme);
        const rows = page.locator("[data-board-group] [data-task]");
        // Five on screen: the two done ones are in Done, which is shut.
        await expect(rows).toHaveCount(5);
        const missing = await rows.evaluateAll((els) =>
          els
            .map((el) => ({
              id: el.getAttribute("data-task"),
              icon: Boolean(el.querySelector('[data-slot="list-row-leading"] [aria-label]')),
              headline: (el.querySelector('[data-slot="list-row-title"]')?.textContent ?? "").trim().length > 0,
              // What happened stands under the title, at every size.
              line: (el.querySelector('[data-slot="list-row-detail"], [data-slot="list-row-meta"]')?.textContent ?? "").trim().length > 0,
            }))
            .filter((r) => !r.icon || !r.headline || !r.line),
        );
        expect(missing).toEqual([]);
        // The unread one says so, apart from its state.
        await expect(page.locator(`[data-task="${id(1)}"] [data-slot="list-row-badge"]`)).toHaveText("New");
        await expectNoBlockingViolations(page);
      });

      test("shows columns where there is room, and keeps the view", async ({ page }) => {
        await open(page, theme);
        const view = page.getByRole("radiogroup", { name: "View" });
        if (viewport.width < 1024) return expect(view).toHaveCount(0);
        await view.getByRole("radio", { name: "Columns" }).click();
        const done = page.locator('[data-board-group="done"]');
        await expect(done.locator("[data-task]")).toHaveCount(2);
        // The keyboard stays on the switch.
        await expect(view.getByRole("radio", { name: "Columns" })).toBeFocused();
        // Four across, none cut off.
        const boxes = await page.locator("[data-board-group]").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((b) => ({ top: b.top, right: b.right })));
        expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
        expect(Math.max(...boxes.map((b) => b.right))).toBeLessThanOrEqual(viewport.width);
        await expectNoBlockingViolations(page);

        await page.getByRole("link", { name: "Build the board" }).click();
        await expect(page.getByRole("dialog", { name: /Build the board/ })).toBeVisible();
        await expect(page).toHaveURL(/\/tasks$/);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);

        await page.reload();
        await expect(done.locator("[data-task]")).toHaveCount(2);
      });
    });
  }
}
