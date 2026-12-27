import type { Page } from "@playwright/test";
import { said } from "./home-api";
import { baseTask, MADE, makingChats, NOW, session, TASK, type Fake } from "./tasks-api";

export const HELLO = { remote: "https://github.com/snds/hello", baseRef: "main" };

/**
 * Work asked for in a chat, over the task fake: a new chat is made with its repo, and what's said there starts the
 * task, or answers it. `said` holds the messages, so a test can have the agent say something. Call after `open`.
 */
export async function askingInChats(page: Page, fake: Fake, { refuseFirst = false } = {}) {
  const talk: Record<string, unknown>[] = [];
  let repo: unknown = null;
  let refused = !refuseFirst;
  const say = (role: "user" | "assistant", content: string) => talk.push(said(MADE, talk.length + 1, role, content, { createdAt: new Date().toISOString() }));
  await makingChats(page, fake);
  const chat = () => ({ ...session(MADE, "Say hello", false), repo });
  await page.route(/\/api\/sessions$/, (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    const body = r.request().postDataJSON() as { repo?: unknown };
    repo = body.repo ?? null;
    fake.sent.push({ path: "session", body });
    return r.fulfill({ status: 201, json: { session: chat() } });
  });
  await page.route(`**/api/sessions/${MADE}`, (r) => r.fulfill({ json: { session: chat() } }));
  await page.route(new RegExp(`/api/sessions/${MADE}/messages`), (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { messages: talk } });
    say("user", (r.request().postDataJSON() as { content: string }).content);
    return r.fulfill({ status: 201, json: { message: talk.at(-1) } });
  });
  await page.route(`**/api/sessions/${MADE}/replies`, (r) => {
    if (!refused) {
      refused = true;
      return r.fulfill({ status: 409, json: { error: { code: "conflict", message: "Claude Code isn't signed in on this computer." } } });
    }
    fake.sent.push({ path: "ask", body: r.request().postDataJSON() });
    const at = new Date().toISOString();
    fake.task = fake.task
      ? { ...fake.task, state: "working", waiting: null, updatedAt: at }
      : baseTask({ sessionId: MADE, asked: true, instructions: String(talk.at(-1)?.content ?? ""), repo, state: "working", progress: { step: 1, of: 2 }, elapsedMs: 1000, createdAt: at, updatedAt: at });
    return r.fulfill({ status: 202, json: { reply: null, work: fake.task } });
  });
  return { say, now: NOW, task: TASK };
}
