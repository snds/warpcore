import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";

/**
 * The Monitor's review (Warpcore U-05) in a real browser, against a fake API: a review-size dialog on a desktop and a
 * full-height sheet on a phone, opened from the notifications tray's Open Monitor or the Tasks page head. The monitor's own tests cover
 * the server. Runs in CI, never on Windows.
 */
const SESSION = "11111111-1111-4111-8111-111111111111";
const HELD = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const TRIAGE = "claude://claude.ai/new?q=Triage%20MON-0007";

const ATTENTION = {
  paused: [{ taskId: HELD, sessionId: SESSION, issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: TRIAGE, resumable: true }],
  flagged: [
    { issueId: "MON-0009", code: "PATH-002", title: "The harness path keeps missing", severity: "urgent", sessions: 3, lastSeen: new Date(Date.now() - 2 * 3_600_000).toISOString(), triage: "claude://claude.ai/new?q=Triage%20MON-0009", triageOpenedAt: null },
    { issueId: "MON-0010", code: "LOG-003", title: "A noisy log line", severity: "next_review", sessions: 1, lastSeen: NOW, triage: "claude://claude.ai/new?q=Triage%20MON-0010", triageOpenedAt: NOW },
  ],
};

/** The monitor's one notification, as the server words it. */
const NOTE = {
  id: "44444444-4444-4444-8444-444444444444",
  kind: "monitor",
  tone: "soon",
  title: "The monitor found 3 things",
  body: "1 paused, 2 flagged.",
  at: NOW,
  dueAt: null,
  unread: true,
  fresh: true,
  snoozedUntil: null,
  canSnooze: false,
  action: { kind: "review" },
};

const task = {
  id: HELD,
  sessionId: SESSION,
  sessionTitle: "Repo work",
  title: "Rotate the token",
  instructions: "Rotate the token",
  plan: ["rotate it"],
  state: "needs_you",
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
  waiting: { kind: "monitor", issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: TRIAGE, resumable: true },
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: null,
  createdAt: NOW,
  updatedAt: NOW,
};

type Fake = { attention: typeof ATTENTION; opened: string[] };

async function open(page: Page, path: string): Promise<Fake> {
  const fake: Fake = { attention: structuredClone(ATTENTION), opened: [] };
  const session = { id: SESSION, title: "Repo work", projectTag: "warpcore", partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW, needsYou: false };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/notifications(\?.*)?$/, (r) => r.fulfill({ json: { notifications: [NOTE] } }));
  await page.route("**/api/notifications/*", (r) => r.fulfill({ status: 204 }));
  await page.route("**/api/monitor/attention", (r) => r.fulfill({ json: fake.attention }));
  await page.route(/\/api\/monitor\/issues\/[^/]+\/triage\/opened$/, (r) => {
    fake.opened.push(decodeURIComponent(r.request().url().split("/issues/")[1]!.split("/")[0]!));
    return r.fulfill({ json: { opened: true } });
  });
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/(docs|tasks)$/, (r) => r.fulfill({ json: r.request().url().endsWith("docs") ? { docs: [] } : { tasks: [], available: true } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => r.fulfill({ json: { tasks: [task], available: true } }));
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}(\/[a-z]+)?$/, (r) => r.fulfill({ json: { task, trace: [] } }));
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  return fake;
}

const review = (page: Page) => page.getByRole("dialog", { name: "Monitor" });
async function reviewFromTray(page: Page) {
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByRole("dialog", { name: "Notifications" }).getByRole("button", { name: /^Open Monitor/ }).click();
}

test.describe("laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the tray's Open Monitor opens the review: overline, both lists, Triage on each row, the foot line, no primary", async ({ page }) => {
    await open(page, "/docs");
    await reviewFromTray(page);
    const layer = review(page);
    await expect(layer).toBeVisible();
    await expect(layer.getByText("Monitor · 1 paused · 2 flagged")).toBeVisible();
    const paused = layer.getByRole("list", { name: "Paused" });
    await expect(paused.getByRole("listitem")).toHaveCount(1);
    await expect(paused).toContainText("BND-001 · MON-0007");
    await expect(paused.getByRole("button", { name: "Triage BND-001" })).toBeVisible();
    const flagged = layer.getByRole("list", { name: "Flagged" });
    await expect(flagged.getByRole("listitem")).toHaveCount(2);
    await expect(flagged.locator('[data-flag="MON-0009"]')).toContainText(/PATH-002 · 3 sessions · (\d{1,2}:\d\d\s[AP]M|[A-Z][a-z]{2})/);
    await expect(flagged.locator('[data-flag="MON-0009"]').getByText("Urgent", { exact: true })).toBeVisible();
    await expect(flagged.locator('[data-flag="MON-0010"]').getByText("Next review", { exact: true })).toBeVisible();
    // A triage session already opened says so, with its check.
    await expect(flagged.getByRole("button", { name: "Triage LOG-003, opened" })).toBeVisible();
    await expect(layer.getByText("Triage opens Claude Desktop, with the prompt filled in.")).toBeVisible();
    await expect(layer.locator('[data-slot="button"][data-variant="default"]')).toHaveCount(0);
    await expectNoBlockingViolations(page);
    // In both grounds.
    await page.emulateMedia({ colorScheme: "light" });
    await expectNoBlockingViolations(page);
  });

  test("Triage tells the monitor and marks the row opened", async ({ page }) => {
    const fake = await open(page, "/docs");
    await reviewFromTray(page);
    const flagged = review(page).getByRole("list", { name: "Flagged" });
    await flagged.getByRole("button", { name: "Triage PATH-002" }).click();
    await expect.poll(() => fake.opened).toEqual(["MON-0009"]);
    await expect(flagged.getByRole("button", { name: "Triage PATH-002, opened" })).toBeVisible();
  });

  test("a paused row opens its task, from the page head's way in", async ({ page }) => {
    await open(page, "/tasks");
    // On a desktop the Board's head actions stand in the title row (page review, 2026-11-28).
    await page.locator('[data-slot="title-row"]').getByRole("button", { name: "Monitor · 3" }).click();
    const layer = review(page);
    await layer.getByRole("list", { name: "Paused" }).getByRole("button", { name: "A secret written to a log" }).click();
    await expect(layer).toHaveCount(0);
    await expect(page).toHaveURL(`/tasks/${HELD}`);
  });

  test("when everything clears while it's open, it says nothing is held", async ({ page }) => {
    const fake = await open(page, "/docs");
    await reviewFromTray(page);
    await expect(review(page).getByRole("list", { name: "Paused" })).toBeVisible();
    fake.attention = { paused: [], flagged: [] };
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(review(page).getByText("Nothing held")).toBeVisible();
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a full-height sheet, with Triage and Open task in each row's menu", async ({ page }) => {
    const fake = await open(page, "/tasks");
    await page.getByRole("region", { name: "Board" }).getByRole("button", { name: /^Monitor/ }).click();
    const layer = review(page);
    await expect(layer).toBeVisible();
    const box = (await layer.boundingBox())!;
    expect(box.height).toBeGreaterThan(844 * 0.8);
    // The status word joins the meta; no Triage button on the row itself.
    const flagged = layer.getByRole("list", { name: "Flagged" });
    await expect(flagged.locator('[data-flag="MON-0009"]')).toContainText(/PATH-002 · urgent · 3 sessions · (\d{1,2}:\d\d\s[AP]M|[A-Z][a-z]{2})/);
    await expect(layer.getByRole("button", { name: /^Triage / })).toHaveCount(0);
    await expectNoBlockingViolations(page);

    const pausedRow = layer.getByRole("list", { name: "Paused" }).getByRole("listitem").first();
    await pausedRow.getByRole("button", { name: /^More actions/ }).click();
    await expect(page.getByRole("menuitem", { name: "Open task" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Open task" })).toHaveCount(0);
    await pausedRow.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: "Triage BND-001" }).click();
    await expect.poll(() => fake.opened).toEqual(["MON-0007"]);
  });

  test("Open task, from a paused row's menu", async ({ page }) => {
    await open(page, "/tasks");
    await page.getByRole("region", { name: "Board" }).getByRole("button", { name: /^Monitor/ }).click();
    const row = review(page).getByRole("list", { name: "Paused" }).getByRole("listitem").first();
    // A mouse shows the row's menu button on hover; a finger always sees it.
    await row.hover();
    await row.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: "Open task" }).click();
    await expect(page).toHaveURL(`/tasks/${HELD}`);
  });
});

test.describe("phone, Board's head", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("the monitor is an icon with its count, so the title keeps its whole word (phone QA, 2026-11-28)", async ({ page }) => {
    await open(page, "/tasks");
    const board = page.getByRole("region", { name: "Board" });
    await expect(board.getByRole("button", { name: /^Monitor/ })).toBeVisible();
    const title = board.locator('[data-slot="page-head-title"]');
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});
