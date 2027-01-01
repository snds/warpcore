import { combineOf, combineTitle, CreateTaskRequest, expertOf, type Message, type Session } from "@warpcore/contracts";
import type { BudgetService } from "../budgets/service";
import { onlyAgents, type Gateway } from "../gateway";
import { quoteData } from "../prompt/quote";
import { spoken } from "../sessions/compactor";
import { modelTitle, titleFromText } from "../sessions/naming";
import type { SessionStore } from "../sessions/store";
import type { Over } from "../sessions/threads";
import type { WorkspaceContext } from "../workspace/context";
import { COMBINE_PLAN, combineBrief } from "./combine";
import { reviewChanges, reviewText } from "./expert-review";
import { TaskConflict, type TaskRunner } from "./runner";
import type { TaskStore } from "./store";

/**
 * Work asked for in a chat (Sean, 2026-12-26: no New task form). A chat that has a repo hands what's said in it to an
 * agent, which works in a copy of that repo. Its last words come back as a message, so a question gets an answer and
 * a fix gets a card with its changes. The next message carries on the same work until its changes are sent or
 * discarded; after that it starts new work. The task underneath is what Home lists.
 */

/** How much of the chat before this message new work is told about. */
const BEFORE_CHARS = 12_000;
const TURNS = 60;
const GOING = new Set(["queued", "running", "paused"]);

type Parts = {
  sessions: SessionStore;
  tasks: TaskStore;
  runner: TaskRunner;
  gateway: Gateway | null;
  taskCap?: () => Promise<number | null>;
  workspace?: WorkspaceContext | null;
  budgets?: Pick<BudgetService, "choose" | "note"> | null;
};
type Started = { work: string } | { refused: "work_unavailable"; message: string } | { refused: "budget_paused" };

/** What was said before, newest kept first when it's long. Quoted: the answers in it are a model's. */
function before(messages: Message[]): string | null {
  const lines: string[] = [];
  let chars = 0;
  for (const message of [...messages].reverse()) {
    if (message.role === "tool" || message.status !== "complete") continue;
    const line = `${message.role === "user" ? "Person" : "You"}: ${spoken(message)}`;
    chars += line.length;
    if (chars > BEFORE_CHARS) break;
    lines.unshift(line);
  }
  return lines.length ? lines.join("\n\n") : null;
}

export function createChatWork({ sessions, tasks, runner, gateway, taskCap, workspace = null, budgets = null }: Parts) {
  /** Chats being answered now, so a message and the end of a run can't both start the same work. */
  const starting = new Map<string, Promise<Started>>();
  let over: ((ownerSub: string, sessionId: string, how: Over) => Promise<void>) | null = null;

  /** A short name for the work, and for its chat unless a person named that. Never holds the work up. */
  async function name(ownerSub: string, session: Session, taskId: string, words: string, alias: string) {
    const title = gateway ? await modelTitle(gateway, alias, words, "", false) : null;
    if (!title) return;
    const named = session.namedBy !== "person" && (await sessions.autoName(ownerSub, session.id, title));
    // What the person's corrections made of it, so the work and its chat go by one name.
    const kept = named ? (await sessions.get(ownerSub, session.id))?.title : null;
    await tasks.set(taskId, { title: kept ?? title });
  }

  async function begin(ownerSub: string, session: Session, messages: Message[], alias: string, budgetId: string | null): Promise<Started> {
    const last = await tasks.lastAsked(session.id);
    // It hears the new words when it stops, which `ended` sees to.
    if (last && GOING.has(last.state)) return { work: last.id };
    const choice = await budgets?.choose(ownerSub, { alias: last?.state === "needs_you" ? last.alias : alias, use: "chats", projectId: session.projectId, picked: budgetId ?? session.budgetId ?? null, repo: true });
    if (choice && "paused" in choice) return { refused: "budget_paused" };
    const note = (id: string) => budgets?.note(id, { use: "chats", picked: budgetId });
    const mine = messages.filter((it) => it.role === "user" && it.status === "complete");
    const seq = mine.at(-1)!.seq;
    // Try again says the newest words once more, so there's always at least one.
    const fresh = mine.filter((it) => it.seq > Math.min(last?.askedSeq ?? seq - 1, seq - 1));
    const words = (last ? fresh : mine.slice(-1)).map(spoken).join("\n\n");
    if (last) note(last.id);
    if (last && (await runner.goOn(last.id, words, seq))) return { work: last.id };

    const earlier = before(messages.filter((it) => it.seq < (last ? fresh[0]!.seq : seq)));
    const combine = combineOf(words);
    const asked = combine ? `${words}\n\n${combineBrief(combine.skills)}` : words;
    const instructions = earlier ? `${asked}\n\n${quoteData("the chat before this", earlier)}` : asked;
    const cap = taskCap ? await taskCap() : null;
    const request = CreateTaskRequest.parse({ instructions, plan: combine ? COMBINE_PLAN(combine.skills) : [titleFromText(words) || "Do what was asked"], repo: session.repo, alias });
    if (cap !== null) request.spendCapUsd = Math.min(request.spendCapUsd, cap);
    const context = workspace ? await workspace.pick(words, { sub: ownerSub, sessionId: session.id }).catch(() => null) : null;
    const title = combine ? combineTitle(combine.skills) : titleFromText(words) || "Work in this repo";
    const row = await tasks.create(ownerSub, session.id, request, context, { seq, title });
    if (!row) return { refused: "work_unavailable", message: "This chat is gone." };
    note(row.id);
    try {
      // Its copy of the repo is thrown away, and nothing leaves it without the person, so it doesn't stop to ask for leave.
      await runner.start(row.id, "auto");
    } catch (error) {
      await tasks.remove(ownerSub, row.id);
      if (error instanceof TaskConflict) return { refused: "work_unavailable", message: error.message };
      throw error;
    }
    if (!session.title) await sessions.autoName(ownerSub, session.id, combine ? "Combine skills" : title);
    // Work that combines skills says so already.
    if (!combine) void name(ownerSub, session, row.id, words, alias).catch(() => undefined);
    return { work: row.id };
  }

  const work = {
    /** Whether an agent answers this chat. A work chat's words may not reach a hosted model, so it never does there. */
    takes: (session: Session) => session.repo !== null && session.partition === "personal" && runner.available,

    /** Work already begun in this chat that its next message belongs to. */
    async under(sessionId: string): Promise<boolean> {
      const last = await tasks.lastAsked(sessionId);
      return last !== null && (GOING.has(last.state) || last.state === "needs_you");
    },

    /** Stops what's under way in this chat. Changes that already wait for the person stay. */
    async stop(sessionId: string): Promise<void> {
      const last = await tasks.lastAsked(sessionId);
      // It may end by itself in between.
      if (last && GOING.has(last.state)) await runner.stop(last.id).catch(() => undefined);
    },

    /** Told each time a chat's work stops, with nothing more said for it to go on with. */
    whenOver(tell: NonNullable<typeof over>) {
      over = tell;
    },

    async start(ownerSub: string, session: Session, messages: Message[], alias: string, budgetId: string | null = null): Promise<Started> {
      const under = starting.get(session.id);
      if (under) return under;
      const it = begin(ownerSub, session, messages, alias, budgetId).finally(() => starting.delete(session.id));
      starting.set(session.id, it);
      return it;
    },
  };

  runner.tellChats({
    async review(row, { summary, diff, mayPolish }, stopped) {
      const maker = expertOf(row.expert);
      if (!row.expert || !gateway?.aliases().some((it) => it.alias === row.alias)) return [];
      const session = row.sessionId ? await sessions.get(row.ownerSub, row.sessionId) : null;
      const choice = await budgets?.choose(row.ownerSub, { alias: row.alias, use: "chats", projectId: row.projectId, picked: session?.budgetId ?? null, repo: false });
      const changes = { asked: row.instructions, summary, diff, mayPolish, maker: maker?.id ?? "general", // One the person added has no files of its own, so every field it touched looks.
        alias: row.alias };
      // Out of budget, it's as unreviewed as when no model answers.
      return reviewChanges(onlyAgents(gateway, choice && "agents" in choice ? choice : null), changes, choice && "paused" in choice ? AbortSignal.abort() : stopped);
    },
    async said(row, text) {
      if (row.sessionId) await sessions.append(row.ownerSub, row.sessionId, { role: "assistant", content: text, alias: row.alias });
    },
    /** Anything said while it worked goes to it now. */
    async ended(id) {
      const row = await tasks.load(id);
      if (!row?.sessionId || row.askedSeq === null || GOING.has(row.state)) return;
      if (row.state === "stopped") return over?.(row.ownerSub, row.sessionId, { state: "stopped", words: null });
      const session = await sessions.get(row.ownerSub, row.sessionId);
      if (!session || !work.takes(session)) return;
      const messages = (await sessions.messages(row.ownerSub, session.id, { after: Math.max(0, session.lastSeq - TURNS) })) ?? [];
      if (messages.some((it) => it.role === "user" && it.seq > row.askedSeq!)) return void (await work.start(row.ownerSub, session, messages, row.alias));
      const state = row.state === "done" || row.state === "needs_you" ? row.state : "failed";
      const said = [...messages].reverse().find((it) => it.role === "assistant" && it.status === "complete" && it.seq > row.askedSeq!)?.content;
      const reviews = row.waiting?.kind === "proposal" ? row.waiting.reviews : null;
      await over?.(row.ownerSub, session.id, { state, words: [said ?? row.outcome, reviews?.length && reviewText(reviews)].filter(Boolean).join("\n\n") || null });
    },
  });

  return work;
}

export type ChatWork = ReturnType<typeof createChatWork>;
