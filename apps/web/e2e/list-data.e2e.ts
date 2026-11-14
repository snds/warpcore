import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The conversation list against a small stand-in for the API that remembers what's changed. */
const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const HOUR = 60 * 60 * 1000;
/**
 * Midday on a fixed day, here and in the browser. The list groups by calendar day, so on the real clock a run that
 * crossed midnight put "an hour ago" under Yesterday (CI, 2026-11-07, just after 00:00 UTC).
 */
const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();
const STARTED = Date.now();
const now = () => NOW + (Date.now() - STARTED);
const hoursAgo = (hours: number) => new Date(now() - hours * HOUR).toISOString();

type Row = Record<string, unknown> & { id: string; title: string | null };

const make = (n: number, title: string, fields: Record<string, unknown> = {}): Row => ({
  id: id(n),
  title,
  projectTag: null,
  partition: "personal",
  lastSeq: 2,
  createdAt: hoursAgo(1),
  updatedAt: hoursAgo(n),
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  ...fields,
});

const ALIASES = [
  { alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" },
  { alias: "strongest", description: "Billed", model: "anthropic/c", fallback: "anthropic/c" },
];

async function open(page: Page, rows: Row[], path = "/new") {
  const state = { rows: [...rows], created: [] as unknown[], searches: [] as string[], failNext: false, canvases: [] as object[] };
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      state.created.push(body);
      const row = make(90, String(body.title), { ...body, updatedAt: new Date(now()).toISOString(), lastSeq: 0 });
      state.rows.push(row);
      return r.fulfill({ status: 201, json: { session: row } });
    }
    const archived = new URL(r.request().url()).searchParams.get("archived") === "true";
    return r.fulfill({ json: { sessions: state.rows.filter((s) => Boolean(s.archivedAt) === archived) } });
  });
  await page.route("**/api/sessions/search*", (r) => {
    const q = new URL(r.request().url()).searchParams.get("q") ?? "";
    state.searches.push(q);
    const hits = state.rows.filter((s) => s.title?.toLowerCase().includes(q.toLowerCase()));
    return r.fulfill({ json: { results: [...hits.map((session) => ({ session, snippet: null })), ...(q === "tides" ? [{ session: state.rows[0], snippet: "how do tides work?" }] : [])] } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
    const target = r.request().url().split("/").at(-1)!;
    const row = state.rows.find((s) => s.id === target);
    if (!row) return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such session." } } });
    if (state.failNext && r.request().method() !== "GET") {
      state.failNext = false;
      return r.fulfill({ status: 500, json: { error: { code: "internal", message: "The server couldn't do that." } } });
    }
    if (r.request().method() === "DELETE") {
      state.rows = state.rows.filter((s) => s !== row);
      return r.fulfill({ status: 204 });
    }
    if (r.request().method() === "PATCH") {
      const change = r.request().postDataJSON() as Record<string, unknown>;
      if ("title" in change) row.title = change.title as string;
      if ("projectTag" in change) row.projectTag = change.projectTag;
      if ("pinned" in change) row.pinnedAt = change.pinned ? new Date(now()).toISOString() : null;
      if ("archived" in change) row.archivedAt = change.archived ? new Date(now()).toISOString() : null;
      return r.fulfill({ json: { session: { ...row, replyState: null } } });
    }
    return r.fulfill({ json: { session: row } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: state.canvases } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => {
    if (r.request().method() === "POST") {
      return r.fulfill({
        status: 201,
        json: { message: { id: id(70), sessionId: id(90), seq: 1, role: "user", content: "x", status: "complete", toolCalls: null, toolCallId: null, alias: "general", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: hoursAgo(0) } },
      });
    }
    return r.fulfill({ json: { messages: [] } });
  });
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/replies$/, (r) => r.fulfill({ status: 503, json: { error: { code: "gateway_unavailable", message: "No model gateway is connected." } } }));
  await page.clock.setFixedTime(NOW);
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return state;
}

const list = (page: Page) => page.getByRole("navigation", { name: "Conversations" });
const row = (page: Page, name: string | RegExp) => list(page).getByRole("listitem").filter({ hasText: name });
const act = async (page: Page, name: string | RegExp, action: string) => {
  await row(page, name).hover();
  await row(page, name).getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};
const viewMenu = (page: Page) => page.getByRole("button", { name: /^Sort and filter/ });
const groupLabels = (page: Page) => list(page).getByRole("group").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
const titles = (page: Page) => list(page).getByRole("listitem").locator('[data-slot="item-title"]').allInnerTexts();

test.use({ viewport: { width: 1440, height: 900 } });

test("groups by date to begin with, and sorts by name when asked", async ({ page }) => {
  await open(page, [make(1, "Zebra"), make(2, "Apple"), make(60, "Ancient")]);
  await expect.poll(() => groupLabels(page)).toEqual(["Today", "This week"]);
  expect(await titles(page)).toEqual(["Zebra", "Apple", "Ancient"]);

  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Name" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["Apple", "Zebra", "Ancient"]);
});

test("keeps a long title to one line, clear of the row's actions", async ({ page }) => {
  await open(page, [make(1, "A long conversation title that certainly won't fit on one row of this list")]);
  const long = row(page, /A long conversation/);
  await long.hover();
  const title = (await long.locator('[data-slot="item-title"] span').last().boundingBox())!;
  const actions = (await long.getByRole("button", { name: "Conversation actions" }).boundingBox())!;
  expect(title.x + title.width).toBeLessThanOrEqual(actions.x);
  expect(title.height).toBeLessThan(30);
});

test("remembers how it's arranged", async ({ page }) => {
  await open(page, [make(1, "Zebra"), make(2, "Apple")]);
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "None" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(row(page, "Zebra")).toBeVisible();
  expect(await groupLabels(page)).toEqual([null]);
});

test("renames, in the list and in the header", async ({ page }) => {
  await open(page, [make(1, "Old name")], `/c/${id(1)}`);
  await act(page, "Old name", "Rename");
  const name = page.getByRole("textbox", { name: "Name" });
  await expect(name).toHaveValue("Old name");
  await name.fill("  New name  ");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "New name")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New name" })).toBeVisible();
});

test("won't save an empty name, and keeps the dialog when a save fails", async ({ page }) => {
  const state = await open(page, [make(1, "Old name")]);
  await act(page, "Old name", "Rename");
  await page.getByRole("textbox", { name: "Name" }).fill("   ");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();

  state.failNext = true;
  await page.getByRole("textbox", { name: "Name" }).fill("New");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText("The server couldn't do that.");
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("New");
});

test("sets a project, offers it for the next one, groups and filters by it", async ({ page }) => {
  await open(page, [make(1, "First"), make(2, "Second")]);
  await act(page, "First", "Project");
  await page.getByRole("textbox", { name: "Project" }).fill("warpcore");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "First")).toContainText("warpcore");

  await act(page, "Second", "Project");
  await page.getByRole("group", { name: "Your projects" }).getByRole("button", { name: "warpcore" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Second")).toContainText("warpcore");

  await act(page, "Second", "Project");
  await page.getByRole("textbox", { name: "Project" }).fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Second")).not.toContainText("warpcore");

  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Project", exact: true }).click();
  await expect.poll(() => groupLabels(page)).toEqual(["warpcore", "No project"]);
  await page.getByRole("menuitemradio", { name: "warpcore" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["First"]);

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect.poll(() => titles(page)).toEqual(["First", "Second"]);
});

test("pins to the top, and unpins", async ({ page }) => {
  await open(page, [make(1, "Newer"), make(50, "Older")]);
  await act(page, "Older", "Pin");
  await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
  expect(await titles(page)).toEqual(["Older", "Newer"]);
  await act(page, "Older", "Unpin");
  await expect.poll(() => titles(page)).toEqual(["Newer", "Older"]);
});

test("archives out of the list, shows archived ones when asked, and brings them back", async ({ page }) => {
  await open(page, [make(1, "Keep"), make(2, "Tuck away")]);
  await act(page, "Tuck away", "Archive");
  await expect(row(page, "Tuck away")).toHaveCount(0);

  await viewMenu(page).click();
  await page.getByRole("menuitemcheckbox", { name: "Archived only" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["Tuck away"]);

  await act(page, "Tuck away", "Unarchive");
  await expect(list(page)).toContainText("Nothing here with these filters.");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect.poll(() => titles(page)).toEqual(["Keep", "Tuck away"]);
});

test("archiving the open conversation goes to a new one, and Undo goes back to it", async ({ page }) => {
  await open(page, [make(1, "Open")], `/c/${id(1)}`);
  await act(page, "Open", "Archive");
  await expect(page).toHaveURL(/\/new$/);
  await expect(page.getByRole("heading", { name: "New conversation" })).toBeVisible();
  // No dialog: it's done, and the toast offers it back.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Open")).toBeVisible();
  await expect(page).toHaveURL(`/c/${id(1)}`);
});

test("Undo pins again what was unpinned", async ({ page }) => {
  await open(page, [make(1, "Newer"), make(50, "Older")]);
  await act(page, "Older", "Pin");
  await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
  await act(page, "Older", "Unpin");
  await expect.poll(() => titles(page)).toEqual(["Newer", "Older"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
});

test("asks before deleting, then it's gone", async ({ page }) => {
  await open(page, [make(1, "Doomed")], `/c/${id(1)}`);
  await act(page, "Doomed", "Delete");
  await expect(page.getByRole("dialog")).toContainText("gone for good");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "Doomed")).toBeVisible();

  await act(page, "Doomed", "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, "Doomed")).toHaveCount(0);
  await expect(page).toHaveURL(/\/new$/);
});

test("says when deleting a conversation takes canvases with it", async ({ page }) => {
  const state = await open(page, [make(1, "With a canvas")]);
  state.canvases = [
    { id: id(80), sessionId: id(1), kind: "canvas", title: "Plan", createdAt: hoursAgo(1), updatedAt: hoursAgo(1) },
    { id: id(81), sessionId: id(1), kind: "note", title: "One", createdAt: hoursAgo(1), updatedAt: hoursAgo(1) },
    { id: id(82), sessionId: id(1), kind: "note", title: "Two", createdAt: hoursAgo(1), updatedAt: hoursAgo(1) },
  ];
  await act(page, "With a canvas", "Delete");
  await expect(page.getByRole("dialog")).toContainText("and its canvas and its 2 notes");
});

test("says when a conversation it has open was deleted elsewhere", async ({ page }) => {
  const state = await open(page, [make(1, "Here")], `/c/${id(1)}`);
  state.rows = [];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page).toHaveURL(/\/new$/);
  await expect(page.getByText("That conversation isn't here any more.")).toBeVisible();
});

test("doesn't treat an older conversation coming to the top as news", async ({ page }) => {
  const state = await open(page, [make(1, "Newest"), make(2, "Older"), make(3, "Reading")], `/c/${id(3)}`);
  state.rows = state.rows.slice(1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(page, "Newest")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/c/${id(3)}$`));
  await expect(page.getByText(/New activity/)).toHaveCount(0);
});

test("shows what's running and what failed", async ({ page }) => {
  await open(page, [make(1, "Busy", { replyState: "running" }), make(2, "Broken", { replyState: "failed" }), make(3, "Fine")]);
  await expect(row(page, "Busy")).toContainText("Running");
  await expect(row(page, "Broken")).toContainText("Failed");
  await expect(row(page, "Fine")).not.toContainText(/Running|Failed/);
});

test("starts with everything read, then marks what's new until it's opened", async ({ page }) => {
  const state = await open(page, [make(1, "Quiet"), make(2, "Talkative")]);
  await expect(row(page, "Talkative")).toBeVisible();
  await expect(row(page, "Talkative")).not.toContainText("Unread");

  state.rows.find((s) => s.title === "Talkative")!.lastSeq = 5;
  // The filter's refresh is what's being tested, so `updatedAt` stays put and nothing navigates.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(page, "Talkative")).toContainText("Unread");
  await expect(row(page, "Quiet")).not.toContainText("Unread");

  await row(page, "Talkative").getByRole("button", { name: /Talkative/ }).click();
  await expect(page.getByRole("heading", { name: "Talkative" })).toBeVisible();
  await page.getByRole("button", { name: "New conversation" }).first().click();
  await expect(row(page, "Talkative")).not.toContainText("Unread");

  await page.reload();
  await expect(row(page, "Talkative")).toBeVisible();
  await expect(row(page, "Talkative")).not.toContainText("Unread");
});

test("searches titles and message text, marks the match, and opens the result", async ({ page }) => {
  const state = await open(page, [make(1, "Ocean notes"), make(2, "Recipes")]);
  const box = page.getByRole("searchbox", { name: "Search conversations" });
  await box.fill("rec");
  await expect.poll(() => titles(page)).toEqual(["Recipes"]);
  expect(state.searches).toEqual(["rec"]);

  await box.fill("tides");
  await expect(list(page).locator("mark")).toHaveText("tides");

  await row(page, "Ocean notes").getByRole("button", { name: /Ocean notes/ }).click();
  await expect(page.getByRole("heading", { name: "Ocean notes" })).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect.poll(() => titles(page)).toEqual(["Ocean notes", "Recipes"]);
});

test("says when a search finds nothing, and doesn't search on punctuation alone", async ({ page }) => {
  const state = await open(page, [make(1, "Ocean notes")]);
  const box = page.getByRole("searchbox", { name: "Search conversations" });
  await box.fill("???");
  await page.waitForTimeout(400);
  expect(state.searches).toEqual([]);
  await box.fill("zzz");
  await expect(list(page)).toContainText("Nothing matches that.");
});

test("a new work conversation is created as work, with cloud aliases off the menu", async ({ page }) => {
  const state = await open(page, [make(1, "Earlier")]);
  await page.getByRole("button", { name: /^Alias:/ }).click();
  await page.getByRole("option", { name: /^Strongest/ }).click();
  await expect(page.getByRole("button", { name: /^Alias:/ })).toHaveText(/^Strongest/);

  await page.getByRole("button", { name: "Work conversation" }).click();
  await expect(page.getByRole("button", { name: /^Alias:/ })).toHaveText(/Auto · General/);
  await page.getByRole("button", { name: /^Alias:/ }).click();
  await expect(page.getByRole("option", { name: /^Strongest/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("textbox", { name: "Message" }).fill("Something for the office");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => state.created).toEqual([{ title: "Something for the office", partition: "work" }]);
  await expect(page.getByRole("button", { name: "Work conversation" })).toHaveCount(0);
});

test("offers the work filter only once there's a work conversation", async ({ page }) => {
  await open(page, [make(1, "Mine")]);
  await viewMenu(page).click();
  await expect(page.getByRole("menuitemradio", { name: "Work" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await open(page, [make(1, "Mine"), make(2, "Job", { partition: "work" })]);
  await expect(row(page, "Job")).toContainText("Work");
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Work" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["Job"]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the actions work from inside the sheet", async ({ page }) => {
    await open(page, [make(1, "On the go")]);
    await page.getByRole("button", { name: "Show conversations" }).click();
    const actions = row(page, "On the go").getByRole("button", { name: "Conversation actions" });
    await expect(actions).toHaveCSS("opacity", "1");
    await actions.click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Renamed on the go");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(row(page, "Renamed on the go")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  });

  test("Undo after archiving is in reach inside the sheet", async ({ page }) => {
    await open(page, [make(1, "Keep"), make(2, "Tuck away")]);
    await page.getByRole("button", { name: "Show conversations" }).click();
    await act(page, "Tuck away", "Archive");
    await expect(row(page, "Tuck away")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).tap();
    await expect(row(page, "Tuck away")).toBeVisible();
  });
});

test.describe("accessibility", () => {
  // The same bar as a11y.e2e.ts, with what only appears once the list has data in it.
  const check = async (page: Page) => {
    // Mid-fade, a dialog's text reads as low contrast.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    });
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join(", ")}`)).toEqual([]);
  };

  test("the list, with status and groups", async ({ page }) => {
    await open(page, [make(1, "Busy", { replyState: "running", pinnedAt: hoursAgo(1) }), make(2, "Broken", { replyState: "failed" }), make(3, "Plain", { projectTag: "warpcore", partition: "work" })]);
    await check(page);
  });

  test("a row's menu, the view menu and each dialog", async ({ page }) => {
    await open(page, [make(1, "Plain", { projectTag: "warpcore" }), make(2, "Other", { projectTag: "legion" })]);
    await row(page, "Plain").hover();
    await row(page, "Plain").getByRole("button", { name: "Conversation actions" }).click();
    await check(page);
    await page.keyboard.press("Escape");

    await viewMenu(page).click();
    await check(page);
    await page.keyboard.press("Escape");

    for (const action of ["Rename", "Project", "Delete"]) {
      await act(page, "Plain", action);
      await expect(page.getByRole("dialog")).toBeVisible();
      await check(page);
      await page.getByRole("button", { name: "Cancel" }).click();
    }
  });

  test("a search with a marked match", async ({ page }) => {
    await open(page, [make(1, "Ocean notes")]);
    await page.getByRole("searchbox", { name: "Search conversations" }).fill("tides");
    await expect(list(page).locator("mark")).toBeVisible();
    await check(page);
  });
});

/**
 * A conversation whose task waits on the person, marked in the list. From e2e/tasks.e2e.ts, with the stand-in it ran
 * against: in this describe, open() is that file's, whose task the test moves along by hand.
 */
test.describe("a task that needs you", () => {
  const SESSION = "11111111-1111-4111-8111-111111111111";
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const TASK = "22222222-2222-4222-8222-222222222222";
  const EPOCH = new Date(0).toISOString();

  type Fake = { task: Record<string, unknown> | null; trace: { seq: number; at: string; event: Record<string, unknown> }[] };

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
    context: { state: "attached", skills: ["readme", "voice"], files: [{ path: "03-skills/readme/SKILL.md", tokens: 840 }, { path: "02-shared-references/voice-and-tone.md", tokens: 2400 }], tokens: 3240, left: [] },
    elapsedMs: null,
    createdAt: EPOCH,
    updatedAt: EPOCH,
    ...over,
  });

  const session = (id: string, title: string, needsYou: boolean) => ({ id, title, projectTag: "warpcore", partition: "personal", lastSeq: 0, createdAt: EPOCH, updatedAt: EPOCH, needsYou });

  async function open(page: Page, path: string, fake: Fake) {
    const view = () => (fake.task ? [fake.task] : []);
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
    await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
      const url = new URL(r.request().url());
      const state = url.searchParams.get("state");
      const sessionId = url.searchParams.get("sessionId");
      return r.fulfill({ json: { tasks: view().filter((t) => (!state || t.state === state) && (!sessionId || t.sessionId === sessionId)), available: true } });
    });
    await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { task: fake.task, trace: fake.trace } }));
    await page.goto(path);
  }

  /** What the run would do next, as the server would report it on the next look. */
  function askQuestion(fake: Fake) {
    fake.trace.push({ seq: fake.trace.length + 1, at: EPOCH, event: { type: "needs_input", step: 0, question: "Can I install vitest?" } });
    fake.task = { ...fake.task!, state: "needs_you", progress: null, waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 }, updatedAt: new Date().toISOString() };
  }

  const newFake = (task: Record<string, unknown> | null = null): Fake => ({ task, trace: [] });

  test("the conversation row shows the attention dot", async ({ page }) => {
    const fake = newFake();
    await open(page, `/c/${OTHER}`, fake);
    fake.task = baseTask();
    askQuestion(fake);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const row = page.getByRole("listitem").filter({ hasText: "Repo work" });
    await expect(row.locator("[data-slot=indicator][data-kind=attention]")).toBeVisible({ timeout: 20_000 });
  });
});
