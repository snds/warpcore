import type { Opened } from "./expert-skills";
import { createToolbox, type Toolbox } from "./toolbox";
import { randomUUID } from "node:crypto";
import type { ChatWork } from "../tasks/chat-work";
import { starterOf } from "@warpcore/contracts/starters";
import { expertRule } from "./experts";
import { starterRule } from "./starter-rule";
import { staysHere, type ChatIntegration, type MessageSource, type Identity, type Message, type QueuedMessage, type Reply, type ReplyEvent, type Session, type ThreadLink } from "@warpcore/contracts";
import type { BudgetUse, ChatBudget } from "@warpcore/contracts/budgets";
import type { Brains } from "../brain/service";
import { GatewayError, onlyAgents, type ChatMessage, type Gateway, type ModelToolCall, type ToolDefinition, type Usage } from "../gateway";
import { DATA_RULE, QUOTED_SOURCES, quoteData } from "../prompt/quote";
import { fullness, promptFor, spoken, SUMMARISE_AFTER, SUMMARISE_BEFORE, stretchToSummarise, writeSummary, type Summary } from "./compactor";
import { nameFor } from "./naming";
import { writeNextSteps } from "./next-steps";
import { rewriteDraft } from "./rewrite";
import type { BudgetService, Choice } from "../budgets/service";
import { ASK_FORM_TOOL } from "@warpcore/contracts/ask-form";
import { NEAR_MISS_CALL, type NearMiss } from "@warpcore/contracts/near-miss";
import { questionIn, type AnswerQuestionRequest } from "@warpcore/contracts/question";
import type { Queued, SessionStore } from "./store";
import { ANSWER_RULE, answersText, askIn, ASKED_RULE, checkText, plainAnswers, PROJECTS_RULE, type Answer } from "./project-asks";
import { FACTORIES_RULE, SAME_WAY_RULE } from "./factories";
import { GOALS_RULE } from "./goals";
import { linksOf, plainReport, PROJECT_CHAT_RULE, firstJobRule, REPORT_RULE, reportsText, type Over, type Report, type Threads } from "./threads";
import { tracer } from "../telemetry";

/** How long a finished reply's events stay, for a device still reconnecting. After that, the message is in Postgres. */
const KEEP_FINISHED_MS = 10 * 60 * 1000;
/** Pick 6: how often a streaming reply's words so far are written down, for a restart to recover. */
const DRAFT_EVERY_MS = 2_000;
/** Newest turns that fit. The model's own limit is lower for local models, which drop the oldest text quietly. */
const CONTEXT_CHARS = 100_000;
const CONTEXT_TURNS = 200;

const FAILURE_TEXT = {
  budget_exceeded: "Paused: today's spend cap is reached. It resets at midnight UTC.",
  gateway_error: "The model stopped responding. Try again, and it will use its fallback if it's still down.",
  // T1.8: nothing can answer, fallbacks included, so it promises none.
  models_unavailable: "Models are unavailable: the model gateway can't be reached. Your message is kept, so try again once it's back.",
  offline: "You're offline, and no model on this computer can answer. Your message is kept, so try again once you're back.",
  budget_paused: "Paused: a limit was reached. Your message is kept.",
  internal: "Something went wrong on the server.",
} as const;

/**
 * Something a chat's model may do besides answer (start a task, and later connectors). `run` gets the arguments
 * the model wrote, unchecked, and answers with what the model is told, as text. It never throws: a refusal is an answer.
 */
export type ChatTool = ToolDefinition & {
  /** Whether this conversation may use it at all. */
  allowed?: (session: Session) => boolean;
  /** Whether this call is kept on the saved message, for the app to draw from (the ask form). Default: not kept. */
  keepCall?: (args: string) => boolean;
  /** What's kept in place of the call's own words, when the app fills in the rest. */
  keepAs?: (args: string) => string;
  /** The person allows each call first: the app it goes to, and what it does there. */
  ask?: { app: string; action: string };
  /** The same, when it depends on the call. Null: this call needs no asking. */
  askFor?: (args: string) => Promise<{ app: string; action: string } | null>;
  /** The connected app it's from. Past a handful, those are found when they're needed (toolbox.ts). */
  of?: string;
  /** The person put that app in this chat themselves, so it isn't left to be found. */
  byHand?: true;
  /** Nothing about it needs the person or changes their chat, so someone brought in may use it too. */
  quiet?: true;
  /** A call that was kept is the reply's last word: the person speaks next. */
  ends?: true;
  /** `reply`: the one that called it: what it uses, and how a thread is tied to the message it writes. */
  run(args: string, call: { ownerSub: string; sessionId: string; identity: Identity | null; signal?: AbortSignal; reply?: { alias: string; link: (thread: ThreadLink) => void; /** Has the same model answer something on the side, within the reply's limits and counted with it. It gets what needs nobody's yes: the person's skills, and what their apps may always do. */ think?: (messages: ChatMessage[], signal: AbortSignal) => Promise<string>; /** Changes what's kept of this call, and shows it at once. */ keep?: (args: string) => void; /** Keeps nothing of this call after all, so a reply it would have ended goes on. */ drop?: () => void; /** What another project asked that this turn is about. */ forAsk?: string | null; /** Nobody asked for this turn: it only tells the person what ended. The threads it tells of. */ telling?: string[] } }): Promise<string>;
};

/** Rounds of tool calls in one reply. Enough to start a task and say so; a model that keeps calling is stopped. */
const MAX_TOOL_ROUNDS = 3;
/** With other apps connected: looking something up often takes a search, a read or two, and a change. */
const MAX_APP_ROUNDS = 10;
/** How long a reply waits to be allowed something. After that it carries on without. */
const ASK_MS = 10 * 60 * 1000;

/** What a chat hasn't heard yet: threads that stopped, and answers from other projects. */
type Told = { reports: Report[]; askIds: string[]; answers: Answer[] };
const plainly = ({ reports, answers }: Told) => [reports.length ? plainReport(reports) : "", answers.length ? plainAnswers(answers) : ""].filter(Boolean).join("\n\n");

type Running = Reply & {
  ownerSub: string;
  /** Who asked, so their own notes can be read (T2.6). Null when the caller didn't say. */
  identity: Identity | null;
  /** The conversation's project: its notes are the ones read. Null reads the person's own workspace. */
  projectId: string | null;
  /** The notes this reply is given, kept on its message. */
  sources: MessageSource[] | null;
  /** Work conversations never reach a hosted provider (dec-08). */
  localOnly: boolean;
  /** Who may answer, by the chat's budget. Null: anyone, in the order in Settings. */
  only: { agents: string[]; pastPlan: string[] } | null;
  /** What this reply's model may call. */
  tools: ChatTool[];
  /** How many times it may use them before it has to answer. */
  rounds: number;
  /** A question this reply brings along: whether a term meant an integration. */
  nearMiss: NearMissAsk | null;
  session: Session;
  /** Set in a project's own chat, which works through threads. */
  chat: Session | null;
  /** Threads that stopped, when that's what it tells the person about and nobody asked. */
  telling: Told | null;
  /** Another project's ask that went silent: this turn finds out why. */
  check: { id: string; words: string } | null;
  /** What other projects asked that this turn is about. */
  forAsks: string[];
  /** The person spoke first: this one goes without a word, and what it would have told is told after. */
  steppedAside: boolean;
  /** The message it became, once it ended well. */
  message: Message | null;
  /** Its chat already works on something more, so the turn isn't over. */
  goesOn: boolean;
  /** Continue: the words a cut-off reply had written, which this one carries on from. */
  resumeFrom: string | null;
  events: ReplyEvent[];
  /** Pick 6: this reply's draft writes, one after another, so a removal never lands before a write. */
  drafts: Promise<void>;
  draftedAt: number;
  waiting: Set<() => void>;
  /** Tool calls waiting for the person, by their id. */
  asks: Map<string, (allow: boolean) => void>;
  abort: AbortController;
  /** Settles once the reply has stopped and anything it had to save is saved. */
  settled: Promise<void>;
  settle: () => void;
};

/** What an integration gives one reply: the rule its skills come under, the skills, and a way to open their files. */
export type FitForChat = { rule: string; skills: string; tools: ChatTool[]; used: ChatIntegration[] };
/** A question for the person, and what to do once a saved reply shows it. */
export type NearMissAsk = { near: NearMiss; shown: () => Promise<void> };
/** What fits the person's newest message. `earlier` is the one before it, which the newest may be correcting. */
export type Fits = (identity: Identity, session: Session, newest: Pick<Message, "id" | "content">, earlier: Pick<Message, "id" | "content"> | null) => Promise<{ fit: FitForChat | null; ask: NearMissAsk | null } | null>;

export type StartResult = { reply: Reply } | { work: string } | { refused: "work_unavailable"; message: string } | { refused: "not_found" | "conflict" | "nothing_to_answer" | "unknown_alias" | "not_local" };

/**
 * Chat's own rules. A conversation holds only the person's turns and the model's replies today; anything else put
 * into one (a doc, a page, a tool's result) goes in a quoted-data envelope, which this explains.
 */
export const RULES: ChatMessage = { role: "system", content: DATA_RULE };

/** The person's instructions for a project, as a system message's words: theirs, so they are instructions, not data. */
/** Continue: what the model is told after the words it had written before it was cut off. */
export const CONTINUE_RULE = "Your previous answer was cut off after the text above. Continue from exactly where it stopped. Don't repeat any of it, and don't say that you're continuing.";

export const projectInstructionsText = (instructions: string) => `The person's instructions for this project. Follow them in every reply in it:\n\n${instructions}`;

/** A queued message as the person's turn, its quote still a link. */
const queuedTurn = (item: Queued) => ({ role: "user" as const, threads: item.threads ?? null, content: item.content, alias: item.alias, replyToId: item.replyTo?.id ?? null, replyExcerpt: item.replyTo?.excerpt ?? null });

const plain = (list: ChatTool[]) => list.map(({ name, description, parameters }) => ({ name, description, parameters }));

const publicReply = ({ id, sessionId, alias, state }: Running): Reply => ({ id, sessionId, alias, state });

/** What a model is given: finished turns only, newest first until the budget runs out, oldest first in the result. */
export function contextFor(messages: Message[]): ChatMessage[] {
  const context: ChatMessage[] = [];
  let chars = 0;
  for (const message of [...messages].reverse()) {
    if (message.status !== "complete" || message.role === "tool") continue;
    const said = spoken(message);
    chars += said.length;
    if (chars > CONTEXT_CHARS && context.length > 0) break;
    context.unshift({ role: message.role, content: said });
  }
  return context;
}

/**
 * Replies in progress. Each runs on its own, so a device that drops changes nothing: the events keep
 * collecting and it picks them up when it's back. They're held in memory, but their words so far are written
 * down every couple of seconds (pick 6): a restart turns them into an interrupted message the person can Continue.
 */
/** How many notes a reply is given at most, and how much of the question looks for them. */
const SOURCES = 3;
/** From each other project whose notes this one may read. */
const LENT_SOURCES = 2;
const QUESTION_CHARS = 2_000;

/** The notes as one quoted block: each numbered, with where it is, so the model can say which it used. */
export function sourcesBlock(sources: MessageSource[]): string {
  return sources.map((s, i) => `[${i + 1}] ${s.project ? `${s.project}: ` : ""}${s.path}, lines ${s.lines.from}–${s.lines.to}:\n${s.text}`).join("\n\n");
}

export function createReplies(store: SessionStore, gateway: Gateway | null, brains: Brains | null = null, chatTools: ChatTool[] = [], appTools: ((ownerSub: string, session: Session, attended: boolean, identity: Identity | null) => Promise<ChatTool[]>) | null = null, budgets: Pick<BudgetService, "choose"> | null = null, work: ChatWork | null = null, threads: Threads | null = null, fits: Fits | null = null) {
  const replies = new Map<string, Running>();
  const activeBySession = new Map<string, Running>();
  /** Suggested next steps still being written, by the reply's message id: asked for, they're waited on. */
  const nextStepsWriting = new Map<string, Promise<string[]>>();
  /** Stopped before a word came, which leaves nothing stored to say it wasn't a failure. A restart forgets these. */
  const stoppedEarly = new Set<string>();
  /** The apps' tools each chat used, so its next reply has them from the start. A restart forgets these, and they're found again. */
  const toolsUsed = new Map<string, Set<string>>();
  /** Chats a message of the person's is being answered in from this moment, before its reply exists. */
  const answering = new Set<string>();
  /** Project chats being told about their threads. */
  const telling = new Set<string>();
  /** Whether an agent in a repo answers the chat itself. A project's own chat opens threads for that. */
  const agentAnswers = (session: Session) => session.repo !== null && work?.takes(session) === true && !(threads && session.kind === "project_chat");

  /** Pick 6: the words so far, at most every DRAFT_EVERY_MS, so a restart can't lose a whole reply. */
  const saveDraft = (reply: Running, content: string, route: { model: string; routing: string } | null) => {
    if (Date.now() - reply.draftedAt < DRAFT_EVERY_MS) return;
    reply.draftedAt = Date.now();
    reply.drafts = reply.drafts
      .then(() => store.saveDraft({ replyId: reply.id, sessionId: reply.sessionId, ownerSub: reply.ownerSub, alias: reply.alias, model: route?.model ?? null, routing: route?.routing ?? null, content }))
      .catch(() => undefined);
  };
  /** Once the reply is a message (or nothing at all), its draft goes. */
  const dropDraft = (reply: Running) => {
    reply.draftedAt = Number.POSITIVE_INFINITY;
    reply.drafts = reply.drafts.then(() => store.dropDraft(reply.id)).catch(() => undefined);
    return reply.drafts;
  };

  const emit = (reply: Running, event: ReplyEvent) => {
    reply.events.push(event);
    for (const wake of reply.waiting) wake();
  };

  /** Waits for the person to allow a tool call. Stopping the reply ends the wait. */
  async function allowed(reply: Running, toolCallId: string, ask: NonNullable<ChatTool["ask"]>): Promise<"allowed" | "refused" | "no_answer"> {
    const { signal } = reply.abort;
    let stop = () => {};
    let timer: NodeJS.Timeout | undefined;
    const answer = await new Promise<"allowed" | "refused" | "no_answer">((resolve) => {
      stop = () => resolve("no_answer");
      timer = setTimeout(stop, ASK_MS);
      signal.addEventListener("abort", stop, { once: true });
      reply.asks.set(toolCallId, (allow) => resolve(allow ? "allowed" : "refused"));
      emit(reply, { type: "ask", toolCallId, ...ask });
      if (signal.aborted) stop();
    });
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    reply.asks.delete(toolCallId);
    signal.throwIfAborted();
    emit(reply, { type: "ask_answered", toolCallId, answer });
    return answer;
  }

  const finish = (reply: Running, state: Reply["state"], last: ReplyEvent) => {
    reply.state = state;
    // The queue may already have started the next reply in this chat: that one stays.
    if (activeBySession.get(reply.sessionId) === reply) activeBySession.delete(reply.sessionId);
    emit(reply, last);
    reply.settle();
    if (threads) void afterReply(reply).catch((err: unknown) => console.error(`telling a chat about its threads failed: ${err instanceof Error ? err.name : "unknown"}`));
    setTimeout(() => replies.delete(reply.id), KEEP_FINISHED_MS).unref();
  };

  /** The gateway for a reply and the small jobs that come with it: all of them stay inside its budget. */
  const within = (reply: Running) => onlyAgents(gateway!, reply.only);

  /** Work conversations stay on this computer, so no budget has a say in them. */
  const budgetFor = async (ownerSub: string, session: Session, alias: string, use: BudgetUse, once?: string): Promise<Choice | null> =>
    budgets && session.partition !== "work" ? budgets.choose(ownerSub, { alias, use, projectId: session.projectId, picked: once ?? session.budgetId ?? null, repo: agentAnswers(session) }) : null;

  const pausedFor = async (alias: string) => {
    const spend = await gateway!.spend().catch(() => null);
    return spend !== null && (spend.state === "paused" || spend.aliases.some((a) => a.alias === alias && a.state === "paused"));
  };

  /**
   * T1.3 (E.1): once a conversation nobody has named has its first answer, it gets a name. After the reply, so
   * the answer never waits on it; a failure only means it keeps no name until the next answer.
   */
  async function nameIfUnnamed(reply: Running) {
    try {
      const session = await store.get(reply.ownerSub, reply.sessionId);
      if (!session || session.namedBy !== null) return;
      const turns = ((await store.messages(reply.ownerSub, reply.sessionId)) ?? []).filter((m) => m.status === "complete");
      // A chip's bare words say nothing about the subject, so the name waits for the person's own.
      const firstAsk = turns.find((m) => m.role === "user" && starterOf(m.content)?.typed !== "");
      const firstAnswer = turns.find((m) => m.role === "assistant" && firstAsk && m.seq > firstAsk.seq);
      if (!firstAsk || !firstAnswer) return;
      const title = await nameFor(gateway && within(reply), { taskTitle: null, firstAsk: firstAsk.content, firstAnswer: firstAnswer.content, alias: reply.alias, localOnly: reply.localOnly });
      if (title) await store.autoName(reply.ownerSub, reply.sessionId, title);
    } catch (err) {
      console.error(`naming a conversation failed: ${err instanceof Error ? err.name : "unknown"}`);
    }
  }

  /**
   * D13 (T1.7): the prompt for this reply. Past 85% of the budget the oldest stretch is summarised first; past 80%
   * it's summarised after, so this reply isn't held up; either way the fixed cut keeps the prompt inside it. The
   * status block goes in when this conversation's tasks changed since the last answer. Nothing here deletes a
   * message, and a failure falls back to the plain cut.
   */
  /**
   * T2.6: the notes that answer the person's newest message. A conversation in a project reads that project's notes
   * only; one in no project reads the person's own workspace only, never a project's. Never fails a reply.
   */
  async function notesFor(reply: Running, messages: Message[]): Promise<MessageSource[] | null> {
    if (!brains || !reply.identity) return null;
    const question = [...messages].reverse().find((m) => m.role === "user" && m.status === "complete")?.content.slice(0, QUESTION_CHARS);
    if (!question) return null;
    try {
      const brain = brains.for(reply.identity);
      const items = reply.projectId === null ? (await brain.notes(null)).map((n) => n.itemId) : undefined;
      if (items?.length === 0) return null;
      const { sources } = await brain.context({ question, projectId: reply.projectId, items, limit: SOURCES });
      // Projects that let this one read their notes add theirs after its own, each under its name (T7).
      const lent = threads && reply.projectId ? await threads.between.readsFrom(reply.ownerSub, reply.projectId) : [];
      const theirs = await Promise.all(
        lent.map(({ id, name }) =>
          brain.context({ question, projectId: id, limit: LENT_SOURCES }).then(
            (r) => r.sources.map((it) => ({ ...it, project: name })),
            () => [],
          ),
        ),
      );
      const all = [...sources, ...theirs.flat().slice(0, SOURCES)];
      return all.length > 0 ? all : null;
    } catch (err) {
      console.error(`reading notes for a reply failed: ${err instanceof Error ? err.name : "unknown"}`);
      return null;
    }
  }

  async function prepare(reply: Running, messages: Message[]): Promise<ChatMessage[]> {
    let summary: Summary | null = null;
    let status: string | null = null;
    try {
      summary = await store.latestSummary(reply.sessionId);
      const fill = fullness(messages, summary);
      if (gateway && fill >= SUMMARISE_BEFORE) {
        emit(reply, { type: "phase", phase: "compacting" });
        const written = await writeSummary(within(reply), stretchToSummarise(messages, summary), summary, reply.alias, reply.localOnly);
        if (written) summary = await store.saveSummary(reply.sessionId, written, reply.alias);
      } else if (gateway && fill >= SUMMARISE_AFTER) {
        const before = summary;
        void reply.settled.then(async () => {
          const written = await writeSummary(within(reply), stretchToSummarise(messages, before), before, reply.alias, reply.localOnly);
          if (written) await store.saveSummary(reply.sessionId, written, reply.alias);
        });
      }
      const lastAnswer = [...messages].reverse().find((m) => m.role === "assistant" && m.status === "complete");
      status = await store.taskStatus(reply.ownerSub, reply.sessionId, lastAnswer ? new Date(lastAnswer.createdAt) : null);
    } catch (err) {
      console.error(`preparing a reply's prompt failed: ${err instanceof Error ? err.name : "unknown"}`);
    }
    // A model that reads "I've started a thread" with no call beside it says so again, and makes none.
    const calls = reply.chat && reply.tools.length ? await threads!.callsIn(reply.chat.id, messages).catch(() => undefined) : undefined;
    const prompt = promptFor(messages, summary, undefined, calls);
    // An imported chat's resume brief (decision 20) goes first, as quoted data: where it stood when it came in.
    const brief = await store.importBrief(reply.ownerSub, reply.sessionId).catch(() => null);
    if (brief) prompt.unshift({ role: "user", content: quoteData(QUOTED_SOURCES.resumeBrief, brief) });
    // The status block sits just before the person's newest message, as quoted data.
    if (status) prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: quoteData("this conversation's tasks", status) });
    // T2.6: so do the notes that answer it. Quoted, so a note's text is never an instruction.
    reply.sources = await notesFor(reply, messages);
    if (reply.sources) prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: quoteData(QUOTED_SOURCES.brainNote, sourcesBlock(reply.sources)) });
    // Project Settings: the person's own instructions for this project come right after Chat's rules.
    const instructions = reply.projectId ? await store.projectInstructions(reply.ownerSub, reply.projectId).catch(() => null) : null;
    const head: ChatMessage[] = instructions ? [RULES, { role: "system", content: projectInstructionsText(instructions) }] : [RULES];
    const expert = reply.chat ? null : threads ? await threads.ruleFor(reply.ownerSub, reply.session.expert).catch(() => null) : expertRule(reply.session.expert);
    if (expert) head.push({ role: "system", content: expert });
    if (reply.chat) {
      head.push({ role: "system", content: PROJECT_CHAT_RULE });
      const about = await threads!.about(reply.ownerSub, reply.chat).catch(() => null);
      if (about) prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: quoteData("this project's repos and threads", about) });
      const goals = await threads!.goals.about(reply.sessionId).catch(() => null);
      if (goals) {
        head.push({ role: "system", content: GOALS_RULE });
        prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: quoteData("goals this project shares with others", goals) });
      }
      const factories = await threads!.factories.about(reply.ownerSub, reply.chat).catch(() => null);
      if (factories) {
        head.push({ role: "system", content: FACTORIES_RULE });
        prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: quoteData("this project's factories", factories) });
      }
    }
    // A thread's expert opens the person's skills as it needs them. A project's chat adds an expert from them.
    // One it opens shows in the chat, where the person can take it out.
    const opened: Opened = async ({ name, from }) => {
      if (from) {
        if (reply.session.integrations?.some((it) => it.id === from.id && !it.out)) return;
        const items = await store.usedIntegrations(reply.ownerSub, reply.sessionId, [{ ...from, kinds: ["skill"], out: false }]);
        if (items) emit(reply, { type: "integrations", items });
      } else {
        const items = await store.foundSkill(reply.ownerSub, reply.sessionId, name);
        if (items) emit(reply, { type: "added", items });
      }
    };
    const kit = reply.telling || reply.check ? null : await threads?.skills?.kit(reply.ownerSub, reply.identity, reply.session, opened).catch(() => null);
    if (kit) {
      head.push({ role: "system", content: kit.rule });
      if (kit.text) prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: kit.text });
      reply.tools = [...reply.tools, ...kit.tools];
      reply.rounds = MAX_APP_ROUNDS;
    }
    // An integration the person's newest words fit: its skills, and a tool for the files they point to. A choice they
    // pressed isn't a new request, so the one it was about still counts.
    const [newest, earlier] = reply.telling || reply.check ? [] : messages.filter((m) => m.role === "user" && m.status === "complete" && m.answered?.how !== "chose").slice(-2).reverse();
    const found = fits && newest && reply.identity ? await fits(reply.identity, reply.session, newest, earlier ?? null).catch(() => null) : null;
    reply.nearMiss = found?.ask ?? null;
    const fit = found?.fit;
    if (fit) {
      head.push({ role: "system", content: fit.rule });
      prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: fit.skills });
      reply.tools = [...reply.tools, ...fit.tools];
      reply.rounds = MAX_APP_ROUNDS;
      const items = await store.usedIntegrations(reply.ownerSub, reply.sessionId, fit.used).catch(() => null);
      if (items) emit(reply, { type: "integrations", items });
    }
    const others = threads && reply.projectId ? await threads.between.about(reply.ownerSub, reply.session).catch(() => null) : null;
    if (others) {
      head.push({ role: "system", content: PROJECTS_RULE });
      prompt.splice(Math.max(0, prompt.length - 1), 0, { role: "user", content: quoteData("other projects", others) });
    }
    if (reply.forAsks.length) head.push({ role: "system", content: ASKED_RULE });
    // Last, so it's what this reply is about. Quoted, so what a thread or another project said is never an instruction.
    if (reply.telling?.reports.length) {
      head.push({ role: "system", content: REPORT_RULE });
      prompt.push({ role: "user", content: reportsText(reply.telling.reports) });
      const again = await threads!.factories.toOffer(reply.ownerSub, reply.sessionId).catch(() => null);
      if (again) {
        prompt.splice(prompt.length - 1, 0, { role: "user", content: quoteData("made the same way", again) });
        // Last of all: before the reports, a small model tells what came back and stops there.
        prompt.push({ role: "system", content: SAME_WAY_RULE });
      }
    }
    if (reply.telling?.answers.length) {
      head.push({ role: "system", content: ANSWER_RULE });
      prompt.push({ role: "user", content: answersText(reply.telling.answers) });
    }
    const first = reply.telling && firstJobRule(reply.telling.reports);
    if (first) prompt.push({ role: "system", content: first });
    if (reply.check) prompt.push({ role: "user", content: checkText(reply.check.words) });
    // A chip above the box began this chat: how to help the person begin.
    const starting = starterRule(messages);
    if (starting) head.push({ role: "system", content: starting });
    // Continue: the cut-off words go back in as the model's own, with the rule to carry on after them.
    const resumed: ChatMessage[] = reply.resumeFrom ? [{ role: "assistant", content: reply.resumeFrom }, { role: "system", content: CONTINUE_RULE }] : [];
    return [...head, ...prompt, ...resumed];
  }

  async function run(reply: Running, history: ChatMessage[], asked: Message[]) {
    // Continue keeps what was written: the saved message holds all of it, and the reader sees it at once.
    let content = reply.resumeFrom ?? "";
    if (content) emit(reply, { type: "token", text: content });
    let usage: Usage | null = null;
    let route: { model: string; routing: string } | null = null;
    /** Calls the app draws from, kept on the message (the ask form). */
    const kept: { id: string; name: string; arguments: string }[] = [];
    /** The threads tied to the message: those it's about, then those it started. */
    const linked: ThreadLink[] = reply.telling ? linksOf(reply.telling.reports) : [];
    const link = (thread: ThreadLink) => void (linked.some((it) => it.id === thread.id && it.way === thread.way) || linked.push(thread));

    const save = async (status: Message["status"]) => {
      const saved = await saveMessage(status);
      if (saved && reply.nearMiss) await reply.nearMiss.shown().catch((err) => console.error(`noting an integration question failed: ${err instanceof Error ? err.name : "unknown"}`));
      await dropDraft(reply);
      return saved;
    };
    const saveMessage = (status: Message["status"]) => {
      const near = reply.nearMiss && { id: randomUUID(), name: NEAR_MISS_CALL, arguments: JSON.stringify(reply.nearMiss.near) };
      const toolCalls = near ? [...kept, near] : kept;
      return store.append(reply.ownerSub, reply.sessionId, {
        role: "assistant",
        content,
        status,
        alias: reply.alias,
        model: route?.model ?? null,
        routing: route?.routing ?? null,
        toolCalls: toolCalls.length ? toolCalls : null,
        threads: linked.length ? linked : null,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        // Local models report no cost because they have none.
        costUsd: usage ? (usage.costUsd ?? 0).toFixed(6) : null,
        sources: reply.sources,
      });
    };

    // Usage adds up over the rounds of one reply.
    const add = (more: Usage) => {
      const sum = (a: number | null | undefined, b: number | null) => (a === null || a === undefined ? b : b === null ? a : a + b);
      usage = { inputTokens: sum(usage?.inputTokens, more.inputTokens), outputTokens: sum(usage?.outputTokens, more.outputTokens), costUsd: sum(usage?.costUsd, more.costUsd) };
    };
    let tools = reply.tools;
    let rounds = reply.rounds;
    let box: Toolbox = createToolbox([], "", new Set());
    let abilities: ChatTool[] = [];
    let last: ChatTool[] = [];
    const think = async (messages: ChatMessage[], signal: AbortSignal) => {
      const quiet = tools.filter((it) => it.quiet);
      // Its own, so what one of them looks for isn't handed to the rest.
      const its = createToolbox(abilities.filter((it) => !it.ask && !it.askFor), messages.at(-1)?.content ?? "", new Set());
      let turns = messages;
      let text = "";
      for (let round = 0; ; round++) {
        const offered = round < MAX_APP_ROUNDS ? [...quiet, ...its.now()] : [];
        const stream = await within(reply).stream(reply.alias, turns, signal, { localOnly: reply.localOnly, ...(offered.length ? { tools: plain(offered) } : {}) });
        let said = "";
        let calls: ModelToolCall[] = [];
        for await (const chunk of stream.chunks) {
          if ("text" in chunk) said += chunk.text;
          else if ("usage" in chunk) add(chunk.usage);
          else if (offered.length) calls = chunk.toolCalls;
        }
        // Its last words are the finished piece. What it said while looking things up isn't part of it.
        text = said.trim() ? said : text;
        if (!calls.length) return text;
        turns = [...turns, { role: "assistant", content: said, toolCalls: calls }];
        for (const call of calls) {
          const tool = quiet.find((it) => it.name === call.name) ?? offered.find((it) => it.name === call.name) ?? its.get(call.name);
          const content = tool ? await tool.run(call.arguments, { ownerSub: reply.ownerSub, sessionId: reply.sessionId, identity: reply.identity, signal }) : JSON.stringify({ error: `There's no tool called ${call.name}.` });
          turns.push({ role: "tool", toolCallId: call.id, content });
        }
      }
    };

    try {
      // Read now, not when the server started: the person may have just added one.
      const session = appTools ? await store.get(reply.ownerSub, reply.sessionId) : null;
      const more = session ? await appTools!(reply.ownerSub, session, reply.identity !== null, reply.identity).catch(() => []) : [];
      if (more.length) {
        abilities = more.filter((it) => it.of);
        const used = toolsUsed.get(reply.sessionId) ?? new Set();
        toolsUsed.set(reply.sessionId, used);
        box = createToolbox(abilities, asked.filter((it) => it.role === "user").at(-1)?.content ?? "", used);
        // Asking the person comes last, after what it can do by itself.
        tools = [...tools, ...more.filter((it) => !it.of && !it.ends)];
        last = more.filter((it) => !it.of && it.ends);
        // Only asking for an app takes no more rounds than usual.
        if (more.some((it) => !it.ends)) rounds = MAX_APP_ROUNDS;
      }
      for (let round = 0; ; round++) {
        const offered = round < rounds ? [...tools, ...box.now(), ...last] : [];
        const options = { localOnly: reply.localOnly, ...(offered.length ? { tools: plain(offered) } : {}) };
        let stream;
        emit(reply, { type: "phase", phase: "model" });
        try {
          stream = await within(reply).stream(reply.alias, history, reply.abort.signal, options);
        } catch (err) {
          // One that can't take tools was told of them in words (written-tools.ts). Refused that too, it still answers, without them.
          if (!(offered.length && err instanceof GatewayError && err.code === "gateway_error")) throw err;
          tools = last = [];
          box = createToolbox([], "", new Set());
          history = history.filter((it) => it.role !== "tool" && !(it.role === "assistant" && it.toolCalls));
          // It can't open a thread, so in a project's chat with a repo the agent takes the work on right here.
          if (reply.chat?.repo && !reply.telling && work?.takes(reply.chat)) {
            const started = await work.start(reply.ownerSub, reply.chat, asked, reply.alias);
            if ("work" in started) {
              reply.goesOn = true;
              return finish(reply, "done", { type: "done", message: null });
            }
          }
          emit(reply, { type: "phase", phase: "retrying", attempt: 2 });
          stream = await within(reply).stream(reply.alias, history, reply.abort.signal, { localOnly: reply.localOnly });
        }
        route = { model: stream.model, routing: stream.routing };
        emit(reply, { type: "routing", alias: reply.alias, model: stream.model, routing: stream.routing });
        let said = "";
        let calls: ModelToolCall[] = [];
        for await (const chunk of stream.chunks) {
          if ("text" in chunk) {
            said += chunk.text;
            content += chunk.text;
            emit(reply, { type: "token", text: chunk.text });
            saveDraft(reply, content, route);
          } else if ("usage" in chunk) {
            add(chunk.usage);
          } else if (offered.length) {
            calls = chunk.toolCalls;
          }
        }
        if (calls.length === 0) break;
        history = [...history, { role: "assistant", content: said, toolCalls: calls }];
        const before = kept.length;
        for (const call of calls) {
          const id = call.id || randomUUID();
          emit(reply, { type: "tool_call", call: { id, name: call.name, arguments: call.arguments } });
          const tool = offered.find((t) => t.name === call.name) ?? box.get(call.name);
          if (tool?.of) toolsUsed.get(reply.sessionId)?.add(tool.name);
          if (tool?.keepCall?.(call.arguments)) kept.push({ id, name: call.name, arguments: tool.keepAs?.(call.arguments) ?? call.arguments });
          const keep = (args: string) => {
            const its = kept.find((it) => it.id === id);
            if (!its) return;
            its.arguments = args;
            emit(reply, { type: "tool_call", call: { ...its } });
          };
          const drop = () => void kept.splice(0, kept.length, ...kept.filter((it) => it.id !== id));
          const ask = tool?.ask ?? (await tool?.askFor?.(call.arguments));
          const answer = ask ? await allowed(reply, id, ask) : "allowed";
          const refused = answer === "refused" ? "The person said no. Don't try it again unless they ask." : answer === "no_answer" ? "The person didn't answer, so it wasn't done." : null;
          const result = await tracer().run(`tool ${call.name}`, { "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": call.name, "gen_ai.tool.call.id": id, "warpcore.tool_known": Boolean(tool) }, () =>
            refused ? Promise.resolve(JSON.stringify({ done: false, reason: refused })) : tool ? tool.run(call.arguments, { ownerSub: reply.ownerSub, sessionId: reply.sessionId, identity: reply.identity, signal: reply.abort.signal, reply: { alias: reply.alias, link, think, keep, drop, forAsk: reply.forAsks[0] ?? null, telling: reply.telling?.reports.map((it) => it.threadId) } }) : Promise.resolve(JSON.stringify({ error: `There's no tool called ${call.name}.` })),
          );
          emit(reply, { type: "tool_result", toolCallId: id, content: result });
          history.push({ role: "tool", toolCallId: id, content: result });
        }
        if (kept.slice(before).some((call) => offered.some((it) => it.ends && it.name === call.name))) break;
        emit(reply, { type: "phase", phase: "next_step" });
        // Steered while the tool ran: the person's words go in now, before the next step, and into the chat.
        for (const item of await store.takeQueued(reply.sessionId, { steeredOnly: true }).catch(() => [])) {
          const said = await store.append(reply.ownerSub, reply.sessionId, queuedTurn(item));
          if (!said) continue;
          const asked = askIn(said);
          if (asked) {
            reply.forAsks.push(asked);
            await threads?.between.begun(reply.ownerSub, [asked]);
          }
          history.push({ role: "user", content: spoken(said) });
          emit(reply, { type: "queue", items: (await store.queue(reply.ownerSub, reply.sessionId)) ?? [], steered: said });
        }
        // The words after a tool call start a new paragraph.
        if (content && !content.endsWith("\n")) {
          content += "\n\n";
          emit(reply, { type: "token", text: "\n\n" });
        }
      }
      // Told nothing worth reading, the threads' own words do.
      if (reply.telling && !content.trim()) content = plainly(reply.telling);
      const message = await save("complete");
      reply.message = message;
      if (reply.telling) await heard(reply.telling);
      const spend = await gateway!.spend();
      emit(reply, {
        type: "cost",
        inputTokens: message?.inputTokens ?? null,
        outputTokens: message?.outputTokens ?? null,
        costUsd: message?.costUsd ?? null,
        spend,
      });
      // pi-desktop's queue: a reply that ended well hands the chat to the next waiting message.
      const next = await startNext(reply).catch((err) => {
        console.error(`starting the next queued message failed: ${err instanceof Error ? err.name : "unknown"}`);
        return null;
      });
      reply.goesOn = Boolean(next?.started);
      if (next) emit(reply, { type: "queue", items: next.items, next: next.started });
      finish(reply, "done", { type: "done", message });
      void nameIfUnnamed(reply);
      // Nothing to suggest while the queue already says what's next.
      if (message && content.trim() && !next && !reply.telling && !questionIn(message.toolCalls)) suggestAfter(reply, message);
    } catch (err) {
      try {
        if (reply.steppedAside) return finish(reply, "cancelled", { type: "done", message: null });
        if (reply.abort.signal.aborted) {
          // Stopped by the person, who doesn't want to hear it again.
          if (reply.telling) await heard(reply.telling);
          if (!content) stoppedEarly.add(reply.sessionId);
          finish(reply, "cancelled", { type: "done", message: content ? await save("cancelled") : null });
          return;
        }
        if (reply.telling) return await tellPlainly(reply);
        // A reply cut off mid-stream can't be resumed. The text so far is kept for the reader.
        const partial = content ? await save("interrupted") : null;
        let code: keyof typeof FAILURE_TEXT = err instanceof GatewayError ? (err.code === "unreachable" ? "models_unavailable" : err.code) : "gateway_error";
        // Over its cap, an alias whose own model is free only loses its paid fallbacks, and that
        // failure doesn't say why. A paused cap does.
        if (code === "gateway_error" && (await pausedFor(reply.alias))) code = "budget_exceeded";
        console.error(`reply failed: ${err instanceof Error ? err.name : "unknown"}`);
        // Said in its own words, under a code every copy of the app already knows.
        finish(reply, "failed", { type: "error", code: code === "offline" ? "models_unavailable" : code, message: FAILURE_TEXT[code], partial });
      } catch (saveErr) {
        console.error(`reply not saved: ${saveErr instanceof Error ? saveErr.name : "unknown"}`);
        finish(reply, "failed", { type: "error", code: "internal", message: FAILURE_TEXT.internal, partial: null });
      }
    }
  }

  const heard = async ({ reports, askIds, answers }: Told) => {
    await threads!.told(reports, askIds);
    await threads!.between.told(answers);
  };

  /** No model could say it, so the threads' own words go in as they are. */
  async function tellPlainly(reply: Running) {
    const told = reply.telling!;
    const message = await store.append(reply.ownerSub, reply.sessionId, { role: "assistant", content: plainly(told), alias: reply.alias, threads: linksOf(told.reports) });
    await heard(told);
    reply.message = message;
    finish(reply, "done", { type: "done", message });
  }

  /** A turn ended: the chat that asked this one for it hears how, and this one hears what waited for it. */
  async function afterReply(reply: Running) {
    const asking = reply.message?.toolCalls?.some((call) => call.name === ASK_FORM_TOOL) || Boolean(questionIn(reply.message?.toolCalls));
    const state = reply.state === "cancelled" ? "stopped" : reply.state === "failed" ? "failed" : asking ? "needs_you" : "done";
    const failure = [...reply.events].reverse().find((event) => event.type === "error");
    const words = reply.message?.content ?? (failure?.type === "error" ? failure.message : null);
    // One that stepped aside is said again, and one an agent took on isn't over.
    if (reply.chat && !reply.steppedAside && !(reply.goesOn && !reply.message)) await answered(reply.ownerSub, reply.forAsks, reply.telling?.reports ?? [], { state, words });
    if (reply.chat || reply.steppedAside) return void (await tell(reply.ownerSub, reply.sessionId));
    if (reply.goesOn) return;
    await over(reply.ownerSub, reply.sessionId, { state, words });
  }

  /** A turn on what other projects asked is over: it's their answer, unless it goes on or waits for the person. */
  async function answered(ownerSub: string, ids: string[], reports: Report[], how: Over) {
    const waits = new Set(reports.filter((it) => it.state === "needs_you").map((it) => it.forAsk));
    for (const id of new Set(ids)) await threads!.between.turnOver(ownerSub, [id], waits.has(id) ? { ...how, state: "needs_you" } : how);
  }

  async function over(ownerSub: string, threadId: string, how: Over) {
    if (how.state === "done") {
      // It isn't finished while another project owes it an answer.
      const { any, permit } = await threads!.between.waiting(threadId);
      if (permit) how = { ...how, state: "needs_you" };
      // An answer that came while it was busy: it goes on with that.
      if (await tell(ownerSub, threadId)) return;
      if (any && !permit) return;
    }
    for (const chatId of await threads!.over(ownerSub, threadId, how)) await tell(ownerSub, chatId);
  }

  /** Tells a project's chat what its threads came to, once nothing is being said there. Several at once when they wait. Whether it had anything to say. */
  async function tell(ownerSub: string, chatId: string): Promise<boolean> {
    if (!threads || telling.has(chatId) || activeBySession.has(chatId) || answering.has(chatId)) return false;
    telling.add(chatId);
    let after: (() => Promise<void>) | null = null;
    try {
      const untold: Told = { ...(await threads.untold(chatId)), answers: await threads.between.untold(chatId) };
      if (untold.reports.length + untold.answers.length === 0) return false;
      const known = gateway?.aliases().map((it) => it.alias) ?? [];
      const last = await store.lastAlias(chatId);
      const alias = last && known.includes(last) ? last : known[0];
      // A question is passed on in the thread's own words, so there's nothing for a model to put better.
      const onlyQuestions = untold.answers.length === 0 && untold.reports.every((it) => it.question);
      const started = alias && !onlyQuestions ? await self.start(ownerSub, chatId, alias, null, { telling: untold }) : null;
      if (started && ("reply" in started || ("refused" in started && started.refused === "conflict"))) return true;
      const words = plainly(untold);
      const said = await store.append(ownerSub, chatId, { role: "assistant", content: words, threads: linksOf(untold.reports) });
      await heard(untold);
      if (said) after = () => (untold.reports.length ? answered(ownerSub, untold.reports.flatMap((it) => it.forAsk ?? []), untold.reports, { state: "done", words }) : over(ownerSub, chatId, { state: "done", words }));
    } finally {
      telling.delete(chatId);
    }
    await (after as (() => Promise<void>) | null)?.();
    return true;
  }

  /** Skills the person approved are in the workspace: who they were for is added, and its project's chat goes on. */
  async function skillsCame() {
    for (const it of (await threads?.making?.arrived()) ?? []) await tell(it.ownerSub, it.chatId);
  }

  /** pi-desktop's suggested next steps: written after the reply, kept on its message, never sent by themselves. */
  function suggestAfter(reply: Running, message: Message) {
    const writing = (async () => {
      const turns = (await store.messages(reply.ownerSub, reply.sessionId, { after: Math.max(0, message.seq - 20) })) ?? [];
      const ask = [...turns].reverse().find((m) => m.role === "user" && m.status === "complete");
      if (!ask) return [];
      const steps = await writeNextSteps(within(reply), reply.alias, spoken(ask), message.content, reply.localOnly);
      if (steps.length) await store.setSuggestions(reply.sessionId, message.id, steps);
      return steps;
    })().catch(() => [] as string[]);
    nextStepsWriting.set(message.id, writing);
    void writing.finally(() => setTimeout(() => nextStepsWriting.delete(message.id), KEEP_FINISHED_MS).unref());
  }

  /** The next queued message, sent and answered. Null when the queue is empty. */
  async function startNext(reply: Running) {
    const [item] = await store.takeQueued(reply.sessionId);
    if (!item) return null;
    const message = await store.append(reply.ownerSub, reply.sessionId, queuedTurn(item));
    if (!message) return null;
    if (activeBySession.get(reply.sessionId) === reply) activeBySession.delete(reply.sessionId);
    const result = await self.start(reply.ownerSub, reply.sessionId, item.alias, reply.identity);
    const items = (await store.queue(reply.ownerSub, reply.sessionId)) ?? [];
    // Refused (the alias went away): the message is in the chat, unanswered, with Try again.
    return { items, started: "reply" in result ? { reply: result.reply, message } : null };
  }

  /** Sends the first queued message now, if nothing is answering this chat (it was queued just as a reply ended). */
  async function drainIdle(ownerSub: string, sessionId: string, identity: Identity | null) {
    if (activeBySession.has(sessionId)) return null;
    const [item] = await store.takeQueued(sessionId);
    if (!item) return null;
    const message = await store.append(ownerSub, sessionId, queuedTurn(item));
    if (!message) return null;
    const result = await self.start(ownerSub, sessionId, item.alias, identity);
    return "reply" in result ? { reply: result.reply, message } : null;
  }

  const find = (ownerSub: string, sessionId: string, replyId: string) => {
    const reply = replies.get(replyId);
    return reply && reply.ownerSub === ownerSub && reply.sessionId === sessionId ? reply : null;
  };

  const self = {
    available: () => gateway !== null,

    /** Nothing answering, and something queued: it goes now. */
    drainIdle,

    /** A reply's suggested next steps, waiting a little for ones still being written. `null` when it isn't the owner's. */
    async nextSteps(ownerSub: string, sessionId: string, messageId: string): Promise<string[] | null> {
      if (!(await store.get(ownerSub, sessionId))) return null;
      const writing = nextStepsWriting.get(messageId);
      if (writing) return Promise.race([writing, new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 12_000).unref())]);
      return store.suggestionsOf(sessionId, messageId);
    },

    /** pi-desktop's rewrite-my-prompt: the draft made clearer by the chosen alias, once. Null: no session or no rewrite. */
    async rewrite(ownerSub: string, sessionId: string, alias: string, draft: string): Promise<string | null | "not_local"> {
      const session = await store.get(ownerSub, sessionId);
      if (!session || !gateway) return null;
      const known = gateway.aliases().find((a) => a.alias === alias);
      if (!known) return null;
      if (session.partition === "work" && !staysHere(known)) return "not_local";
      const choice = await budgetFor(ownerSub, session, alias, "chats");
      // Its budget has stopped, and a tidier draft isn't worth asking about.
      if (choice && "paused" in choice) return null;
      return rewriteDraft(onlyAgents(gateway, choice), alias, draft, session.partition === "work");
    },

    /** What the chat's next reply would use. Null: it isn't the owner's. */
    async budget(ownerSub: string, sessionId: string, alias: string): Promise<ChatBudget | null> {
      const session = await store.get(ownerSub, sessionId);
      if (!session) return null;
      const choice = await budgetFor(ownerSub, session, alias, "chats");
      if (!choice) return { budget: null, paused: null, agents: [] };
      return "paused" in choice ? { budget: null, paused: choice.paused, agents: [] } : { budget: choice.budget, paused: null, agents: [] };
    },

    /** pi-desktop's context meter: how full the prompt is (an estimate), and what the last reply used. */
    async context(ownerSub: string, sessionId: string) {
      const session = await store.get(ownerSub, sessionId);
      if (!session) return null;
      const messages = (await store.messages(ownerSub, sessionId, { after: Math.max(0, session.lastSeq - CONTEXT_TURNS) })) ?? [];
      const summary = await store.latestSummary(sessionId).catch(() => null);
      const last = [...messages].reverse().find((m) => m.role === "assistant" && m.status === "complete");
      return {
        fill: Math.round(fullness(messages, summary) * 10_000) / 10_000,
        summarised: summary !== null,
        summariseAt: SUMMARISE_AFTER,
        turns: messages.filter((m) => m.status === "complete" && (m.role === "user" || m.role === "assistant")).length,
        last: last ? { inputTokens: last.inputTokens, outputTokens: last.outputTokens, costUsd: last.costUsd, model: last.model } : null,
      };
    },

    async start(ownerSub: string, sessionId: string, alias: string, identity: Identity | null = null, opts: { resume?: boolean; budgetId?: string; use?: BudgetUse; telling?: Running["telling"]; check?: Running["check"] } = {}): Promise<StartResult> {
      if (opts.telling || opts.check || !threads) return self.begin(ownerSub, sessionId, alias, identity, opts);
      answering.add(sessionId);
      try {
        // The person comes first: a chat telling them about its threads stops, and tells them after.
        const now = activeBySession.get(sessionId);
        if (now?.telling && now.ownerSub === ownerSub) {
          now.steppedAside = true;
          now.abort.abort();
          await now.settled;
        }
        return await self.begin(ownerSub, sessionId, alias, identity, opts);
      } finally {
        answering.delete(sessionId);
        if (!activeBySession.has(sessionId)) void tell(ownerSub, sessionId).catch(() => undefined);
      }
    },

    async begin(ownerSub: string, sessionId: string, alias: string, identity: Identity | null, opts: { resume?: boolean; budgetId?: string; use?: BudgetUse; telling?: Running["telling"]; check?: Running["check"] }): Promise<StartResult> {
      const known = gateway?.aliases().find((a) => a.alias === alias);
      if (!known) return { refused: "unknown_alias" };
      const session = await store.get(ownerSub, sessionId);
      if (!session) return { refused: "not_found" };
      // Turning off fallbacks isn't enough when this alias's first choice is a cloud account and nothing here can answer (dec-08).
      if (session.partition === "work" && !staysHere(known)) return { refused: "not_local" };
      const messages = await store.messages(ownerSub, sessionId, { after: Math.max(0, session.lastSeq - CONTEXT_TURNS) });
      // Partial replies don't count, so a reply that was cut off or stopped can simply be tried again.
      if (!opts.telling && !opts.check && messages?.filter((m) => m.status === "complete").at(-1)?.role !== "user") return { refused: "nothing_to_answer" };
      const chat = threads && session.kind === "project_chat" ? session : null;
      const told = opts.telling;
      const newest = messages?.at(-1);
      const ask = chat && !told && !opts.check ? await threads!.between.forTurn(sessionId, newest) : null;
      const forAsks = !chat ? [] : told ? [...new Set([...told.reports.flatMap((it) => it.forAsk ?? []), ...(await threads!.between.parentsOf(told.answers.map((it) => it.askId)))])] : opts.check ? [opts.check.id] : ask ? [ask] : [];
      // Work begun in a project's chat before it had threads is finished there.
      const inWork = session.repo !== null && !opts.telling && !opts.check && work?.takes(session) === true && (!chat || (await work.under(sessionId)));
      // Nothing awaits between this check and registering the reply, so two devices can't both start.
      if (activeBySession.has(sessionId)) return { refused: "conflict" };
      // A chat about a repo: an agent does what's asked, in a copy of it, and answers here when it stops.
      let workPaused = false;
      if (inWork) {
        const started = await work!.start(ownerSub, session, messages!, alias, opts.budgetId ?? null);
        if (!("refused" in started) || started.refused !== "budget_paused") return started;
        // It says so as a reply does, and the person picks what to go on with the same way.
        if (activeBySession.has(sessionId)) return { refused: "conflict" };
        workPaused = true;
      }
      // Continue: only a reply that was cut off or stopped, after the person's newest message, has words to carry on.
      const last = messages!.at(-1);
      const resumeFrom = opts.resume && last?.role === "assistant" && last.status !== "complete" && last.content.trim() ? last.content : null;

      let settle = () => {};
      const settled = new Promise<void>((resolve) => (settle = resolve));
      const reply: Running = {
        settled,
        settle,
        id: randomUUID(),
        sessionId,
        alias,
        state: "running",
        ownerSub,
        identity: identity?.sub === ownerSub ? identity : null,
        projectId: session.projectId,
        sources: null,
        localOnly: session.partition === "work",
        only: null,
        tools: chatTools.filter((tool) => tool.allowed?.(session) ?? true),
        rounds: MAX_TOOL_ROUNDS,
        nearMiss: null,
        session,
        chat,
        forAsks,
        telling: opts.telling ?? null,
        check: opts.check ?? null,
        steppedAside: false,
        message: null,
        goesOn: false,
        resumeFrom,
        events: [{ type: "phase", phase: "starting" }],
        drafts: Promise.resolve(),
        draftedAt: 0,
        waiting: new Set(),
        asks: new Map(),
        abort: new AbortController(),
      };
      replies.set(reply.id, reply);
      activeBySession.set(sessionId, reply);
      if (forAsks.length) await threads!.between.begun(ownerSub, forAsks);
      stoppedEarly.delete(sessionId);
      // Pick 1: one trace per reply, its model and tool calls inside. Names and counts only.
      const t = tracer();
      const span = t.start("reply", {
        "session.id": sessionId,
        "warpcore.reply_id": reply.id,
        "gen_ai.request.model": alias,
        "warpcore.tools_offered": reply.tools.length,
        "warpcore.continued": resumeFrom !== null,
      });
      void t
        .within(span, async () => {
          // Telling needn't cost what the person's budget has run out of.
          const paused = () => (reply.telling ? tellPlainly(reply) : finish(reply, "failed", { type: "error", code: "budget_paused", message: FAILURE_TEXT.budget_paused, partial: null }));
          if (workPaused) return finish(reply, "failed", { type: "error", code: "budget_paused", message: FAILURE_TEXT.budget_paused, partial: null });
          const choice = await budgetFor(ownerSub, session, alias, opts.use ?? "chats", opts.budgetId).catch((err: unknown) => {
            console.error(`choosing a budget failed: ${err instanceof Error ? err.name : "unknown"}`);
            // Going on without one could spend what the person meant to keep.
            return "failed" as const;
          });
          if (choice === "failed") return finish(reply, "failed", { type: "error", code: "internal", message: FAILURE_TEXT.internal, partial: null });
          if (choice && "paused" in choice) return paused();
          reply.only = choice;
          await run(reply, await prepare(reply, messages!), messages!);
        })
        // Whatever happened, the reply is a message now, or nothing: no draft stays to be recovered twice.
        .finally(() => dropDraft(reply))
        .finally(() => {
          const failed = [...reply.events].reverse().find((event) => event.type === "error");
          span.set({ "warpcore.state": reply.state, "warpcore.sources": reply.sources?.length ?? 0 });
          span.end(reply.state === "failed" ? (failed?.type === "error" ? failed.code : "failed") : undefined);
        });
      return { reply: publicReply(reply) };
    },

    active(ownerSub: string, sessionId: string): Reply | null {
      const reply = activeBySession.get(sessionId);
      return reply?.ownerSub === ownerSub ? publicReply(reply) : null;
    },

    /** What the database can't know: whether a reply is under way, or the person stopped it themselves. */
    withState(ownerSub: string, session: Session): Session {
      if (activeBySession.get(session.id)?.ownerSub === ownerSub) return { ...session, replyState: "running" };
      return stoppedEarly.has(session.id) ? { ...session, replyState: null } : session;
    },

    /** At start-up: what threads came to while nobody could be told. */
    /**
     * Asks another project went silent on (coordination canvas, "No answer"): what may be stuck is let go once, and
     * failing that its chat is asked how it stands. Still silent after that, the chat that asked hears so.
     */
    async checkAsks(): Promise<void> {
      await skillsCame().catch((error: unknown) => console.error(`looking for new skills failed: ${error instanceof Error ? error.name : "unknown"}`));
      for (const ask of (await threads?.between.silent()) ?? []) {
        if (activeBySession.has(ask.chatId) || answering.has(ask.chatId) || telling.has(ask.chatId)) continue;
        if (ask.checked) {
          await threads!.between.giveUp(ask.ownerSub, ask.id);
          continue;
        }
        await threads!.between.checked(ask.id);
        if ((await tell(ask.ownerSub, ask.chatId)) || (await drainIdle(ask.ownerSub, ask.chatId, null))) continue;
        const known = gateway?.aliases().map((it) => it.alias) ?? [];
        const last = await store.lastAlias(ask.chatId);
        const alias = last && known.includes(last) ? last : known[0];
        if (alias) await self.start(ask.ownerSub, ask.chatId, alias, null, { check: { id: ask.id, words: ask.words } });
      }
    },

    async catchUp(): Promise<void> {
      if (!threads) return;
      const chats = await threads.recover();
      const { tell: asked, drain } = await threads.between.recover();
      await threads.goals.recover();
      await threads.factories.recover();
      for (const { ownerSub, chatId } of [...chats, ...asked]) await tell(ownerSub, chatId);
      for (const { ownerSub, chatId } of drain) await drainIdle(ownerSub, chatId, null);
    },

    /** The person's answer to the question a chat waits on, from wherever they saw it, and the reply that goes on from it. */
    async answer(ownerSub: string, sessionId: string, given: AnswerQuestionRequest, identity: Identity | null): Promise<{ message: Message; started: StartResult | null } | null | "gone"> {
      const known = gateway?.aliases().map((it) => it.alias) ?? [];
      const last = await store.lastAlias(sessionId);
      const alias = last && known.includes(last) ? last : (known[0] ?? null);
      const message = await store.answer(ownerSub, sessionId, given, alias);
      if (message === null || message === "gone") return message;
      // "Make them" is work for a thread, which code starts and says so itself.
      if (alias && (await threads?.making?.answered(ownerSub, sessionId, given, alias, identity))) return { message, started: null };
      return { message, started: alias ? await self.start(ownerSub, sessionId, alias, identity) : null };
    },

    /** Stops whatever's answering a conversation that's about to be deleted. */
    abandon(ownerSub: string, sessionId: string) {
      const reply = activeBySession.get(sessionId);
      if (reply?.ownerSub === ownerSub) reply.abort.abort();
      stoppedEarly.delete(sessionId);
    },

    /**
     * Stops whatever's answering the conversation, and waits until what it had to save is saved, so
     * nothing it writes can land after what's about to change.
     */
    async stopAndWait(ownerSub: string, sessionId: string): Promise<void> {
      const reply = activeBySession.get(sessionId);
      if (reply?.ownerSub !== ownerSub) return;
      reply.abort.abort();
      await reply.settled;
    },

    cancel(ownerSub: string, sessionId: string, replyId: string): Reply | null {
      const reply = find(ownerSub, sessionId, replyId);
      if (!reply) return null;
      if (reply.state === "running") reply.abort.abort();
      return publicReply(reply);
    },

    /** The person's answer to a tool call that waits for them. False when nothing waits under that id. */
    answerAsk(ownerSub: string, sessionId: string, replyId: string, toolCallId: string, allow: boolean): boolean {
      const waits = find(ownerSub, sessionId, replyId)?.asks.get(toolCallId);
      waits?.(allow);
      return waits !== undefined;
    },

    /** The reply's events after `after`, how to wait for more, and whether more can come. */
    follow(ownerSub: string, sessionId: string, replyId: string) {
      const reply = find(ownerSub, sessionId, replyId);
      if (!reply) return null;
      return {
        eventsAfter: (after: number) => reply.events.slice(after),
        finished: () => reply.state !== "running",
        /** Resolves on the next event, or after `ms`, or as soon as `stop` is called. */
        waitForChange(ms: number) {
          let stop = () => {};
          const changed = new Promise<void>((resolve) => {
            const timer = setTimeout(done, ms);
            function done() {
              clearTimeout(timer);
              reply!.waiting.delete(done);
              resolve();
            }
            reply!.waiting.add(done);
            stop = done;
          });
          return { changed, stop };
        },
      };
    },
  };
  threads?.startWith({
    start: async (ownerSub, threadId, alias, identity) => {
      const result = await self.start(ownerSub, threadId, alias, identity);
      if (!("refused" in result)) return null;
      return result.refused === "work_unavailable" ? result.message : result.refused === "not_local" ? "Nothing on this computer can answer it." : "It couldn't start.";
    },
    busy: (ownerSub, threadId) => activeBySession.get(threadId)?.ownerSub === ownerSub,
    knows: (alias) => gateway?.aliases().some((it) => it.alias === alias) ?? false,
    drain: (ownerSub, chatId) => void drainIdle(ownerSub, chatId, null).catch(() => undefined),
    stop: async (ownerSub, askId, threadIds) => {
      for (const reply of [...activeBySession.values()]) if (reply.ownerSub === ownerSub && ((askId !== null && reply.forAsks.includes(askId)) || threadIds.includes(reply.sessionId))) reply.abort.abort();
      for (const id of threadIds) await work?.stop(id);
    },
  }, (ownerSub, chatId) => void tell(ownerSub, chatId).catch((err: unknown) => console.error(`telling a chat of an answer failed: ${err instanceof Error ? err.name : "unknown"}`)));
  if (threads)
    work?.whenOver(async (ownerSub, chatId, how) => {
      // Work an agent did in a project's own chat may be what another project asked for.
      await answered(ownerSub, await threads.between.workingIn(chatId), [], how);
      await over(ownerSub, chatId, how);
    });
  return self;
}

export type Replies = ReturnType<typeof createReplies>;
