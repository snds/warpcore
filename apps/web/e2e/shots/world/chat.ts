import { AliasesResponse, Message, Reply, SearchResult, Session, TaskView } from "@warpcore/contracts";
import { ago, answer, DAY, HOUR, id, MINUTE, withWork, type Area } from "./kit";

/**
 * Chat's part of the stand-in: the conversations, their messages, the aliases, and searching them. The sample
 * content follows the 2026-11 designs, so a picture can be read against its frame. Checked against
 * @warpcore/contracts as it loads.
 */

export const SESSION = {
  opaque: id(1, 1),
  drift: id(1, 2),
  popover: id(1, 3),
  vale: id(1, 4),
  audit: id(1, 5),
  review: id(1, 6),
  plan: id(1, 7),
  page: id(1, 8),
  tides: id(1, 9),
  /** A chat the server doesn't have: an old link, or one deleted on another device. */
  gone: id(1, 99),
};

const ALIASES = AliasesResponse.parse({
  aliases: [
    { alias: "general", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted: ["openrouter/qwen/qwen3.6-35b-a3b"] },
    { alias: "coding", description: "Harder coding problems", model: "ollama_chat/qwen3-coder:30b", fallback: "anthropic/claude-sonnet-5-5" },
    { alias: "strongest", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
  ],
});

/** A fourth alias, so a new chat has five choices and its model chip opens the picker (Warpcore U-08). */
export const FIVE_CHOICES = AliasesResponse.parse({
  aliases: [...ALIASES.aliases, { alias: "vision", description: "Pictures and screenshots", model: "ollama_chat/qwen3-vl:32b", fallback: "anthropic/claude-haiku-5-5" }],
});

/** No model connected yet (Warpcore U-26). */
export const NO_MODELS = AliasesResponse.parse({ aliases: [] });

const session = (sessionId: string, title: string, updated: number, fields: Partial<Session> = {}) =>
  Session.parse({ id: sessionId, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: ago(updated + 20 * MINUTE), updatedAt: ago(updated), ...fields });

/** Newest first, as the server lists them. */
export const SESSIONS = [
  session(SESSION.opaque, "OPAQUE login", 21 * MINUTE, { projectTag: "lockdown", lastSeq: 6, needsYou: true }),
  session(SESSION.drift, "Baseline drift check", 46 * MINUTE, { projectTag: "unicron" }),
  session(SESSION.popover, "Promote Popover", 166 * MINUTE, { projectTag: "unicron", needsYou: true }),
  session(SESSION.vale, "Vale decisions index", 5 * HOUR, { projectTag: "vale" }),
  session(SESSION.review, "Quarterly review notes", 20 * HOUR, { partition: "work" }),
  session(SESSION.audit, "Nightly dependency audit", 35 * HOUR, { projectTag: "warpcore" }),
  session(SESSION.page, "Login flow, as a page", 2 * DAY, { projectTag: "lockdown" }),
  session(SESSION.plan, "Where the plan lives", 3 * DAY, { projectTag: "warpcore", pinnedAt: ago(3 * DAY) }),
  session(SESSION.tides, "How do tides work?", 12 * DAY),
];

/** A conversation's title, as the server puts it beside a task or a doc. */
export const titleOf = (sessions: Session[], sessionId: string | null) => sessions.find((s) => s.id === sessionId)?.title ?? null;

/** A minute apart, the last one landing when its conversation was last updated. */
const sentAt = (sessionId: string, seq: number) => {
  const { updatedAt, lastSeq } = SESSIONS.find((s) => s.id === sessionId)!;
  return new Date(Date.parse(updatedAt) - (lastSeq - seq) * MINUTE).toISOString();
};

const message = (sessionId: string, seq: number, role: "user" | "assistant", content: string, fields: Partial<Message> = {}) =>
  Message.parse({
    id: id(3, Number(sessionId.slice(-2)) * 100 + seq),
    sessionId,
    seq,
    role,
    content,
    status: "complete",
    toolCalls: null,
    toolCallId: null,
    alias: role === "assistant" ? "general" : null,
    model: null,
    routing: null,
    inputTokens: null,
    outputTokens: null,
    costUsd: null,
    createdAt: sentAt(sessionId, seq),
    ...fields,
  });

const LOCAL = { model: "ollama_chat/qwen3.6:35b", routing: "primary", costUsd: "0.000000" } as const;

const OPAQUE_PLAN = `Yes. OPAQUE keeps the password on the device: the server stores an envelope it can't open, and both sides end up with the same session key.

A move that locks nobody out has three parts:

1. **Add OPAQUE beside the old login.** New routes, the same session cookie.
2. **Re-enrol on the next sign-in.** The old login proves the password once, then the SDK registers an envelope.
3. **Retire the old route** once every active account has an envelope.

The server's half of step 1 is small:

\`\`\`ts
export async function loginStart(email: string, request: Uint8Array) {
  const record = await envelopes.find(email);
  · The same answer for an unknown account, so the reply doesn't say who has one.
  return opaque.startLogin(serverSetup, record ?? fakeRecord(email), request);
}
\`\`\`

| | Old login | OPAQUE |
|---|---|---|
| Password leaves the device | As a hash | Never |
| Server can test guesses offline | Yes | No |`;

const OPAQUE_TASK = `Started as a task: **Migrate vault login to OPAQUE**. Its plan is in the panel, and nothing merges until you've reviewed the changes.

Two things it won't do on its own:

- Remove \`server/auth/login.ts\`. The old route stays until the last account has an envelope.
- Change the session cookie. Both logins issue the same one.`;

/** A page for the artifact frame, drawn with the app's own tokens as the frame hands them over. */
const LOGIN_FLOW_PAGE = `<title>Login flow</title>
<main style="font-family: var(--font-sans); color: var(--foreground); background: var(--background)">
<h1>Login flow</h1>
<ol>
<li><code>loginStart(msg1)</code> SDK to auth service</li>
<li>Look up the envelope: auth service to vault database</li>
<li><code>msg2</code> Auth service to SDK</li>
<li><code>loginFinish(msg3)</code> SDK to auth service</li>
<li>Session cookie: auth service to SDK</li>
</ol>
<p>The password never leaves the SDK.</p>
</main>`;

const MESSAGES: Record<string, Message[]> = {
  [SESSION.opaque]: [
    message(SESSION.opaque, 1, "user", "The vault login still sends a password hash to the server. Can we move it to OPAQUE without locking anyone out?", { alias: "coding" }),
    message(SESSION.opaque, 2, "assistant", OPAQUE_PLAN, { alias: "coding", model: "ollama_chat/qwen3-coder:30b", routing: "primary", inputTokens: 1840, outputTokens: 412, costUsd: "0.000000" }),
    message(SESSION.opaque, 3, "user", "Do it as a task. Keep the old login until every account has re-enrolled.", { alias: "strongest" }),
    message(SESSION.opaque, 4, "assistant", OPAQUE_TASK, { alias: "strongest", model: "anthropic/claude-opus-5-5", routing: "primary", inputTokens: 2950, outputTokens: 268, costUsd: "0.184200" }),
    message(SESSION.opaque, 5, "user", "What about accounts that never sign in again?", { alias: "coding" }),
    message(
      SESSION.opaque,
      6,
      "assistant",
      "They keep the old record and can't use the new route. After a cut-off you choose, their next sign-in goes through a reset by email, which enrols them. `docs/rollback.md` has the steps if the cut-off has to move.",
      { alias: "coding", model: "anthropic/claude-sonnet-5-5", routing: "fallback", inputTokens: 3410, outputTokens: 96, costUsd: "0.011700" },
    ),
  ],
  [SESSION.drift]: [
    message(SESSION.drift, 1, "user", "The visual baselines drift a little on every run. Add a check that says when one has moved too far."),
    message(SESSION.drift, 2, "assistant", "I'll compare each new baseline with the last accepted one and fail past a threshold per theme. Started as a task.", LOCAL),
  ],
  [SESSION.popover]: [
    message(SESSION.popover, 1, "user", "Popover is used in three apps now. Promote it into the core set."),
    message(SESSION.popover, 2, "assistant", "It needs an accessibility test before it can move. The task will ask before it adds a dependency.", LOCAL),
  ],
  [SESSION.vale]: [
    message(SESSION.vale, 1, "user", "Vale's decisions are scattered across notes. Build one index of them."),
    message(SESSION.vale, 2, "assistant", "I've queued a task to index them by date and by topic. It starts when the running one ends.", LOCAL),
  ],
  [SESSION.review]: [
    message(SESSION.review, 1, "user", "Turn my notes from this quarter into five points for the review."),
    message(SESSION.review, 2, "assistant", "Here are five, each with the note it came from. This conversation stays on your desktop.", LOCAL),
  ],
  [SESSION.audit]: [
    message(SESSION.audit, 1, "user", "Run the dependency audit every night and open a pull request with what's safe to update."),
    message(SESSION.audit, 2, "assistant", "Last night's run stopped at its spend cap while resolving updates. Nothing was changed.", LOCAL),
  ],
  [SESSION.page]: [
    message(SESSION.page, 1, "user", "Show me the login flow as a page."),
    message(SESSION.page, 2, "assistant", `Here's the flow, step by step.\n\n\`\`\`html\n${LOGIN_FLOW_PAGE}\n\`\`\``, LOCAL),
  ],
  [SESSION.plan]: [
    message(SESSION.plan, 1, "user", "Where should the plan for the OPAQUE move live?"),
    message(SESSION.plan, 2, "assistant", "In a canvas, so a model can read and edit it with you. I've started one called The plan.", LOCAL),
  ],
  [SESSION.tides]: [
    message(SESSION.tides, 1, "user", "How do tides work?"),
    message(SESSION.tides, 2, "assistant", "The moon pulls the ocean towards it, and the earth turns under the bulge. Most coasts see two high tides a day.", LOCAL),
  ],
};

/**
 * A task running in the OPAQUE chat, for the chat workspace's pictures (chat workspace 01): the full test suite, in
 * the background, made between two of the chat's messages. Laid over the tasks' world by the scenes that want it;
 * the tasks' own world is lane A's.
 */
export const RUNNING_HERE = withWork(TaskView.parse({
  id: id(2, 21),
  sessionId: SESSION.opaque,
  sessionTitle: "OPAQUE login",
  title: "Run the full test suite",
  instructions: "Run the full test suite\n- install\n- run the unit tests\n- run the browser tests",
  plan: ["install", "run the unit tests", "run the browser tests"],
  state: "working",
  stopping: false,
  progress: { step: 2, of: 3 },
  stepsDone: 1,
  alias: "coding",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  spendCapUsd: 2,
  spentUsd: 0.21,
  repo: { remote: "https://github.com/snds/lockdown.git", baseRef: "main" },
  projectTag: "lockdown",
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: { state: "none", skills: [], files: [], tokens: 0, left: [] },
  elapsedMs: 2 * MINUTE + 14_000,
  createdAt: ago(23 * MINUTE + 30_000),
  updatedAt: ago(10_000),
}));

/**
 * The OPAQUE chat with one more question, still being answered (Warpcore U-07): the reply the server is writing,
 * and what its stream has said so far. The stream itself is the scene's (a stand-in answer is JSON).
 */
export const ASKED_NOW = message(SESSION.opaque, 7, "user", "Write the rollback steps as a checklist I can paste into the runbook.", { alias: "coding", createdAt: ago(MINUTE) });
export const WRITING = Reply.parse({ id: id(4, 71), sessionId: SESSION.opaque, alias: "coding", state: "running" });
export const WRITTEN_SO_FAR = "Here's the rollback, in the order to run it:\n\n1. **Turn the new route off** with the `opaque_login` flag. Sign-ins fall back to the old login at once.\n2. Keep the envelopes. Nothing reads them while the flag is off, and re-enrolment ";
export const WRITING_ROUTE = { type: "routing", alias: "coding", model: "ollama_chat/qwen3-coder:30b", routing: "primary" } as const;

/** A reply in the page chat being written, its page half there (Warpcore U-10). */
export const PAGE_WRITING = Reply.parse({ id: id(4, 72), sessionId: SESSION.page, alias: "coding", state: "running" });
export const PAGE_WRITTEN_SO_FAR = "Here's the same flow, with the session hold.\n\n```html\n<title>Login flow, with the hold</title>\n<main style=\"font-family: var(--font-sans)\">\n<h1>Login flow</h1>\n<ol>\n<li><code>loginStart(msg1)</code> SDK to auth service</li>\n<li>Look up the envelope";

/** The same chat, the newest question unanswered: no reply came, so the chat offers Try again. */
export const UNANSWERED = { [SESSION.opaque]: [...MESSAGES[SESSION.opaque]!, ASKED_NOW] };

/** A long chat, read from its newest 10: the ones before come from `?before=`. */
export const LONG_CHAT: Message[] = Array.from({ length: 10 }, (_, i) => {
  const seq = 41 + i;
  return seq % 2 ? message(SESSION.tides, seq, "user", `Question ${seq}: what does the moon do at neap tide, and why is the range smaller then?`, { createdAt: ago((60 - seq) * MINUTE) }) : message(SESSION.tides, seq, "assistant", `Answer ${seq}. At neap tide the sun and the moon pull at right angles, so their bulges partly cancel. The range between high and low water is at its smallest, about a third less than at spring tide. It comes twice a month, at the first and last quarter moons.`, { ...LOCAL, createdAt: ago((60 - seq) * MINUTE) });
});

/**
 * `chatSearchFails`: the search of chats answers with an error, for the picture of one failed section of Search.
 * `activeReplies`: a reply being written, by chat.
 */
export type ChatWorld = { aliases: AliasesResponse; sessions: Session[]; messages: Record<string, Message[]>; chatSearchFails?: boolean; activeReplies?: Record<string, Reply> };

export const holds = (text: string | null, q: string) => Boolean(text?.toLowerCase().includes(q.toLowerCase()));

function searchSessions(world: ChatWorld, q: string) {
  return world.sessions.flatMap((found) => {
    const line = world.messages[found.id]?.flatMap((m) => m.content.split("\n")).find((text) => holds(text, q)) ?? null;
    if (!holds(found.title, q) && !line) return [];
    return [SearchResult.parse({ session: found, snippet: holds(found.title, q) ? null : line!.slice(0, 160) })];
  });
}

export const chat: Area<ChatWorld> = {
  world: { aliases: ALIASES, sessions: SESSIONS, messages: MESSAGES },
  /** A first visit: signed in, models connected, nothing made yet. */
  empty: { sessions: [], messages: {} },
  handlers: {
    "GET /aliases": ({ world }) => world.aliases,
    "GET /sessions": ({ world, query }) => ({ sessions: query.get("archived") === "true" ? [] : world.sessions }),
    "GET /sessions/search": ({ world, query }) =>
      world.chatSearchFails ? answer(500, { error: { code: "internal", message: "The server couldn't do that." } }) : { results: searchSessions(world, query.get("q") ?? "") },
    "GET /sessions/:id": ({ world, params }) => {
      if (params.id === SESSION.gone) return answer(404, { error: { code: "not_found", message: "No such session." } });
      const match = world.sessions.find((s) => s.id === params.id);
      return match && { session: match };
    },
    "GET /sessions/:id/messages": ({ world, params }) => ({ messages: world.messages[params.id!] ?? [] }),
    "GET /sessions/:id/replies/active": ({ world, params }) => ({ reply: world.activeReplies?.[params.id!] ?? null }),
    // How full the conversation's prompt is: early in a chat, nothing summarised yet.
    "GET /sessions/:id/context": ({ world, params }) => ({
      context: { fill: 0.12, summarised: false, summariseAt: 0.8, turns: (world.messages[params.id!] ?? []).length, last: null },
    }),
    // No suggested next steps and nothing queued: the pictures show the conversation itself.
    "GET /sessions/:id/messages/:message/next-steps": () => ({ suggestions: [] }),
    "GET /sessions/:id/queue": () => ({ queue: [] }),
    // No comments on a chat's changes, and no goals shared between chats.
    "GET /sessions/:id/comments": () => ({ comments: [] }),
    "GET /goals": () => ({ goals: [] }),
  },
};
