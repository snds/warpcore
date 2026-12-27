import type { Page } from "@playwright/test";

/**
 * The fake API behind the task screens: one task the test moves along by hand (`open`), or a list of
 * many (`openList`). Shared by tasks.e2e.ts and the task walkthroughs (walk-tasks.e2e.ts).
 */

export const SESSION = "11111111-1111-4111-8111-111111111111";
export const OTHER = "33333333-3333-4333-8333-333333333333";
export const TASK = "22222222-2222-4222-8222-222222222222";
export const NOW = new Date(0).toISOString();
export const DIFF = "diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+hi\n";
export const BLOCKED = "Accept needs a GitHub token on the server. Save the patch to apply it yourself.";

/** w6-01: what Synapse picked for the task, as the server shows it. */
export const CONTEXT = {
  state: "attached",
  skills: ["readme", "voice"],
  files: [
    { path: "03-skills/readme/SKILL.md", tokens: 840 },
    { path: "02-shared-references/voice-and-tone.md", tokens: 2400 },
  ],
  tokens: 3240,
  left: [],
};

export type Fake = { task: Record<string, unknown> | null; trace: { seq: number; at: string; event: Record<string, unknown> }[]; sent: { path: string; body: unknown }[] };

export const baseTask = (over: Record<string, unknown> = {}) => ({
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

export const session = (id: string, title: string, needsYou: boolean) => ({ id, title, projectTag: "warpcore", partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW, needsYou });

/** `aliases` is what the server offers (none by default, so New task shows no Alias field). */
export async function open(page: Page, path: string, fake: Fake, { aliases = [] as unknown[] } = {}) {
  const view = () => (fake.task ? [fake.task] : []);
  const trace = (event: Record<string, unknown>) => fake.trace.push({ seq: fake.trace.length + 1, at: NOW, event });
  const respond = (over: Record<string, unknown>) => {
    fake.task = { ...fake.task!, ...over, updatedAt: new Date().toISOString() };
    return { json: { task: fake.task } };
  };

  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases } }));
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
export function askQuestion(fake: Fake) {
  fake.trace.push({ seq: fake.trace.length + 1, at: NOW, event: { type: "needs_input", step: 0, question: "Can I install vitest?" } });
  fake.task = { ...fake.task!, state: "needs_you", progress: null, waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 }, updatedAt: new Date().toISOString() };
}
export function propose(fake: Fake) {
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

export const newFake = (task: Record<string, unknown> | null = null): Fake => ({ task, trace: [], sent: [] });
export const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });
export const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" }).or(places(page));
/** The tasks' way in, Home (which holds the board, TH.4): a link in the sidebar, a button in a phone's bottom row. */
export const tasksNav = (page: Page) => sections(page).getByRole("link", { name: /^Home/ }).or(sections(page).getByRole("button", { name: /^Home/ }));
/** Unicron's mark on a section that waits on the person: a square in the needs-you yellow, with the count in the name. */
// A dot in the sidebar; the square on a phone's tab.
export const attention = (page: Page) => tasksNav(page).locator("[data-slot=nav-mark][data-tone=needs-you]:visible, [data-slot=status-dot][data-kind=needs-you]:visible");
/** The list of every task. */
export const place = (page: Page) => page.getByRole("region", { name: "Board" });
/** The task that's open: beside the list on a laptop, a screen over it when narrower. */
export const detail = (page: Page) => page.getByRole("region", { name: "Task", exact: true });
export const row = (page: Page) => place(page).getByRole("listitem");

export const MADE = "11111111-1111-4111-8111-000000000077";

/** The server makes a chat when asked (POST /api/sessions), and refuses the first task when told to. */
export async function makingChats(page: Page, fake: Fake, refuseFirst = false) {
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

export const listId = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
export const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
export const PROPOSAL = { kind: "proposal", summary: "Added hello.txt.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" };
export const QUESTION = { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 };
/** One task in each group, with what waits on the person changed longest ago, so the order is the list's own. */
export const LIST = [
  baseTask({ id: listId(1), title: "Done thing", state: "done", outcome: "Done.", updatedAt: ago(1) }),
  baseTask({ id: listId(2), title: "Running thing", state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000, updatedAt: ago(2) }),
  baseTask({ id: listId(3), title: "Planned thing", state: "planned", updatedAt: ago(3) }),
  baseTask({ id: listId(4), title: "Question thing", state: "needs_you", waiting: QUESTION, updatedAt: ago(30) }),
  baseTask({ id: listId(5), title: "Review thing", state: "needs_you", waiting: PROPOSAL, updatedAt: ago(20) }),
  baseTask({ id: listId(6), title: "Paused thing", state: "paused", updatedAt: ago(4) }),
];

export const listProject = (id: string, name: string) => ({ id, name, folder: name.toLowerCase(), unsorted: false, partition: "personal", createdAt: ago(100), updatedAt: ago(100), archived: false });
/** Hello holds every task of LIST; Quiet holds none. */
export const LIST_PROJECTS = [listProject("33333333-3333-4333-8333-333333333333", "Hello"), listProject("33333333-3333-4333-8333-333333333334", "Quiet")];

export type ListFake = { tasks: Record<string, unknown>[]; sent: string[]; reads: number; failing: boolean };

/** A fake API with many tasks: the list's read, one task's read, and stop. `sent` is every action, as `stop <id>`. */
export async function openList(page: Page, path: string, tasks: Record<string, unknown>[]) {
  const fake: ListFake = { tasks: tasks.map((t) => ({ ...t })), sent: [], reads: 0, failing: false };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/monitor/attention", (r) => r.fulfill({ json: { paused: [], flagged: [] } }));
  await page.route("**/api/projects", (r) => r.fulfill({ json: { projects: LIST_PROJECTS } }));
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
