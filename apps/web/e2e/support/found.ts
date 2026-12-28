import type { Page } from "@playwright/test";

/**
 * A small stand-in for the API, for the tests of Search and of the keys that work from anywhere
 * (search.e2e.ts, shell-keys.e2e.ts): a few chats, docs and tasks, and the three calls a search
 * makes. It writes down what was asked, and can be told to fail one of them.
 */
export const id = (kind: number, n: number) => `${String(kind).repeat(8)}-${String(kind).repeat(4)}-4${String(kind).repeat(3)}-8${String(kind).repeat(3)}-${String(n).padStart(12, "0")}`;
const NOW = new Date(Date.UTC(2026, 5, 15, 12, 0, 0));
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

export type Chat = Record<string, unknown> & { id: string; title: string; said: string };
export const chat = (n: number, title: string, said = "", fields: Record<string, unknown> = {}): Chat => ({
  id: id(1, n),
  title,
  said,
  projectTag: null,
  partition: "personal",
  lastSeq: 2,
  createdAt: hoursAgo(100),
  updatedAt: hoursAgo(n),
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  ...fields,
});

export type Doc = { id: string; sessionId: string; title: string; kind: "canvas" | "note"; written: string; createdAt: string; updatedAt: string };
export const doc = (n: number, of: Chat, title: string, kind: "canvas" | "note", written = ""): Doc => ({ id: id(4, n), sessionId: of.id, title, kind, written, createdAt: hoursAgo(50), updatedAt: hoursAgo(n) });

export type Task = Record<string, unknown> & { id: string; title: string; instructions: string };
export const task = (n: number, of: Chat, title: string, instructions = title, fields: Record<string, unknown> = {}): Task => ({
  id: id(2, n),
  sessionId: of.id,
  sessionTitle: of.title,
  title,
  instructions,
  plan: [],
  state: "done",
  stopping: false,
  progress: null,
  stepsDone: 0,
  alias: "coding",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  spendCapUsd: 2,
  spentUsd: null,
  repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" },
  projectTag: null,
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: null,
  createdAt: hoursAgo(60),
  updatedAt: hoursAgo(n),
  ...fields,
});

const OCEAN = chat(1, "Ocean notes", "how do tides work?");
const RECIPES = chat(2, "Recipes", "a pinch of salt", { pinnedAt: hoursAgo(30) });
const OLD = chat(3, "Tides, last year", "", { archivedAt: hoursAgo(20) });

/** What the tests search, unless one brings its own. "tides" is in a chat's message, a canvas's text, a note's title and a task's instructions. */
export const WORLD: { chats: Chat[]; docs: Doc[]; tasks: Task[] } = {
  chats: [OCEAN, RECIPES, OLD],
  docs: [doc(1, OCEAN, "The plan", "canvas", "Watch the tides before the weekend."), doc(2, RECIPES, "Tides, a reminder", "note"), doc(3, RECIPES, "Shopping", "note", "salt and flour")],
  tasks: [task(1, OCEAN, "Chart the harbour", "Chart the harbour\n- read the tides table"), task(2, RECIPES, "Sort the recipes")],
};
export type World = { chats: Chat[]; docs: Doc[]; tasks: Task[] };

const holds = (text: string, q: string) =>
  q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .every((word) => text.toLowerCase().includes(word));

const sent = ({ said: _said, ...row }: Chat) => row;

/**
 * Answers the app from `world`, at a fixed midday. `asked` is every search the app made, in order:
 * "chats tides", "docs canvas tides", "docs note tides", "tasks". Put a kind in `failing` and its
 * search answers with an error until it's taken out again.
 */
export async function serve(page: Page, world: World = WORLD) {
  const state = { asked: [] as string[], failing: new Set<"chats" | "canvas" | "note" | "tasks">(), chats: world.chats.map((c) => ({ ...c })) };
  const broken = { status: 500, json: { error: { code: "internal", message: "The server couldn't do that." } } };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/updates", (r) => r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } }));
  await page.route("**/api/monitor/attention", (r) => r.fulfill({ json: { paused: [], flagged: [] } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => {
    const archived = new URL(r.request().url()).searchParams.get("archived") === "true";
    return r.fulfill({ json: { sessions: state.chats.filter((c) => Boolean(c.archivedAt) === archived).map(sent) } });
  });
  await page.route("**/api/sessions/search*", (r) => {
    const q = new URL(r.request().url()).searchParams.get("q") ?? "";
    state.asked.push(`chats ${q}`);
    if (state.failing.has("chats")) return r.fulfill(broken);
    const results = state.chats.filter((c) => holds(c.title, q) || holds(c.said, q)).map((c) => ({ session: sent(c), snippet: holds(c.title, q) ? null : c.said }));
    return r.fulfill({ json: { results } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
    const row = state.chats.find((c) => r.request().url().endsWith(c.id));
    if (!row) return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such session." } } });
    if (r.request().method() === "PATCH") {
      const change = r.request().postDataJSON() as Record<string, unknown>;
      if (typeof change.title === "string") row.title = change.title;
      if ("archived" in change) row.archivedAt = change.archived ? NOW.toISOString() : null;
      if ("pinned" in change) row.pinnedAt = change.pinned ? NOW.toISOString() : null;
    }
    return r.fulfill({ json: { session: sent(row) } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => {
    const of = r.request().url().split("/sessions/")[1]!.slice(0, 36);
    return r.fulfill({ json: { docs: world.docs.filter((d) => d.sessionId === of).map(({ written: _w, ...d }) => d) } });
  });
  await page.route(/\/api\/docs(\?.*)?$/, (r) => {
    const url = new URL(r.request().url());
    const q = url.searchParams.get("q");
    const kind = url.searchParams.get("kind");
    if (q) {
      state.asked.push(`docs ${kind} ${q}`);
      if (state.failing.has(kind as "canvas" | "note")) return r.fulfill(broken);
    }
    const items = world.docs
      .filter((d) => !kind || d.kind === kind)
      .filter((d) => !q || holds(d.title, q) || holds(d.written, q))
      .map(({ written, ...d }) => ({ ...d, sessionTitle: world.chats.find((c) => c.id === d.sessionId)?.title ?? null, snippet: q && !holds(d.title, q) ? written : null }));
    return r.fulfill({ json: { items } });
  });
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const url = new URL(r.request().url());
    // The shell asks which tasks wait on the person. A search asks for them all.
    if (url.searchParams.get("state")) return r.fulfill({ json: { tasks: [], available: true } });
    state.asked.push("tasks");
    if (state.failing.has("tasks")) return r.fulfill(broken);
    return r.fulfill({ json: { tasks: world.tasks, available: true } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => {
    const found = world.tasks.find((t) => r.request().url().endsWith(t.id));
    return found ? r.fulfill({ json: { task: found, trace: [] } }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "That work isn't here." } } });
  });
  await page.clock.setFixedTime(NOW);
  return state;
}
