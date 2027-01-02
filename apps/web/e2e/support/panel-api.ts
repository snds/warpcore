import { Server } from "@hocuspocus/server";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { WebSocket } from "ws";

/**
 * A chat with work in it, answered from here: its messages, its tasks and their changes, its repo's files, its docs. For
 * the tests of the panel beside a chat (conversation-panel.e2e.ts, changes-panel.e2e.ts).
 */
export const FIRST = "11111111-1111-4111-8111-111111111111";
export const SECOND = "22222222-2222-4222-8222-222222222222";
export const NOW = new Date(0).toISOString();
export const LATER = new Date(60_000).toISOString();

const session = (id: string, title: string, fields: object = {}) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW, ...fields });
export const SESSIONS = [session(FIRST, "On the desktop", { projectTag: "warpcore" }), session(SECOND, "In the cloud")];

export const message = (sessionId: string, seq: number, role: string, fields: object = {}) => ({
  id: `33333333-3333-4333-8333-${sessionId.slice(0, 2)}${String(seq).padStart(10, "0")}`,
  sessionId,
  seq,
  role,
  content: `${role} text`,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "coding",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
  ...fields,
});

export const MESSAGES: Record<string, object[]> = {
  [FIRST]: [
    message(FIRST, 1, "user"),
    // A page in a reply: an artifact, but not counted (only the loaded messages are known).
    message(FIRST, 2, "assistant", { content: "Here's a page.\n\n```html\n<title>Flow</title><p>Hi</p>\n```", model: "ollama_chat/qwen3-coder:30b", routing: "primary", inputTokens: 1234, outputTokens: 9, costUsd: "0", createdAt: LATER }),
  ],
  [SECOND]: [message(SECOND, 1, "user"), message(SECOND, 2, "assistant", { model: "anthropic/claude-sonnet-5-5", routing: "fallback", inputTokens: 50, outputTokens: 9, costUsd: "0.0300" })],
};

export const TASK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const taskOf = (n: number, over: Record<string, unknown> = {}) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`,
  sessionId: FIRST,
  sessionTitle: "On the desktop",
  title: `Task ${n}`,
  instructions: `Task ${n}`,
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
  context: null,
  elapsedMs: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
export const question = (text: string) => ({ kind: "question", question: text, permission: true, expiresInMs: 29 * 60_000 });
export const proposal = (files: { path: string; change: string }[]) => ({ kind: "proposal", summary: "Done.", files, applyBlocked: null, applyAs: null });
export const DOC = "44444444-4444-4444-8444-444444444444";
export const plan = { id: DOC, sessionId: FIRST, title: "The plan", kind: "canvas", createdAt: NOW, updatedAt: NOW };

type Has = { tasks?: Record<string, unknown>[]; docs?: object[]; available?: boolean; diffs?: Record<string, string>; sources?: object[]; /** The repo this chat works in, its files by path, and what one of them says. */ repo?: { remote: string; baseRef: string }; files?: Record<string, string>; /** The project the first chat is a thread in. */ project?: { id: string; name: string }; latest?: string; messages?: object[]; comments?: Record<string, unknown>[]; me?: string };

let sync: Server | null = null;
/** Starts the test's own sync server, so a canvas really opens. Give it back with `stopSync`. */
export async function startSync() {
  sync = new Server({ port: 0, quiet: true, debounce: 10, maxDebounce: 50 });
  await sync.listen();
}
export const stopSync = async () => void (await sync?.destroy());

/** Hands the browser's sync connection on to the test's server, so a canvas really opens. */
function pipe(route: WebSocketRoute) {
  const upstream = new WebSocket(sync!.webSocketURL);
  const waiting: (string | Buffer)[] = [];
  upstream.on("open", () => {
    for (const m of waiting.splice(0)) upstream.send(m);
  });
  upstream.on("message", (data: Buffer) => route.send(data));
  upstream.on("close", () => void route.close().catch(() => {}));
  upstream.on("error", () => {});
  route.onMessage((m) => {
    if (upstream.readyState === WebSocket.OPEN) upstream.send(m);
    else waiting.push(m);
  });
  route.onClose(() => upstream.close());
}

/** The chat, holding these tasks and docs, with the panel as the device last left it. */
export async function open(page: Page, { path = `/c/${FIRST}`, theme, kept, has = {} }: { path?: string; theme?: "light" | "dark"; kept?: { state?: string; tab?: string }; has?: Has } = {}) {
  const state = { tasks: has.tasks ?? [], docs: [...(has.docs ?? [])], made: [] as unknown[], madeDocs: [] as { title: string; kind: string }[] };
  await page.addInitScript(
    ([t, s, tab]) => {
      if (t) localStorage.setItem("warpcore.theme", t);
      if (s) localStorage.setItem("warpcore.context", s);
      if (tab) localStorage.setItem("warpcore.contextTab", tab);
    },
    [theme ?? null, kept?.state ?? null, kept?.tab ?? null] as const,
  );
  await page.routeWebSocket("**/api/docs/sync", (route) => (sync ? pipe(route) : undefined));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: has.me ?? "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "coding", description: "Code", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  const sessions = SESSIONS.map((s) => (s.id === FIRST ? { ...s, ...(has.repo && { repo: has.repo }), ...(has.project && { projectId: has.project.id }) } : s));
  if (has.project) await page.route(/\/api\/projects(\?.*)?$/, (r) => r.fulfill({ json: { projects: [{ folder: "a-project", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, icon: null, swatch: null, ...has.project }] } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: sessions.find((s) => r.request().url().endsWith(s.id)) } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: (r.request().url().includes(FIRST) && has.messages) || MESSAGES[r.request().url().split("/sessions/")[1]!.slice(0, 36)] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/(sessions\/[0-9a-f-]{36}\/)?docs$/, (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { docs: r.request().url().includes(FIRST) ? state.docs : [] } });
    const asked = r.request().postDataJSON() as { title: string; kind: string };
    state.madeDocs.push(asked);
    const created = { ...plan, id: "55555555-5555-4555-8555-555555555555", title: asked.title, kind: asked.kind };
    state.docs.push(created);
    return r.fulfill({ status: 201, json: { doc: created } });
  });
  // The repo's files, and the ones a piece of work started from.
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/files$/, (r) => (has.files ? r.fulfill({ json: { repo: has.repo, files: Object.keys(has.files), more: false } }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not here." } } })));
  await page.route(/\/api\/(sessions|tasks)\/[0-9a-f-]{36}\/files\/text\?/, (r) => {
    const text = has.files?.[new URL(r.request().url()).searchParams.get("path")!];
    return text === undefined ? r.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not here." } } }) : r.fulfill({ json: { text } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/latest-fix$/, (r) => r.fulfill({ json: { diff: has.latest ?? null } }));
  await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: has.sources ?? [], keysAllowed: true } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const url = new URL(r.request().url());
    const wanted = url.searchParams.get("state");
    const of = url.searchParams.get("sessionId");
    return r.fulfill({ json: { tasks: state.tasks.filter((t) => (!wanted || t.state === wanted) && (!of || t.sessionId === of)), available: has.available ?? true } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => {
    const found = state.tasks.find((t) => r.request().url().endsWith(String(t.id)));
    return r.fulfill({ json: { task: found, trace: [{ seq: 1, at: NOW, event: { type: "started" } }] } });
  });
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => {
    const id = r.request().url().split("/tasks/")[1]!.slice(0, 36);
    const diff = has.diffs?.[id];
    return diff === undefined ? r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No diff." } } }) : r.fulfill({ json: { diff, earlier: has.latest ? "yes" : null } });
  });
  const comments = [...(has.comments ?? [])];
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/comments(\/[0-9a-f-]{36})?$/, (r) => {
    const at = comments.findIndex((it) => r.request().url().endsWith(String(it.id)));
    const verb = r.request().method();
    if (verb === "GET") return r.fulfill({ json: { comments } });
    if (verb === "DELETE") return (comments.splice(at, 1), r.fulfill({ status: 204 }));
    if (verb === "PATCH") comments[at] = { ...comments[at], ...(r.request().postDataJSON() as object) };
    else comments.push({ id: `55555555-5555-4555-8555-${String(comments.length).padStart(12, "0")}`, messageId: null, resolved: false, createdAt: NOW, ...(r.request().postDataJSON() as object) });
    return r.fulfill({ json: { comment: comments.at(at) } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/tasks$/, (r) => {
    const body = r.request().postDataJSON() as { instructions: string; repo: object };
    state.made.push(body);
    const created = { ...taskOf(9, { instructions: body.instructions, repo: body.repo, title: "Say hello" }), id: TASK };
    state.tasks = [created, ...state.tasks];
    return r.fulfill({ status: 201, json: { task: created } });
  });
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return state;
}

