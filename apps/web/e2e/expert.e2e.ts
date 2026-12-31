import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Agent roles canvas, "Picking one yourself": who's in charge of a thread, and putting another in charge. */
const CHAT = "11111111-1111-4111-8111-111111111111";
const THREAD = "22222222-2222-4222-8222-222222222222";
const GARDEN = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-29T10:00:00.000Z";
const base = { projectTag: "Garden", projectId: GARDEN, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW };
const message = (sessionId: string, role: string, content: string, threads: object[] | null) => ({ id: `33333333-3333-4333-8333-0000000000${sessionId.slice(0, 2)}`, sessionId, seq: 1, role, content, threads, status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW });

const people = (...states: string[]) => JSON.stringify({ people: CREW.map((it, at) => ({ ...it, state: states[at], made: states[at] === "done" ? MADE[at] : "" })) });
const CREW = [{ name: "Flows", job: "Count how many taps each way of picking a date takes on a phone." }, { name: "Visuals", job: "Draw three ways it could look, with Unicron parts only." }, { name: "Words", job: "Name each choice." }];
const MADE = ["**Quick picks** takes one tap for most dates. The other two take at least three.", "Quick picks fits above the keyboard.", "Today, Tomorrow, Next week, Pick a date"];
const REPLY = "77777777-7777-4777-8777-777777777777";

async function open(page: Page, at: string, worked = false, crew: "kept" | "live" | null = null) {
  const chat = { ...base, id: CHAT, title: "Garden", kind: "project_chat" };
  const world = { thread: { ...base, id: THREAD, title: "Picking a date on a small phone screen", expert: "design" as string | null }, sent: [] as unknown[] };
  let served = 0;
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const json = (it: unknown, code = 200) => r.fulfill({ status: code, json: it });
    if (path === "/me") return json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions" && r.request().method() === "POST") {
      world.thread = { ...world.thread, expert: null };
      return json({ session: world.thread }, 201);
    }
    if (path === "/sessions") return json({ sessions: [chat, world.thread] });
    if (path === "/projects") return json({ projects: [{ id: GARDEN, name: "Garden", folder: "garden", partition: "personal", archived: false, unsorted: false, createdAt: NOW, updatedAt: NOW }] });
    if (path === `/sessions/${THREAD}` && r.request().method() === "PATCH") {
      const change = r.request().postDataJSON() as { expert: string };
      world.sent.push(change);
      world.thread = { ...world.thread, ...change };
      return json({ session: world.thread });
    }
    if (path === `/sessions/${THREAD}`) return json({ session: world.thread });
    if (path === `/sessions/${CHAT}`) return json({ session: chat });
    if (path === `/sessions/${THREAD}/messages` && r.request().method() === "POST") {
      world.sent.push("message");
      return json({ message: message(THREAD, "user", "Design a date picker.", null) }, 201);
    }
    if (path === `/sessions/${THREAD}/messages`) return json({ messages: [message(THREAD, "user", "Design a date picker.", null), ...(crew === "kept" ? [{ ...message(THREAD, "assistant", "I'm bringing in three others.\n\nQuick picks takes one tap for most dates, so I'd go with it.", null), id: "88888888-8888-4888-8888-888888888888", seq: 2, toolCalls: [{ id: "c1", name: "bring_in", arguments: people("done", "done", "failed") }] }] : [])] });
    if (path.endsWith("/replies/active") && crew === "live" && path.includes(THREAD)) return json({ reply: { id: REPLY, sessionId: THREAD, alias: "draft", state: "running" } });
    if (path.includes(`/replies/${REPLY}/events`)) {
      if (served++) return;
      const events = [{ type: "routing", alias: "draft", model: "ollama_chat/a", routing: "primary" }, { type: "token", text: "I'm bringing in three others." }, ...[["working", "working", "working"], ["done", "working", "working"]].map((it) => ({ type: "tool_call", call: { id: "c1", name: "bring_in", arguments: people(...it) } }))];
      return r.fulfill({ headers: { "content-type": "text/event-stream" }, body: events.map((it, n) => `id: ${n + 1}\ndata: ${JSON.stringify(it)}\n\n`).join("") });
    }
    if (path === `/sessions/${CHAT}/messages`) return json({ messages: [message(CHAT, "assistant", "Design goes first.", [{ id: THREAD, way: "started", title: "Picking a date" }])] });
    if (path === "/tasks") return json({ tasks: worked ? [task] : [], available: true });
    if (path === `/tasks/${TASK}`) return json({ task, trace: [{ seq: 1, at: NOW, event: { type: "reviewed", reviews: REVIEWS, sentBack: false } }] });
    if (path.endsWith("/replies/active")) return json({ reply: null });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/c/${at}`);
  return world;
}
const TASK = "55555555-5555-4555-8555-555555555555";
const REVIEWS = [{ by: "back_end", passes: false, words: "api/dates.ts: anyone can save a date." }, { by: "front_end", passes: true, words: "" }, { by: "checker", passes: true, words: "", fixed: [{ path: "web/date.tsx", was: "<p>Pick teh date</p>", now: "<p>Pick the date</p>" }, { path: "web/date.css", was: "margin-top: 7px;", now: "margin-top: 8px;" }] }];
const task = { id: TASK, sessionId: THREAD, projectId: GARDEN, engine: "claude-code", asked: true, sessionTitle: null, title: "Pick a date", instructions: "Pick a date", plan: ["Do it"], state: "needs_you", stopping: false, progress: null, stepsDone: 1, alias: "draft", policy: "auto", urgent: false, doneWhen: null, autonomy: "auto", gaming: null, spendCapUsd: 5, spentUsd: null, repo: { remote: "https://github.com/octocat/garden", baseRef: "main" }, projectTag: "Garden", waiting: { kind: "proposal", summary: "Done.", files: [{ path: "web/date.tsx", change: "modified" }, { path: "api/dates.ts", change: "modified" }], applyBlocked: null, applyAs: "pull_request", reviews: REVIEWS }, outcome: null, resolution: null, resultUrl: null, context: null, elapsedMs: 1000, createdAt: NOW, updatedAt: NOW };
const chip = (page: Page) => page.locator("[data-expert-chip]");
// The same rows are a menu on a desktop and a sheet on a phone.
const row = (page: Page, name: string) => page.getByRole("menuitemradio", { name }).or(page.getByRole("radio", { name }));
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/expert-${name}.png` });
};

for (const [name, viewport, colorScheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "dark"]] as const)
  test.describe(name, () => {
    test.use({ viewport, colorScheme });

    test("a thread names its expert, and another can take over", async ({ page }) => {
      const world = await open(page, THREAD);
      await expect(chip(page)).toHaveAccessibleName("Expert: Design");
      await shot(page, `chip-${name}`);
      await chip(page).click();
      await expect(page.getByRole("menuitemradio", { name: "Design" })).toBeChecked();
      await expect(page.getByRole("menuitemradio")).toHaveText(["Design", "Front end", "Back end", "Checker", "General"]);
      await page.waitForTimeout(300);
      await shot(page, `list-${name}`);
      await clean(page);
      await page.getByRole("menuitemradio", { name: "Front end" }).click();
      await expect(chip(page)).toHaveAccessibleName("Expert: Front end");
      expect(world.sent).toEqual([{ expert: "front_end" }]);
    });

    test("a new chat can start with an expert picked under +", async ({ page }) => {
      const world = await open(page, "new");
      const pick = page.locator("[data-new-expert]");
      const add = page.getByRole("button", { name: "Add", exact: true });
      await add.click();
      await expect(page.getByText("No expert")).toHaveCount(0);
      await page.waitForTimeout(300);
      await shot(page, `add-${name}`);
      await clean(page);
      await row(page, "Back end").click();
      await expect(pick).toHaveAccessibleName("Expert: Back end");
      // Nobody has to be picked, so it can be taken back. The first menu has to be gone, or its going closes this one.
      await expect(row(page, "Back end")).toHaveCount(0);
      await pick.click();
      await row(page, "No expert").click();
      await expect(pick).toHaveCount(0);
      await expect(row(page, "Back end")).toHaveCount(0);
      await add.click();
      await row(page, "Design").click();
      await expect(pick).toHaveAccessibleName("Expert: Design");
      await expect(pick).toBeInViewport({ ratio: 1 });
      await page.waitForTimeout(300);
      await shot(page, `picked-${name}`);
      await page.getByRole("textbox", { name: /message|ask/i }).first().fill("Design a date picker.");
      await page.getByRole("button", { name: /^Send/ }).first().click();
      await expect(chip(page)).toHaveAccessibleName("Expert: Design");
      await expect(pick).toHaveCount(0);
      // It's in charge before the first message goes.
      expect(world.sent).toEqual([{ expert: "design" }, "message"]);
    });

    test("changes say who reviewed them, and what's still open", async ({ page }) => {
      await open(page, THREAD, true);
      const reviews = page.getByRole("list", { name: "Reviews" }).first();
      await expect(reviews).toContainText("Front end and Checker passed it");
      await shot(page, `reviews-${name}`);
      await clean(page);
      await reviews.getByRole("button", { name: "Back end found problems" }).click();
      await expect(page.getByText(/anyone can save a date/).first()).toBeVisible();
      await reviews.getByRole("button", { name: "Checker fixed 2 small things" }).click();
      await expect(reviews.getByText("<p>Pick the date</p>")).toBeVisible();
      await shot(page, `review-open-${name}`);
      await clean(page);
    });

    test("who an expert brought in shows as they work, and opens to what each made", async ({ page }) => {
      await open(page, THREAD, false, "kept");
      const crew = page.getByRole("list", { name: "Brought in" });
      await expect(crew.getByRole("button")).toHaveText([/^Flows.*Done$/, /^Visuals.*Done$/, /^Words.*Didn't finish$/]);
      await shot(page, `crew-${name}`);
      await crew.getByRole("button", { name: /^Flows/ }).click();
      await expect(crew.getByText("takes one tap for most dates")).toBeVisible();
      await page.waitForTimeout(300);
      await shot(page, `crew-open-${name}`);
      await clean(page);
    });

    test("each one brought in is done on its own time", async ({ page }) => {
      await open(page, THREAD, false, "live");
      const crew = page.getByRole("list", { name: "Brought in" });
      await expect(crew.getByRole("button")).toHaveText([/^Flows.*Done$/, /^Visuals.*Working$/, /^Words.*Working$/]);
      await expect(page.getByText(/Working with others/)).toHaveCount(1);
      await shot(page, `crew-live-${name}`);
    });

    test("bringing someone in starts the words in the message box", async ({ page }) => {
      await open(page, THREAD);
      await chip(page).click();
      await page.getByRole("menuitem", { name: "Bring in someone" }).click();
      const box = page.locator('[data-slot="composer-field"]');
      await expect(box).toHaveValue("Bring in someone for ");
      await expect(box).toBeFocused();
    });

    test("the project's chat shows who has each thread", async ({ page }) => {
      await open(page, CHAT);
      await expect(page.getByRole("link", { name: /Picking a date on a small phone screen Design/ })).toBeVisible();
      await expect(chip(page)).toHaveCount(0);
      await shot(page, `threads-${name}`);
    });
  });
