import type { Page, Route } from "@playwright/test";
import { recapOf, STATE_LOOK, type TaskView, workStateOf } from "@warpcore/contracts";
import { chat, task, type Chat, type Task } from "./found";

/**
 * A small stand-in for the API behind Home: two projects, three chats, a question, a running task
 * and a finished one. Shared by home.e2e.ts and the task walkthroughs (walk-home.e2e.ts). `calls`
 * writes down what the page asked for.
 */

export const NEW_CHAT = "cccccccc-cccc-4ccc-8ccc-000000000010";
export const calls: { answers: unknown[]; patched: unknown[]; started: unknown[]; sent: unknown[]; made: unknown[] } = { answers: [], patched: [], started: [], sent: [], made: [] };

export const HARBOUR = "33333333-3333-4333-8333-333333333333";
export const GARDEN = "33333333-3333-4333-8333-333333333334";
const NOW = new Date().toISOString();
export const project = (id: string, name: string, archived = false, status = "active") => ({ id, name, folder: name.toLowerCase(), unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived, status });
export type Project = ReturnType<typeof project>;
/** A project made inactive, for the walkthroughs that look for one (walk-projects.e2e.ts). */
export const OLD_PIER = project("33333333-3333-4333-8333-333333333335", "Old pier", true);
/** The project New project makes (walk-projects.e2e.ts). */
export const MADE_PROJECT = "33333333-3333-4333-8333-333333333336";

export const PLANS = chat(1, "Harbour plans", "", { projectId: HARBOUR });
export const TIDES = chat(2, "Tide tables");
export const SEEDS = chat(3, "Seed order", "", { projectId: GARDEN });
export const QUESTION = task(1, PLANS, "Add axe to the dev dependencies", "Add axe", {
  state: "needs_you",
  projectId: HARBOUR,
  waiting: { kind: "question", question: "Can I add @axe-core/playwright?", permission: true, expiresInMs: 600_000 },
});
export const RUNNING = task(2, PLANS, "Chart the harbour", "Chart it", { state: "working", projectId: HARBOUR });
export const BEANS = task(3, SEEDS, "Plant the beans", "Plant them", { state: "done", projectId: GARDEN });

/** A task as the server sends it: always with its `work`, derived as apps/api/src/tasks/store.ts derives it. Without it the Board has no groups, and rows no icon or recap. */
export const withWork = (t: Task): Task => {
  if (t.work) return t;
  const view = t as unknown as TaskView;
  const state = workStateOf(view);
  return { ...t, work: { state, group: STATE_LOOK[state].group, recap: recapOf(view), unread: false } };
};

export const HARBOUR_CHAT = "cccccccc-cccc-4ccc-8ccc-000000000009";

export async function serve(
  page: Page,
  {
    chats = [PLANS, TIDES, SEEDS],
    tasks = [QUESTION, RUNNING, BEANS],
    projects = [project(GARDEN, "Garden"), project(HARBOUR, "Harbour")],
    messages = {},
    recent = [],
    rest = (r) => r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } }),
  }: { /** Answers a call this stand-in has no answer for. */ rest?: (r: Route) => Promise<void>; recent?: object[]; chats?: Chat[]; tasks?: Task[]; projects?: Project[]; messages?: Record<string, object[]> } = {},
) {
  calls.answers = [];
  calls.patched = [];
  calls.started = [];
  calls.sent = [];
  calls.made = [];
  const sent = ({ said: _said, ...row }: Chat) => row;
  const served = tasks.map(withWork);
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1", name: "Dana" } });
    if (path === "/sessions" && r.request().method() !== "POST") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : chats.map(sent) });
    if (path === "/projects" && r.request().method() === "POST") {
      const body = r.request().postDataJSON() as { name: string; partition: string };
      calls.made.push(body);
      return r.fulfill({ status: 201, json: { project: { ...project(MADE_PROJECT, body.name), partition: body.partition } } });
    }
    if (path === "/recent") return json({ items: recent });
    if (path === "/projects") return json({ projects });
    if (path === `/projects/${HARBOUR}` && r.request().method() === "PATCH") {
      calls.patched.push(r.request().postDataJSON());
      return json({ project: { ...project(HARBOUR, "Harbour"), ...r.request().postDataJSON() } });
    }
    if (path === `/projects/${HARBOUR}/chat` && r.request().method() === "POST") return json({ chatId: HARBOUR_CHAT });
    if (path === `/projects/${HARBOUR}/context`)
      return json({
        context: { kind: "default", path: null, confirmed: false },
        shown: "Warpcore / projects/harbour",
        reach: "here",
        inside: [
          { role: "context", name: "context.md", present: true },
          { role: "handoff", name: "handoff.md", present: true },
          { role: "artifacts", name: "artifacts", present: true },
          { role: "briefs", name: "briefs", present: true },
        ],
        workspace: false,
        found: null,
      });
    // What a project knows (SCR-project's Context, walk-projects.e2e.ts): one note.
    if (path === "/brain/notes")
      return json({
        notes: [{ itemId: "note-1", projectId: HARBOUR, kind: "note", path: "deploy.md", text: "Deploys back up first.", version: 1, hash: "h1" }],
        proposals: [],
        asOf: NOW,
      });
    if (path === "/projects/context/folders") return json({ folders: [], workspace: false });
    if (path === "/sources") return json({ sources: [{ id: "eeeeeeee-eeee-4eee-8eee-000000000001", name: "npm", url: "https://registry.npmjs.org/", projects: [], keyHeader: null, createdAt: "2026-11-20T10:00:00.000Z" }], keysAllowed: false });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/notifications") return json({ notifications: [] });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/automations") return json({ automations: [] });
    if (path === `/tasks/${QUESTION.id}/answer`) {
      calls.answers.push(r.request().postDataJSON());
      return json({ task: withWork({ ...QUESTION, state: "working", waiting: null }) });
    }
    if (path === "/tasks") {
      const state = url.searchParams.get("state");
      return json({ tasks: served.filter((t) => !state || t.state === state), available: true });
    }
    // Starting from the box at Home's foot (walk-home.e2e.ts): a new chat, its first message, no reply yet.
    if (path === "/sessions" && r.request().method() === "POST") {
      const made = { ...chat(9, "New chat"), id: NEW_CHAT };
      calls.started.push(r.request().postDataJSON());
      return r.fulfill({ status: 201, json: { session: (({ said: _s, ...row }) => row)(made) } });
    }
    if (path === `/sessions/${NEW_CHAT}`) return json({ session: (({ said: _s, ...row }) => row)({ ...chat(9, "New chat"), id: NEW_CHAT }) });
    if (path === `/sessions/${NEW_CHAT}/messages`) {
      if (r.request().method() === "POST") calls.sent.push(r.request().postDataJSON());
      return json({ messages: [] });
    }
    if (path === `/sessions/${NEW_CHAT}/replies/active`) return json({ reply: null });
    // Any listed chat, opened (the chat walkthroughs, walk-chat.e2e.ts): its messages, its tasks, no docs, no reply running.
    const opened = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path);
    const listed = opened && chats.find((c) => c.id === opened[1]);
    if (listed && opened) {
      if (!opened[2]) return json({ session: sent(listed) });
      if (opened[2].startsWith("/messages")) {
        if (r.request().method() === "POST") calls.sent.push(r.request().postDataJSON());
        return json({ messages: messages[listed.id] ?? [] });
      }
      if (opened[2] === "/replies/active") return json({ reply: null });
      if (opened[2] === "/docs") return json({ docs: [] });
      if (opened[2] === "/tasks") return json({ tasks: served.filter((t) => t.sessionId === listed.id), available: true });
    }
    const one = /^\/tasks\/([0-9a-f-]{36})$/.exec(path);
    const found = one && served.find((t) => t.id === one[1]);
    if (found) return json({ task: found, trace: [] });
    return rest(r);
  });
}

/** A message in a chat, as the server sends it. */
export const said = (chatId: string, seq: number, role: "user" | "assistant", content: string, fields: Record<string, unknown> = {}) => ({
  id: `66666666-6666-4666-8666-${String(seq).padStart(12, "0")}`,
  sessionId: chatId,
  seq,
  role,
  content,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "general",
  model: role === "assistant" ? "ollama_chat/a" : null,
  routing: role === "assistant" ? "primary" : null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
  ...fields,
});

