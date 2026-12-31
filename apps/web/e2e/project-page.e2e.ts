import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Chat, type Task } from "./support/found";

/**
 * The project page (Warpcore canvas, Project and Threads A): a chat in a project has the project's
 * threads beside it: what it made, then Needs you, Working, Talk only, and Done, which starts folded.
 * Against a small stand-in for the API. Runs in CI, never on Windows.
 */

const HARBOUR = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();
const PROJECT = { id: HARBOUR, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false };

const OWN = chat(1, "Harbour", "", { projectId: HARBOUR, kind: "project_chat" });
const PLANS = chat(2, "Harbour plans", "", { projectId: HARBOUR, kind: "conversation" });
const NOTES = chat(3, "Should notes be per device?", "", { projectId: HARBOUR, kind: "conversation" });
const ELSEWHERE = chat(4, "Weekend plan", "", { kind: "conversation" });
const QUESTION = task(1, PLANS, "Add axe to the dev dependencies", "Add axe", {
  state: "needs_you",
  projectId: HARBOUR,
  waiting: { kind: "question", question: "Can I add @axe-core/playwright?", permission: true, expiresInMs: 600_000 },
});
const RUNNING = task(2, PLANS, "Chart the harbour", "Chart it", { state: "working", projectId: HARBOUR, spentUsd: 0.4, updatedAt: NOW, work: { state: "working", group: "working", recap: { state: "working", headline: "Working", happened: "Step 2 of 3: Draw both piers with a berth for every boat that stays the winter", needsYou: null }, unread: true } });
const DONE = task(3, PLANS, "Back up before each deploy", "Back up", { state: "done", projectId: HARBOUR, resultUrl: "https://github.com/snds/hello/pull/12" });
const PROPOSAL = { id: "p1", itemId: null, projectId: HARBOUR, path: "deploy.md", before: "Deploys run straight from main.", after: "Deploys back up first.", diff: "-Deploys run straight from main.\n+Deploys back up first.", state: "waiting", createdAt: NOW };

// What the project made: a page and a note of the plans chat, a page of the project's own chat, and a canvas whose chat is gone.
const PAGE = (title: string, body: string) => `Here it is.\n\n\`\`\`html\n<title>${title}</title>\n<style>body{padding:24px} .c{border:1px solid var(--line-rule);border-radius:12px;padding:16px;margin-top:12px} button{margin-top:16px;padding:10px 16px;border:0;border-radius:99px;background:var(--primary-fill);color:var(--primary-on-fill)}</style>\n<h1>${title}</h1>\n${body}\n\`\`\``;
const REPLIES: Record<string, { seq: number; content: string }> = {
  [PLANS.id]: { seq: 4, content: PAGE("Harbour map", '<div class="c">North pier, 14 berths</div><div class="c">South pier, 9 berths</div><button>Add a pier</button>') },
  [OWN.id]: { seq: 2, content: PAGE("Tide table", '<div class="c">High 6:12 AM</div><div class="c">Low 12:31 PM</div>') },
};
const CANVAS = "55555555-5555-4555-8555-000000000001";
const NOTE = "55555555-5555-4555-8555-000000000002";
const PULL = { taskId: RUNNING.id, sessionId: PLANS.id, projectId: HARBOUR, number: 47, url: "https://github.com/snds/hello/pull/47", state: "checks", waits: false, endedAt: null };
const MADE = [
  { kind: "page", sessionId: PLANS.id, seq: 4, n: 1, title: "Harbour map", at: NOW },
  { kind: "note", id: NOTE, sessionId: NOTES.id, title: "Notes per device", text: "Keep them on the device they were written on.\nShare one only when asked.", at: NOW },
  { kind: "page", sessionId: OWN.id, seq: 2, n: 1, title: "Tide table", at: NOW },
  { kind: "canvas", id: CANVAS, sessionId: null, title: "Berth plan for the whole of the winter", text: "Boats over 12 m stay on the north pier.\nSmaller ones move south by November.", at: NOW },
];

async function serve(page: Page, { chats = [OWN, PLANS, NOTES, ELSEWHERE], tasks = [QUESTION, RUNNING, DONE], made = [] }: { chats?: Chat[]; tasks?: Task[]; made?: typeof MADE } = {}) {
  const sent = ({ said: _said, ...row }: Chat) => row;
  const applied: string[] = [];
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats.map(sent) });
    if (path === "/projects") return json({ projects: [PROJECT] });
    if (path === `/projects/${HARBOUR}/made`) return json({ items: made });
    if (path === "/pulls") return json({ pulls: made.length ? [PULL] : [] });
    if (path === "/brain/notes") return json({ notes: [], proposals: applied.length ? [] : [PROPOSAL], asOf: NOW });
    if (path === "/brain/proposals/p1/apply") {
      applied.push("p1");
      return json({ note: null });
    }
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") {
      const state = url.searchParams.get("state");
      const sessionId = url.searchParams.get("sessionId");
      return json({ tasks: tasks.filter((t) => (!state || t.state === state) && (!sessionId || t.sessionId === sessionId)), available: true });
    }
    const one = /^\/tasks\/([0-9a-f-]{36})$/.exec(path);
    if (one) {
      const found = tasks.find((t) => t.id === one[1]);
      return found ? json({ task: found, trace: [] }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "That work isn't here." } } });
    }
    const conversation = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path);
    const found = conversation && chats.find((c) => c.id === conversation[1]);
    if (found && conversation) {
      if (!conversation[2]) return json({ session: sent(found) });
      const reply = REPLIES[found.id];
      if (conversation[2].startsWith("/messages") && made.length > 0 && reply && url.searchParams.get("after") === String(reply.seq - 1))
        return json({ messages: [{ id: found.id, sessionId: found.id, seq: reply.seq, role: "assistant", content: reply.content, status: "complete", toolCalls: null, toolCallId: null, alias: "general", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW }] });
      if (conversation[2].startsWith("/messages")) return json({ messages: [] });
      if (conversation[2] === "/replies/active") return json({ reply: null });
      if (conversation[2] === "/docs") return json({ docs: [] });
      if (conversation[2] === "/tasks") return json({ tasks: tasks.filter((t) => t.sessionId === found.id), available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
}

const threads = (page: Page) => page.locator('[data-slot="project-threads"]');
const group = (page: Page, name: string) => threads(page).getByRole("list", { name, exact: true });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a project's chat opens with its panel on Threads, by attention, with no count on the tab (TH.5, page review issue 3)", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    // A project's own chat adds Threads to the panel; its threads have no column of their own.
    const tabs = page.getByRole("tablist", { name: "Chat panel" }).getByRole("tab");
    await expect(tabs).toHaveText(["Threads", "Files", "Artifacts", "About"]);
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("complementary", { name: "Project threads" })).toHaveCount(0);
    // The chat that's open is the project's own, so neither its name nor its row repeats here.
    await expect(threads(page).getByRole("list", { name: "Project chat" })).toHaveCount(0);
    await expect(threads(page).locator("[data-thread-group]")).toHaveCount(4);
    await expect(group(page, "Needs you")).toContainText("Add axe to the dev dependencies");
    await expect(group(page, "Working")).toContainText("Chart the harbour");
    // A conversation with a task in it is that task's thread; the rest are talk.
    await expect(group(page, "Talk only").getByRole("listitem")).toHaveCount(1);
    await expect(group(page, "Talk only")).toContainText("Should notes be per device?");
    await expect(threads(page)).not.toContainText("Weekend plan");

    // Done starts folded, and what's folded is remembered.
    await expect(group(page, "Done")).toHaveCount(0);
    await threads(page).getByRole("button", { name: "Done 1" }).click();
    await expect(group(page, "Done")).toContainText("Back up before each deploy");
    await threads(page).getByRole("button", { name: "Working 1" }).click();
    await page.reload();
    await expect(group(page, "Done")).toContainText("Back up before each deploy");
    await expect(group(page, "Working")).toHaveCount(0);
  });

  test("Threads starts with what the project made, and each thread shows its own (Sean, 2026-12-30)", async ({ page }) => {
    await serve(page, { made: MADE });
    await page.goto(`/c/${OWN.id}`);
    const here = threads(page).getByRole("region", { name: "Made here" });
    await expect(here.getByRole("listitem")).toHaveText([/Harbour map/, /Notes per device/, /Tide table/, /Berth plan for the whole of the winter/]);
    // A page is drawn by the artifact host, and can't be reached inside its picture.
    await expect(here.locator("iframe").first().contentFrame().getByText("North pier, 14 berths")).toBeAttached();
    await expect(here.locator("[inert] iframe").first()).toBeAttached();
    // Two tasks share the plans chat: the open one that changed last has the pictures. The talk has its own.
    await expect(group(page, "Working").getByRole("link", { name: "Open Harbour map" })).toBeVisible();
    await expect(group(page, "Needs you").getByRole("link", { name: /^Open/ })).toHaveCount(0);
    await expectNoBlockingViolations(page);
    if (process.env.MADE_SHOTS) await page.waitForTimeout(800).then(() => page.screenshot({ path: `${process.env.MADE_SHOTS}/desktop.png` }));
    // Its pull request hangs under it too.
    await expect(group(page, "Working").getByRole("link", { name: "Pull request 47 has checks running" })).toHaveAttribute("href", PULL.url);
    // The arrow moves the row along, and goes at its end.
    const more = here.locator("[data-after]");
    await expect(more).toHaveCount(1);
    const next = here.getByRole("button", { name: "More", includeHidden: true });
    await expect(async () => {
      if (await next.isVisible()) await next.click({ timeout: 500 });
      await expect(more).toHaveCount(0, { timeout: 500 });
    }).toPass();
    await expect(here.getByRole("button", { name: "Back", includeHidden: true })).toBeVisible();
    await here.getByRole("button", { name: "Made here" }).click();
    await expect(here.getByRole("listitem")).toHaveCount(0);
    await here.getByRole("button", { name: "Made here" }).click();
    await expect(here.getByRole("link", { name: /Berth plan/ })).toHaveAttribute("href", `/docs/${CANVAS}`);
    await group(page, "Talk only").getByRole("link", { name: "Open Notes per device" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${NOTES.id}\\?beside=note:${NOTE}`));
  });

  test("what was made since the last look is marked New", async ({ page }) => {
    await page.addInitScript(([id]) => localStorage.setItem("warpcore.madeSeen", JSON.stringify({ [id!]: "2026-01-01T00:00:00.000Z" })), [HARBOUR]);
    await serve(page, { made: [MADE[0]!, { ...MADE[2]!, at: "2025-12-01T00:00:00.000Z" }] });
    await page.goto(`/c/${OWN.id}`);
    const here = threads(page).getByRole("region", { name: "Made here" });
    await expect(here.getByRole("listitem")).toHaveText([/New/, /^(?!.*New).*Tide table/]);
  });

  test("a project that has made nothing has no Made here", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    await expect(group(page, "Working")).toBeVisible();
    await expect(threads(page).getByRole("region", { name: "Made here" })).toHaveCount(0);
  });

  test("a task's thread opens its chat with the task beside it, marked current", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    await group(page, "Working").getByRole("link", { name: /Chart the harbour/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${PLANS.id}\\?beside=task:${RUNNING.id}`));
  });

  test("a chat in no project keeps the conversation list", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${ELSEWHERE.id}`);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(threads(page)).toHaveCount(0);
  });

  test("the panel's About tab: its repo, a change to add, and its pull requests", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${OWN.id}`);
    const panel = page.getByRole("complementary", { name: "Chat panel" });
    await panel.getByRole("tab", { name: "About" }).click();
    const about = page.locator('[data-slot="about-project"]');
    await expect(about.getByRole("region", { name: "This project" })).toBeVisible();
    // No running counts or month figures (no extra numerics).
    await expect(about).not.toContainText("1 waiting");
    await expect(about).toContainText("snds/hello");
    await expect(about).not.toContainText("$0.40");
    await expect(about.getByRole("region", { name: "Pull requests" })).toContainText("hello 12");
    await about.locator("[data-proposal]").getByRole("button", { name: "Add it" }).click();
    await expect(about.locator("[data-proposal]")).toHaveCount(0);
  });

  test("a chat in no project has no Threads", async ({ page }) => {
    await serve(page);
    await page.goto(`/c/${ELSEWHERE.id}`);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.getByRole("button", { name: /^Show panel/ }).click();
    await expect(page.getByRole("tab", { name: "Files" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Threads" })).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`the Threads tab has no blocking violations, ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await serve(page);
      await page.goto(`/c/${OWN.id}`);
      await expect(group(page, "Needs you")).toBeVisible();
      await expectNoBlockingViolations(page);
    });
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const theme of ["light", "dark"] as const) {
    test(`the project's Threads starts with what it made, ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await serve(page, { made: MADE });
      await page.goto(`/projects/${HARBOUR}`);
      const here = threads(page).getByRole("region", { name: "Made here" });
      await expect(here.locator("iframe").first().contentFrame().getByText("North pier, 14 berths")).toBeAttached();
      await expectNoBlockingViolations(page);
      if (process.env.MADE_SHOTS) await page.waitForTimeout(800).then(() => page.screenshot({ path: `${process.env.MADE_SHOTS}/phone-${theme}.png` }));
      // The row runs on sideways; the page itself never does.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      expect(await threads(page).locator(":scope > div").last().evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await here.getByRole("link", { name: /Harbour map/ }).click();
      await expect(page).toHaveURL(new RegExp(`/c/${PLANS.id}\\?beside=page:4\\.1`));
    });
  }
});
