import { expect, test, type Locator, type Page } from "@playwright/test";
import { open as openChats, make, row as chatRow } from "./support/chats-api";
import { docs, open as openDocs, PLAN, rows as docRows } from "./support/docs-api";
import { flow, recordFlows } from "./support/flow";
import { calls, HARBOUR, MADE_PROJECT, NEW_CHAT, PLANS, QUESTION, said, serve } from "./support/home-api";
import { KEY, open as openProviders, row as providerRow } from "./support/providers-api";
import { baseTask, BLOCKED, detail, LIST, listId, newFake, open as openTask, openList, propose, row as taskRow, TASK } from "./support/tasks-api";
import { askingInChats } from "./support/ask-api";
import { pickRepo as pickListed } from "./support/pick-repo";

/**
 * Each flow in design/flows/ walked end to end in one tab (design harness G1, UX-17), and each step
 * a flow lists as able to fail, broken on purpose and recovered from (UX-18). Screens are reached by
 * clicking, as a person would; `jump` marks the few places a test opens by address instead.
 * Results go to .design-harness/measured/flows/ (support/flow.ts). Run by `pnpm measure`, never on
 * Windows. Not yet in CI: a flow that fails is a design finding for the harness, not a broken build.
 */
test.skip(process.env.WARPCORE_MEASURE !== "1", "measures the design: run with pnpm measure");
recordFlows();
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });
/** Picks snds/hello on the chat box's chip. */
async function pickRepo(page: Page, click: (target: Locator) => Promise<void>) {
  await click(page.getByRole("button", { name: /^Repo: / }));
  const list = page.getByRole("dialog", { name: "Repo" });
  await list.getByRole("combobox").fill("snds/hello");
  await click(list.getByRole("option").first());
}
/** A section of the app, from the sidebar. */
const go = (page: Page, name: RegExp) => places(page).getByRole("link", { name }).first();
/** The reply to whatever is sent in `chat`: these events, over the stream. Returns each reply asked for. */
async function replying(page: Page, chat: string, events: object[]) {
  const asked: Record<string, unknown>[] = [];
  const REPLY = "77777777-7777-4777-8777-000000000001";
  // The message sent, as the server keeps it.
  await page.route(`**/api/sessions/${chat}/messages`, (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    const { content } = r.request().postDataJSON() as { content: string };
    calls.sent.push({ content });
    return r.fulfill({ status: 201, json: { message: said(chat, 1, "user", content) } });
  });
  await page.route(`**/api/sessions/${chat}/replies`, (r) => {
    asked.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 202, json: { reply: { id: REPLY, sessionId: chat, alias: "general", state: "running" } } });
  });
  await page.route(`**/api/sessions/${chat}/replies/${REPLY}/events*`, (r) =>
    r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: events.map((e, i) => `id: ${i + 1}\ndata: ${JSON.stringify(e)}\n\n`).join("") }),
  );
  return asked;
}
/** A connected model: with none, a chat can't send. */
const ALIASES = [{ alias: "coding", description: "Everyday code", model: "anthropic/a", fallback: "anthropic/z" }];
const broken = { status: 500, json: { error: { code: "internal", message: "The server couldn't do that." } } };

/* ── FLOW-01: Monday morning (JOB-03) ── */

test.describe("on a laptop", () => {
  test.use({ viewport: DESKTOP });

  test("FLOW-01: Monday morning", async ({ page }) => {
    const f = flow(page, "FLOW-01");
    await page.clock.install();
    await serve(page);
    await page.route("**/api/sessions/search*", (r) => r.fulfill({ json: { results: [{ session: (({ said: _s, ...c }) => c)(PLANS), snippet: null }] } }));
    await page.route(/\/api\/docs(\?.*)?$/, (r) => r.fulfill({ json: { items: [] } }));
    await page.goto("/");
    const needs = page.getByRole("list", { name: "Needs you" });
    await expect(needs.getByRole("group").first()).toHaveAccessibleName("Can I add @axe-core/playwright?");
    f.reached("STEP-01.01");
    await f.click(needs.getByRole("group").first().getByRole("button", { name: "Allow once" }));
    await page.clock.runFor(6_000);
    await expect.poll(() => calls.answers.length).toBe(1);
    f.reached("STEP-01.02");
    await expect(page.getByRole("region", { name: "All work" }).getByRole("list", { name: "Working" })).toContainText("Chart the harbour");
    f.reached("STEP-01.03");
    // Search in the sidebar opens the search layer; its last suggestion searches everything.
    await f.click(go(page, /^Search/));
    await page.getByRole("dialog").getByRole("combobox", { name: "Search" }).fill("harbour");
    await f.click(page.getByRole("option", { name: /^Search everything for/ }));
    await f.click(page.getByRole("region", { name: "Search", exact: true }).getByRole("link", { name: /Harbour plans/ }).first());
    await expect(page).toHaveURL(`/c/${PLANS.id}`);
    f.reached("STEP-01.04");
  });

  test("FLOW-01, STEP-01.02 fails: tasks fail to load", async ({ page }) => {
    const f = flow(page, "FLOW-01", "STEP-01.02");
    let failing = true;
    await serve(page);
    await page.route(/\/api\/tasks(\?.*)?$/, (r) => (failing ? r.fulfill({ status: 503, json: { error: { code: "unavailable", message: "The server is starting." } } }) : r.fallback()));
    await page.goto("/");
    // Told plainly, with a way to try again, not a blank page.
    await expect(page.getByText("Couldn't load the work")).toBeVisible();
    failing = false;
    await f.click(page.getByRole("button", { name: "Try again" }));
    await expect(page.getByRole("list", { name: "Needs you" })).toContainText("Can I add @axe-core/playwright?");
  });

  /* ── FLOW-03: Quick question with sources (JOB-01) ── */

  test("FLOW-03: quick question with sources", async ({ page }) => {
    const f = flow(page, "FLOW-03");
    const SOURCE = { itemId: "note-1", projectId: HARBOUR, path: "deploy.md", lines: { from: 2, to: 3 }, text: "Each deploy backs up first.", hash: "h1" };
    const DEPLOY = { itemId: "note-1", projectId: HARBOUR, kind: "note", path: "deploy.md", text: "Deploys run from main.\nEach deploy backs up first.\nA failed backup stops it.", version: 2, hash: "h1" };
    await serve(page);
    // The answer, once asked: the question and a reply that cites a note.
    await page.route(`**/api/sessions/${NEW_CHAT}/messages*`, (r) => {
      if (r.request().method() === "POST") return r.fallback();
      return r.fulfill({ json: { messages: calls.started.length ? [said(NEW_CHAT, 1, "user", "How do deploys work here?"), said(NEW_CHAT, 2, "assistant", "Each deploy **backs up first**.", { sources: [SOURCE] })] : [] } });
    });
    await page.route("**/api/brain/stale", (r) => r.fulfill({ json: { stale: [false] } }));
    await page.route("**/api/workspace/glance", (r) => r.fulfill({ json: { glance: { app: "Synapse", workspace: "Personal MBP", locked: false, state: { dot: "review", words: "1 thing for you" }, forYou: [], handled: 4, devices: [] } } }));
    await replying(page, NEW_CHAT, [{ type: "token", text: "Each deploy **backs up first**." }, { type: "done", message: said(NEW_CHAT, 2, "assistant", "Each deploy **backs up first**.", { sources: [SOURCE] }) }]);
    await page.route(/\/api\/brain\/notes(\?.*)?$/, (r) => r.fulfill({ json: { notes: [DEPLOY], proposals: [], asOf: new Date().toISOString() } }));
    // The list of chats, with the new one in it once made.
    await page.route(/\/api\/sessions(\?.*)?$/, (r) =>
      r.request().method() === "GET" && calls.started.length
        ? r.fulfill({ json: { sessions: [{ ...(({ said: _s, ...c }) => c)(PLANS), id: NEW_CHAT, title: "New chat", projectId: null }] } })
        : r.fallback(),
    );
    await page.goto("/new");
    await f.submit(page.getByRole("textbox", { name: "Message" }), "How do deploys work here?", page.getByRole("button", { name: "Send" }));
    await expect(page).toHaveURL(`/c/${NEW_CHAT}`);
    f.reached("STEP-03.01");
    await expect(page.getByRole("list", { name: "Sources" })).toContainText("deploy.md");
    f.reached("STEP-03.02");
    await f.click(go(page, /^(All chats|Chats)$/));
    await f.click(page.getByRole("link", { name: /New chat/ }).first());
    await expect(page).toHaveURL(`/c/${NEW_CHAT}`);
    f.reached("STEP-03.03");
    await f.click(page.getByRole("list", { name: "Sources" }).getByRole("button", { name: /^Open deploy\.md/ }));
    await expect(page.getByRole("region", { name: "deploy.md", exact: true })).toContainText("A failed backup stops it.");
    f.reached("STEP-03.04");
    // Workspace has no way in from a note: Synapse's row in Settings, Connectors is the way.
    await page.route("**/api/connectors", (r) => r.fulfill({ json: { connectors: [], apps: [{ id: "synapse", name: "Synapse", where: "this-computer" }] } }));
    await page.goto("/settings/connectors");
    await f.click(page.getByRole("button", { name: /^Open/ }));
    await expect(page).toHaveURL("/workspace");
    f.reached("STEP-03.05");
  });

  test("FLOW-03, STEP-03.02 fails: the answer fails part way", async ({ page }) => {
    const f = flow(page, "FLOW-03", "STEP-03.02");
    await serve(page);
    const asked = await replying(page, PLANS.id, [{ type: "token", text: "Each deploy " }, { type: "error", code: "gateway_error", message: "The model stopped answering.", partial: said(PLANS.id, 2, "assistant", "Each deploy ", { status: "interrupted" }) }]);
    await page.goto(`/c/${PLANS.id}`);
    await f.submit(page.getByRole("textbox", { name: "Message" }), "How do deploys work here?", page.getByRole("button", { name: "Send" }));
    // Said so under the answer, with one way on that keeps what was written.
    const again = page.getByRole("button", { name: "Continue", exact: true });
    await expect(again).toBeVisible();
    await f.click(again);
    await expect.poll(() => asked.at(-1)).toMatchObject({ resume: true });
  });

  /* ── FLOW-05: Task to reviewed change (JOB-06) ── */

  test("FLOW-05: task to reviewed change", async ({ page }) => {
    const f = flow(page, "FLOW-05");
    const fake = newFake();
    await openTask(page, "/", fake, { aliases: ALIASES });
    const chat = await askingInChats(page, fake);
    await page.route(`**/api/tasks/${TASK}/approve`, (r) => {
      fake.sent.push({ path: "approve", body: null });
      fake.task = { ...fake.task!, state: "done", waiting: null, outcome: "Pushed to main." };
      return r.fulfill({ json: { task: fake.task } });
    });
    await f.click(places(page).getByRole("button", { name: "New chat" }));
    await pickRepo(page, f.click);
    await f.submit(page.getByRole("textbox", { name: "Message" }), "Say hello", page.getByRole("button", { name: "Send" }));
    f.reached("STEP-05.01");
    const card = page.locator("[data-work-card]");
    await expect(card).toContainText("Step 1 of 2");
    fake.task = { ...fake.task!, state: "needs_you", waiting: { kind: "question", question: "Keep the old greeting?", permission: false, expiresInMs: 60_000, choices: [{ label: "Keep it", recommended: true }, { label: "Replace it", recommended: false }] }, updatedAt: new Date().toISOString() };
    await f.click(card.getByRole("button", { name: "Keep it" }));
    // The answer sets it working again, so it has to arrive before the changes do.
    await expect.poll(() => fake.sent.filter((s) => s.path === "ask").length).toBe(2);
    f.reached("STEP-05.02");
    chat.say("assistant", "It says hello now.");
    propose(fake);
    fake.task = { ...fake.task!, waiting: { ...(fake.task!.waiting as object), applyBlocked: null, applyAs: "push" } };
    await f.click(card.getByRole("button", { name: "See the changes" }));
    f.reached("STEP-05.03");
    await f.click(page.getByRole("button", { name: "Push to main" }).last());
    await expect.poll(() => fake.sent.map((s) => s.path)).toContain("approve");
    f.reached("STEP-05.04");
  });

  test("FLOW-05, STEP-05.01 fails: the work can't start", async ({ page }) => {
    const f = flow(page, "FLOW-05", "STEP-05.01");
    const fake = newFake();
    await openTask(page, "/new", fake, { aliases: ALIASES });
    await askingInChats(page, fake, { refuseFirst: true });
    await pickRepo(page, f.click);
    await f.submit(page.getByRole("textbox", { name: "Message" }), "Say hello", page.getByRole("button", { name: "Send" }));
    // Told why, with what was asked kept, so Try again works.
    await expect(page.getByText("isn't signed in on this computer").first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Conversation" })).toContainText("Say hello");
    await f.click(page.getByRole("button", { name: "Try again" }));
    await expect(page.locator("[data-work-card]")).toContainText("Step 1 of 2");
  });

  test("FLOW-05, STEP-05.04 fails: approve fails to push", async ({ page }) => {
    const f = flow(page, "FLOW-05", "STEP-05.04");
    const fake = newFake(baseTask());
    propose(fake);
    // Approve is offered (nothing known blocks it), and the server refuses it.
    fake.task = { ...fake.task!, waiting: { ...(fake.task!.waiting as object), applyBlocked: null, applyAs: "push" } };
    await openTask(page, `/tasks/${TASK}/review`, fake);
    await f.click(detail(page).getByRole("button", { name: "Push to main" }));
    // The server's reason, said where the person is, and the change kept: the patch can still be saved.
    await expect(page.getByText(BLOCKED).first()).toBeVisible();
    await expect(detail(page).getByRole("button", { name: "Patch" })).toBeEnabled();
  });

  /* ── FLOW-06: Capture into a doc (JOB-09) ── */

  test("FLOW-06: capture into a doc", async ({ page }) => {
    const f = flow(page, "FLOW-06");
    const made: unknown[] = [];
    await openDocs(page);
    await page.route(/\/api\/automations(\/runs)?(\?.*)?$/, (r) => {
      if (r.request().url().includes("/runs")) return r.fulfill({ json: { runs: [] } });
      if (r.request().method() === "POST") {
        made.push(r.request().postDataJSON());
        return r.fulfill({ status: 201, json: { automation: { id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000009", ...(r.request().postDataJSON() as object), nextRunAt: null, lastRunAt: null, lastOutcome: null, approved: true } } });
      }
      return r.fulfill({ json: { automations: [] } });
    });
    await docs(page).getByRole("searchbox", { name: "Search the Library" }).fill("plan");
    await f.click(docRows(page).first().getByRole("link", { name: "The plan" }));
    await expect(page).toHaveURL(new RegExp(`/docs/${PLAN}`));
    f.reached("STEP-06.01");
    const edit = page.getByRole("button", { name: "Edit" });
    if (await edit.count()) await f.click(edit);
    await expect(page.locator(".bn-editor")).toHaveAttribute("contenteditable", "true");
    await page.locator(".bn-editor").click();
    await page.keyboard.type("Check the tides on Friday.");
    f.reached("STEP-06.02");
    await f.click(go(page, /^Automations/));
    await f.click(page.getByRole("button", { name: "New automation" }).first());
    const form = page.getByRole("dialog", { name: "New automation" });
    await f.submit(form.getByRole("textbox", { name: "Remind me to" }), "Come back to the plan", form.getByRole("button", { name: "Create" }));
    await expect.poll(() => made.length).toBe(1);
    f.reached("STEP-06.03");
  });

  /* ── FLOW-07: Clean up sprawl (JOB-10) ── */

  test("FLOW-07: clean up sprawl", async ({ page }) => {
    const f = flow(page, "FLOW-07");
    const asked: string[] = [];
    await openChats(page, [make(1, "Keep"), make(2, "Tuck away")]);
    await page.route(/\/api\/automations(\/[^?]*)?(\?.*)?$/, (r) => {
      if (r.request().url().includes("/runs")) return r.fulfill({ json: { runs: [] } });
      if (r.request().method() === "PATCH") {
        asked.push("PATCH");
        return r.fulfill({ json: { automation: { ...MORNING, enabled: false } } });
      }
      return r.fulfill({ json: { automations: [MORNING] } });
    });
    await f.click(chatRow(page, "Tuck away").getByRole("button", { name: "Conversation actions" }));
    await f.click(page.getByRole("menuitem", { name: "Archive", exact: true }).or(page.getByRole("button", { name: "Archive", exact: true })).first());
    await expect(chatRow(page, "Tuck away")).toHaveCount(0);
    f.reached("STEP-07.01");
    await f.click(go(page, /^Automations/));
    await f.click(page.getByRole("switch", { name: "What moved overnight?: on" }));
    await expect.poll(() => asked).toEqual(["PATCH"]);
    f.reached("STEP-07.02");
  });

  /* ── FLOW-08: Add a capability (JOB-08) and FLOW-11: Add a computer (JOB-07) ── */

  test("FLOW-08: add a capability", async ({ page }) => {
    const f = flow(page, "FLOW-08");
    await openProviders(page, undefined, { path: "/settings/about" });
    await f.click(page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: /^Providers/ }));
    await f.click(page.getByRole("button", { name: "Connect OpenRouter" }));
    const layer = page.getByRole("dialog", { name: "OpenRouter" });
    await f.submit(layer.getByLabel("OpenRouter API key", { exact: true }), KEY, layer.getByRole("button", { name: "Connect", exact: true }));
    await expect(providerRow(page, "openrouter").getByText("Connected", { exact: true })).toBeVisible();
    f.reached("STEP-08.01");
  });

  test("FLOW-08, STEP-08.01 fails: a provider fails to connect", async ({ page }) => {
    const f = flow(page, "FLOW-08", "STEP-08.01");
    await openProviders(page, undefined, { path: "/settings/models" });
    await f.click(page.getByRole("button", { name: "Connect OpenRouter" }));
    const layer = page.getByRole("dialog", { name: "OpenRouter" });
    const key = layer.getByLabel("OpenRouter API key", { exact: true });
    await f.submit(key, "refused-key", layer.getByRole("button", { name: "Connect", exact: true }));
    // The provider's refusal, said in the layer, which stays open for another key.
    await expect(layer).toContainText("The provider refused that key");
    await f.submit(key, KEY, layer.getByRole("button", { name: "Connect", exact: true }));
    await expect(providerRow(page, "openrouter").getByText("Connected", { exact: true })).toBeVisible();
  });

  test("FLOW-11: add a computer", async ({ page }) => {
    const f = flow(page, "FLOW-11");
    await openProviders(page, undefined, { path: "/settings/about" });
    await f.click(page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: /^Providers/ }));
    await f.click(page.getByRole("button", { name: "Add provider" }));
    await f.click(page.getByRole("dialog", { name: "Add a provider" }).getByText("A computer, by its address"));
    // The form for the computer's address: the step is reached, saving it needs a real computer.
    await expect(page.getByRole("dialog", { name: "Add a computer" })).toBeVisible();
    f.reached("STEP-11.01");
  });

  /* ── FLOW-09: Set a project's rules (JOB-11) ── */

  test("FLOW-09: set a project's rules", async ({ page }) => {
    const f = flow(page, "FLOW-09");
    await serve(page);
    await page.goto("/projects");
    await f.click(page.getByRole("link", { name: /^Harbour/ }).first());
    await expect(page).toHaveURL(`/projects/${HARBOUR}`);
    f.reached("STEP-09.01");
    await f.click(page.getByRole("button", { name: "Settings for Harbour" }));
    await expect(page).toHaveURL(new RegExp(`/projects/${HARBOUR}/settings`));
    await f.click(page.getByRole("button", { name: /^Repos/ }).or(page.getByRole("link", { name: /^Repos/ })).first());
    const add = page.getByRole("form", { name: "Add a repo" });
    await pickListed(add, "https://github.com/snds/harbour.git", f.click);
    await f.click(add.getByRole("button", { name: "Add" }));
    await expect.poll(() => calls.patched.length).toBe(1);
    f.reached("STEP-09.02");
  });

  test("FLOW-09, STEP-09.02 fails: a change fails to save", async ({ page }) => {
    const f = flow(page, "FLOW-09", "STEP-09.02");
    let failing = true;
    await serve(page);
    await page.route(`**/api/projects/${HARBOUR}`, (r) => (r.request().method() === "PATCH" && failing ? r.fulfill(broken) : r.fallback()));
    await page.goto(`/projects/${HARBOUR}/settings/repos`);
    const add = page.getByRole("form", { name: "Add a repo" });
    await pickListed(add, "https://github.com/snds/harbour.git", f.click);
    await f.click(add.getByRole("button", { name: "Add" }));
    // Said so, with what was typed kept to try again.
    await expect(page.getByText(/couldn't|didn't save|failed/i).first()).toBeVisible();
    failing = false;
    await expect(add.getByRole("button", { name: "Repo snds/harbour" })).toBeVisible();
    await f.click(add.getByRole("button", { name: "Add" }));
    await expect.poll(() => calls.patched.length).toBe(1);
  });

  /* ── FLOW-10: Several workers at once (JOB-05) ── */

  test("FLOW-10: several workers at once", async ({ page }) => {
    const f = flow(page, "FLOW-10");
    const more = [...LIST, baseTask({ id: listId(7), title: "Second runner", state: "working", progress: { step: 2, of: 3 }, elapsedMs: 40_000 })];
    await openList(page, "/tasks", more);
    await expect(taskRow(page).filter({ hasText: "Running thing" })).toBeVisible();
    await expect(taskRow(page).filter({ hasText: "Second runner" })).toBeVisible();
    f.reached("STEP-10.01");
  });
});

/* ── On a phone: FLOW-02 (JOB-04) and FLOW-04 (JOB-02) ── */

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("FLOW-02: phone triage", async ({ page }) => {
    const f = flow(page, "FLOW-02");
    await page.clock.install();
    await serve(page);
    await page.goto("/");
    const first = page.getByRole("list", { name: "Needs you" }).getByRole("group").first();
    await expect(first).toHaveAccessibleName("Can I add @axe-core/playwright?");
    f.reached("STEP-02.01");
    await f.click(first.getByRole("button", { name: "Allow once" }));
    await page.clock.runFor(6_000);
    await expect.poll(() => calls.answers.length).toBe(1);
    f.reached("STEP-02.02");
  });

  test("FLOW-02, STEP-02.02 fails: an approval fails to send", async ({ page }) => {
    const f = flow(page, "FLOW-02", "STEP-02.02");
    let failing = true;
    await page.clock.install();
    await serve(page);
    await page.route(`**/api/tasks/${QUESTION.id}/answer`, (r) => (failing ? r.fulfill(broken) : r.fallback()));
    await page.goto("/");
    const first = page.getByRole("list", { name: "Needs you" }).getByRole("group").first();
    await f.click(first.getByRole("button", { name: "Allow once" }));
    await page.clock.runFor(6_000);
    // Said so, and the question is still there to answer.
    await expect(page.getByText(/couldn't|didn't send|failed/i).first()).toBeVisible();
    failing = false;
    const again = page.getByRole("list", { name: "Needs you" }).getByRole("group").first();
    await f.click(again.getByRole("button", { name: "Allow once" }));
    await page.clock.runFor(6_000);
    await expect.poll(() => calls.answers.length).toBe(1);
  });

  test("FLOW-04: start a project", async ({ page }) => {
    const f = flow(page, "FLOW-04");
    const CHAT = "cccccccc-cccc-4ccc-8ccc-000000000011";
    await serve(page);
    await page.route(`**/api/projects/${MADE_PROJECT}/chat`, (r) => r.fulfill({ json: { chatId: CHAT } }));
    await page.route(`**/api/sessions/${CHAT}`, (r) => r.fulfill({ json: { session: (({ said: _s, ...c }) => ({ ...c, id: CHAT, title: "Lighthouse" }))(PLANS) } }));
    await page.route(`**/api/sessions/${CHAT}/**`, (r) => r.fulfill({ json: r.request().url().endsWith("active") ? { reply: null } : { messages: [], docs: [], tasks: [], available: true } }));
    await page.goto("/projects");
    await f.click(page.getByRole("button", { name: "New project" }));
    const made = page.getByRole("dialog", { name: "New project" });
    await f.submit(made.getByRole("textbox", { name: "Name" }), "Lighthouse", made.getByRole("button", { name: "Create" }));
    await expect(page).toHaveURL(`/projects/${MADE_PROJECT}`);
    f.reached("STEP-04.01");
    await f.click(page.getByRole("tablist", { name: "Project" }).getByRole("tab", { name: "Chat" }));
    await expect(page).toHaveURL(`/c/${CHAT}`);
    f.reached("STEP-04.02");
  });

  test("FLOW-04, STEP-04.02 fails: the project chat can't open", async ({ page }) => {
    const f = flow(page, "FLOW-04", "STEP-04.02");
    let failing = true;
    await serve(page);
    await page.route(`**/api/projects/${HARBOUR}/chat`, (r) => (failing ? r.fulfill(broken) : r.fallback()));
    await page.goto(`/projects/${HARBOUR}`);
    const chat = page.getByRole("tablist", { name: "Project" }).getByRole("tab", { name: "Chat" });
    await f.click(chat);
    // Said so, on the project, and Chat works once the server does.
    await expect(page.getByText(/couldn't|can't|failed/i).first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/projects/${HARBOUR}`));
    failing = false;
    const again = page.getByRole("button", { name: /^(Try again|Retry)/ }).or(chat).first();
    await f.click(again);
    await expect(page).toHaveURL(/\/c\//);
  });
});

const MORNING = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
  kind: "checkin",
  title: "What moved overnight?",
  instructions: "What moved overnight?",
  projectId: null,
  schedule: { repeat: "weekdays", time: "08:30", timeZone: "UTC" },
  enabled: true,
  repo: null,
  spendCapUsd: null,
  approved: true,
  nextRunAt: new Date(Date.now() + 3_600_000).toISOString(),
  lastRunAt: null,
  lastOutcome: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
