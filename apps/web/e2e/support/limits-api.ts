import type { Page } from "@playwright/test";
import { FIRST, message } from "./panel-api";

/** A computer of its own, with its agents: what each has left, the limits set, and who isn't signed in. For limits.e2e.ts. */

const none = { inputTokens: 0, outputTokens: 0, costUsd: null };
const work = (tokens: number, costUsd: number | null) => ({ inputTokens: tokens, outputTokens: 0, costUsd });
export const NOW = new Date("2026-12-23T18:00:00.000Z");
export const MONDAY = "2026-12-28T17:00:00.000Z";

const limit = (id: string, period: string, leftPercent: number, resetsAt: string | null, over: object = {}) => ({ id, period, hours: period === "hours" ? 5 : null, model: null, leftPercent, dollars: null, resetsAt, level: leftPercent <= 5 ? "out" : leftPercent <= 20 ? "low" : "ok", ...over });
const agent = (id: string, name: string, over: object = {}) => ({ id, name, kind: "plan", cost: "estimate", left: "known", limits: [], checkedAt: NOW.toISOString(), extra: null, credits: null, usageUrl: `https://example.com/${id}/usage`, used: { today: none, week: none, monthUsd: null }, models: [], ...over });

export const agents = () => [
  agent("claude-code", "Claude Code", {
    limits: [limit("w", "week", 61, MONDAY), limit("h", "hours", 74, "2026-12-23T23:00:00.000Z"), limit("o", "week", 80, MONDAY, { model: "Opus" })],
    extra: { on: true, spentUsd: 2.1, limitUsd: 50 },
    used: { today: work(840_000, 2.4), week: work(4_200_000, 13), monthUsd: 30 },
    models: [{ model: "claude-code/opus", today: work(840_000, 2.4), week: work(4_200_000, 13) }],
  }),
  agent("chatgpt", "ChatGPT", { limits: [limit("w", "week", 14, "2026-12-24T14:00:00.000Z")], credits: "120", used: { today: work(210_000, 0.8), week: work(1_100_000, 4), monthUsd: 9 } }),
  agent("anthropic", "Claude", { kind: "key", left: "unavailable", used: { today: none, week: work(300_000, 1.2), monthUsd: 3 } }),
  agent("ollama", "Ollama", { kind: "local", left: "none", usageUrl: null, used: { today: work(90_000, null), week: work(500_000, null), monthUsd: null } }),
];

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const budget = (n: number, agentId: string, over: object = {}) => ({ id: id(n), name: agentId, agentId, keepPercent: null, pastPlan: false, capUsd: null, capEvery: "week", keepCredits: null, uses: [], projectIds: [], asksFirst: false, ...over });
export const limits = () => {
  const budgets = [budget(1, "claude-code", { keepPercent: 10 }), budget(2, "chatgpt"), budget(3, "anthropic", { capUsd: 5 }), budget(4, "ollama"), budget(5, "claude-code", { pastPlan: true, capUsd: 20, capEvery: "month", asksFirst: true }), budget(6, "claude-code", { keepPercent: 50, uses: ["automations"] })];
  const order = [1, 2, 3, 4, 5].map(id);
  return { budgets, order: { general: order, coding: order, strongest: order } };
};

const jobs = (model: string) => ["general", "coding", "strongest"].map((alias) => ({ alias, model }));
const provider = (id: string, label: string, over: object = {}) => ({ id, label, keysUrl: "", connected: true, aliases: jobs(`${id}/x`), plan: "paid", plans: [], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false, ...over });
export const providers = () => [
  provider("claude-code", "Claude Code", { aliases: jobs("claude-code/opus") }),
  provider("chatgpt", "ChatGPT", { aliases: jobs("chatgpt/gpt-5.6") }),
  provider("ollama", "Ollama", { plan: "free", baseUrl: "http://127.0.0.1:11434/v1", aliases: jobs("ollama_chat/qwen3.6:35b") }),
  provider("anthropic", "Claude", { keysUrl: "https://console.anthropic.com", aliases: jobs("anthropic/claude-haiku-5-5") }),
  provider("groq", "Groq", { keysUrl: "https://console.groq.com/keys", connected: false, plan: "free", plans: ["free"] }),
];

export type LimitsApi = { usage: { todayFrom: string; weekFrom: string; agents: ReturnType<typeof agents> }; budgets: ReturnType<typeof limits>; computer: Record<string, any>; puts: any[]; next: unknown };

export async function limitsApi(page: Page): Promise<LimitsApi> {
  const signedOut = { state: "signed-out", signInUrl: null, failed: null, progress: null };
  const api: LimitsApi = {
    usage: { todayFrom: "2026-12-23T08:00:00.000Z", weekFrom: "2026-12-21T08:00:00.000Z", agents: agents() },
    budgets: limits(),
    computer: {
      claudeCode: { state: "ready", signInUrl: null, failed: null },
      chatGpt: { ...signedOut, state: "ready" },
      copilot: signedOut,
      grok: signedOut,
      apps: [{ id: "ollama", state: "ready", models: 2 }, { id: "lmstudio", state: "missing", models: 0 }],
      helper: { state: "ready", got: 1, size: 1, short: 0 },
      answers: true,
      canKeepKeys: true,
    },
    puts: [],
    next: null,
  };
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "you@this-computer.local", sub: "local" } } }));
  await page.route("**/api/spend", (r) => r.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not here." } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: jobs("claude-code/opus").map(({ alias, model }) => ({ alias, description: "", model, fallback: "anthropic/claude-haiku-5-5", hosted: [] })) } }));
  await page.route("**/api/providers", (r) => r.fulfill({ json: { providers: providers(), hidden: [], canEdit: true } }));
  await page.route("**/api/usage", (r) => r.fulfill({ json: api.usage }));
  await page.route("**/api/budgets", (r) => {
    if (r.request().method() === "PUT") {
      api.budgets = r.request().postDataJSON();
      api.puts.push(api.budgets);
    }
    return r.fulfill({ json: api.budgets });
  });
  await page.route("**/api/budgets/next?**", (r) => {
    const picked = new URL(r.request().url()).searchParams.get("budgetId");
    return r.fulfill({ json: api.next ?? { budget: api.budgets.budgets.find((it) => it.id === (picked ?? id(1))), paused: null, agents: agents().map((it) => it.id) } });
  });
  await page.route("**/api/this-computer", (r) => r.fulfill({ json: api.computer }));
  await page.route("**/api/this-computer/*/sign-in", (r) => {
    const which = r.request().url().split("/").at(-2)!;
    api.computer[which] = { ...signedOut, state: "installing", progress: 0.42 };
    return r.fulfill({ json: api.computer });
  });
  return api;
}

export const PROJECT = "33333333-3333-4333-8333-333333333333";

/** A chat whose newest message nobody has answered, in a project with a limit of its own. `sent`: what each reply was asked for with, and each change to the chat. */
export async function chatApi(page: Page) {
  const at = NOW.toISOString();
  const sent = { replies: [] as any[], changes: [] as any[] };
  let session: Record<string, unknown> = { id: FIRST, title: "Settings labels", projectTag: null, projectId: PROJECT, partition: "personal", lastSeq: 1, createdAt: at, updatedAt: at, pinnedAt: null, archivedAt: null, replyState: null, repo: null, budgetId: null };
  await page.route("**/api/projects", (r) => r.fulfill({ json: { projects: [{ id: PROJECT, name: "Warpcore", folder: "warpcore", partition: "personal", archived: false, unsorted: false, createdAt: at, updatedAt: at, repos: [], defaultRepo: null }] } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => {
    if (r.request().method() === "POST") session = { ...session, ...r.request().postDataJSON(), projectId: null };
    return r.fulfill({ json: r.request().method() === "POST" ? { session } : { sessions: [session] } });
  });
  await page.route(`**/api/sessions/${FIRST}`, (r) => {
    if (r.request().method() === "PATCH") {
      sent.changes.push(r.request().postDataJSON());
      session = { ...session, ...r.request().postDataJSON() };
    }
    return r.fulfill({ json: { session } });
  });
  await page.route(`**/api/sessions/${FIRST}/messages*`, (r) => {
    const mine = message(FIRST, 1, "user", { content: "The labels on the settings page are too faint to read in dark theme.", createdAt: at });
    return r.fulfill({ json: r.request().method() === "POST" ? { message: mine } : { messages: [mine] } });
  });
  await page.route(`**/api/sessions/${FIRST}/queue`, (r) => r.fulfill({ json: { queue: [] } }));
  await page.route(`**/api/sessions/${FIRST}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${FIRST}/replies`, (r) => {
    sent.replies.push(r.request().postDataJSON());
    return r.fulfill({ json: { reply: null } });
  });
  return sent;
}

/** The first agent has reached its 5-hour limit, and two others have room. */
export const paused = (budgets: ReturnType<typeof limits>["budgets"]) => ({
  budget: null,
  paused: { budget: budgets[0], why: "used-up", until: "2026-12-23T23:00:00.000Z", goOn: [budgets[1], budgets[4]] },
  agents: ["claude-code", "chatgpt"],
});
