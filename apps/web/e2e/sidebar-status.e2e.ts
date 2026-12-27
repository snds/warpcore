import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { chat, task } from "./support/found";
import { GARDEN, HARBOUR, PLANS, project, QUESTION, RUNNING, serve } from "./support/home-api";

/**
 * What each row of the sidebar says is going on there: dots, a pull request's mark, and how many automations
 * (Sean, 2026-12-26). Runs in CI, never on Windows.
 */
const LONG = chat(4, "Baseline drift check across Unicron and every app that uses it");
const TIDES = chat(2, "Tide tables", "", { replyState: "failed" });
const MONDAY = "2027-01-04T16:40:00.000Z";
const plan = (n: number, title: string, more: object = {}) => ({ id: `99999999-9999-4999-8999-99999999999${n}`, kind: "task", title, instructions: title, projectId: null, schedule: { repeat: "weekly", weekday: 1, time: "08:40", timeZone: "America/Los_Angeles" }, enabled: true, repo: null, spendCapUsd: null, approved: true, nextRunAt: MONDAY, lastRunAt: null, lastOutcome: null, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...more });
const run = (n: number, of: { id: string; title: string }, more: object = {}) => ({ id: `88888888-8888-4888-8888-88888888888${n}`, automationId: of.id, kind: "task", title: of.title, outcome: "started", message: "", at: "2026-12-26T00:00:00.000Z", sessionId: null, taskId: null, seenAt: null, ...more });
const pull = (number: number, state: string, more: object) => ({ taskId: QUESTION.id, sessionId: null, projectId: HARBOUR, number, url: `https://github.com/snds/hello/pull/${number}`, state, endedAt: null, ...more });
const CONTRAST = plan(1, "Weekly contrast check", { projectId: HARBOUR });
const TIDY = plan(2, "Tidy the notes", { projectId: GARDEN, enabled: false, nextRunAt: null });

async function open(page: Page, { theme = "light", plans = [CONTRAST, TIDY], runs = [] as object[] } = {}) {
  await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
  await page.clock.setFixedTime(new Date("2026-12-31T18:00:00.000Z"));
  await serve(page, { chats: [PLANS, TIDES, LONG], tasks: [QUESTION, { ...RUNNING, progress: { step: 2, of: 3 } }, task(5, LONG, "Check drift", "Check", { state: "working", projectId: "33333333-3333-4333-8333-333333333339", progress: { step: 1, of: 4 } })], projects: [project(HARBOUR, "Harbour"), project(GARDEN, "Garden")] });
  await page.route(/\/api\/automations$/, (r) => (r.request().method() === "GET" ? r.fulfill({ json: { automations: plans } }) : r.fallback()));
  await page.route(/\/api\/automations\/runs/, (r) => r.fulfill({ json: { runs } }));
  await page.route("**/api/pulls", (r) => r.fulfill({ json: { pulls: [pull(206, "open", {}), pull(204, "failed", {}), pull(201, "merged", { projectId: GARDEN, sessionId: LONG.id, endedAt: "2026-12-30T00:00:00Z" })] } }));
  await page.goto("/");
}
const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });
const row = (page: Page, name: string | RegExp) => places(page).getByRole("link", { name });

test.use({ viewport: { width: 1440, height: 900 }, timezoneId: "America/Los_Angeles", locale: "en-US" });

for (const theme of ["light", "dark"]) {
  test(`each row says what's going on there, the most pressing first, ${theme}`, async ({ page }) => {
    await open(page, { theme, runs: [run(1, CONTRAST, { outcome: "failed", message: "Signed out of GitHub." })] });
    await expect(row(page, "Harbour, Pull request 204 has failed checks, Pull request 206 is open, 1 question for you, 1 automation couldn't run, Working, step 2 of 3, Runs Monday, 8:40 AM")).toBeVisible();
    // Three dots at most; the pull request most in the way is the one drawn.
    await expect(row(page, /^Harbour/).locator('[data-slot="status-dot"]')).toHaveCount(3);
    await expect(row(page, "Garden, Pull request 201 merged, Automation paused")).toBeVisible();
    await expect(row(page, "Tide tables, A reply didn't finish")).toBeVisible();
    await expect(row(page, /^Automations/)).toHaveAccessibleName("Automations, 2, Weekly contrast check couldn't run");
    await clean(page);
    await page.screenshot({ path: `test-results/shots/sidebar-status-${theme}.png`, clip: { x: 0, y: 0, width: 640, height: 900 } });
  });
}

test("the dots answer at once with a tooltip; the row, after a rest, with a card and a way to each", async ({ page }) => {
  await open(page);
  await row(page, /^Harbour/).locator('[data-slot="status-stack"]').hover();
  await expect(page.locator('[data-slot="status-stack-lines"]')).toContainText("Pull request 206 is open");
  await page.mouse.move(900, 500);
  await row(page, /^Harbour/).hover({ position: { x: 60, y: 16 } });
  const card = page.locator('[data-slot="hover-card-content"]');
  await expect(card).toContainText("Can I add @axe-core/playwright?");
  await expect(card.getByRole("link", { name: "Open: Pull request 204 has failed checks" })).toHaveAttribute("href", "https://github.com/snds/hello/pull/204");
  await page.screenshot({ path: "test-results/shots/sidebar-card.png", clip: { x: 0, y: 0, width: 760, height: 900 } });
  await card.getByRole("link", { name: /^Answer/ }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${PLANS.id}`));
});

test("Recents folded says it on its heading", async ({ page }) => {
  await open(page);
  await expect(row(page, /^Tide tables, A reply/)).toBeVisible();
  await places(page).getByRole("button", { name: /^Recents/ }).click();
  await expect(row(page, /^Tide tables/)).toHaveCount(0);
  await expect(places(page).getByText("Merged, Failed, Working")).toBeAttached();
});

test("an automation just made is new until Automations is opened", async ({ page }) => {
  const plans = [CONTRAST];
  await open(page, { plans });
  await expect(row(page, "Automations, 1")).toBeVisible();
  plans.push(plan(3, "Water the garden", { createdAt: "2026-12-31T18:30:00.000Z" }));
  await page.evaluate(() => window.dispatchEvent(new Event("warpcore:automations-changed")));
  await expect(row(page, "Automations, 2, 1 new: Water the garden")).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-31T19:00:00.000Z"));
  await row(page, /^Automations/).click();
  await expect(row(page, "Automations, 2")).toBeVisible();
});
