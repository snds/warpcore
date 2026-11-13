import type { Page } from "@playwright/test";
import {
  AliasesResponse,
  Doc,
  HealthResponse,
  LibraryItem,
  MeResponse,
  Message,
  MonitorAttention,
  ProvidersResponse,
  SearchResult,
  Session,
  SourcesResponse,
  Spend,
  SpendCaps,
  TaskTraceEntry,
  TaskView,
  UpdateStatus,
} from "@warpcore/contracts";

/**
 * A stand-in for the API, for the pictures in screens.shots.ts: one small world that is the same on every run.
 * Where the browser tests already had a fake (the viewer, the aliases, providers, sources, a task's context), it's
 * that one. The rest follows the sample content of the 2026-11 designs, so a picture can be read against its frame.
 * Everything is checked against @warpcore/contracts as it loads, so it can't drift from what the server sends.
 * It only ever answers a browser in a test: none of it ships.
 */

/** Thursday afternoon, in UTC, for the page's clock too: "21m" and "Yesterday" then read the same on every run. */
export const NOW = Date.UTC(2026, 10, 12, 14, 26, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const id = (kind: 1 | 2 | 3 | 4 | 5, n: number) => `${String(kind).repeat(8)}-${String(kind).repeat(4)}-4${String(kind).repeat(3)}-8${String(kind).repeat(3)}-${String(n).padStart(12, "0")}`;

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
};
export const TASK = { opaque: id(2, 1), rollback: id(2, 2), drift: id(2, 3), popover: id(2, 4), index: id(2, 5), token: id(2, 6), audit: id(2, 7) };
export const DOC = { migration: id(4, 1), rollback: id(4, 2), thresholds: id(4, 3), plan: id(4, 4), reminder: id(4, 5), policy: id(4, 6) };

const ME = MeResponse.parse({ identity: { email: "viewer@example.com", sub: "u1" } });
const HEALTH = HealthResponse.parse({ status: "ok", service: "warpcore-api", version: "0.1.0" });

const ALIASES = AliasesResponse.parse({
  aliases: [
    { alias: "general", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted: ["openrouter/qwen/qwen3.6-35b-a3b"] },
    { alias: "coding", description: "Harder coding problems", model: "ollama_chat/qwen3-coder:30b", fallback: "anthropic/claude-sonnet-5-5" },
    { alias: "strongest", description: "The strongest model, billed per token", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
  ],
});

const SPEND = Spend.parse({
  todayUsd: 3.4,
  capUsd: 10,
  warning: false,
  state: "ok",
  aliases: [
    { alias: "general", todayUsd: 0, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 1.3, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 2.1, capUsd: 10, state: "ok" },
  ],
});
const CAPS = SpendCaps.parse({ dailyUsd: 10, taskUsd: 2 });

const PROVIDERS = ProvidersResponse.parse({
  providers: [
    {
      id: "openrouter",
      label: "OpenRouter",
      keysUrl: "https://openrouter.ai/keys",
      connected: true,
      plan: "free",
      plans: ["free", "paid"],
      signIn: "openrouter",
      aliases: [
        { alias: "general", model: "openrouter/qwen/qwen3.6-35b-a3b" },
        { alias: "coding", model: "openrouter/qwen/qwen3-coder-30b-a3b-instruct" },
      ],
    },
    { id: "deepinfra", label: "DeepInfra", keysUrl: "https://deepinfra.com/dash/api_keys", connected: false, aliases: [{ alias: "general", model: "deepinfra/Qwen/Qwen3.6-35B-A3B" }] },
  ],
  hidden: [],
  canEdit: true,
});

const SOURCES = SourcesResponse.parse({
  sources: [
    { id: id(5, 1), name: "Work GitLab", url: "https://gitlab.example.com/", projects: [], keyHeader: "PRIVATE-TOKEN", createdAt: ago(9 * DAY) },
    { id: id(5, 2), name: "Unicron releases", url: "https://github.com/snds/unicron/releases/", projects: ["unicron"], keyHeader: null, createdAt: ago(4 * DAY) },
  ],
  keysAllowed: true,
});

/** As an owner sees Settings → Updates. */
const UPDATES = UpdateStatus.parse({
  version: "0.1.0-main.20261112010203",
  enabled: true,
  off: null,
  autoCheck: true,
  state: "up_to_date",
  step: null,
  offered: null,
  byHand: false,
  error: null,
  checkedAt: ago(86 * MINUTE),
  link: "https://github.com/snds/releases/releases/tag/warpcore-main",
  install: null,
  canReload: false,
  blockers: [],
  history: [],
});

const ATTENTION = MonitorAttention.parse({ paused: [], flagged: [] });

const session = (sessionId: string, title: string, updated: number, fields: Partial<Session> = {}) =>
  Session.parse({ id: sessionId, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: ago(updated + 20 * MINUTE), updatedAt: ago(updated), ...fields });

/** Newest first, as the server lists them. */
const SESSIONS = [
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
  // The same answer for an unknown account, so the reply doesn't say who has one.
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
const LOGIN_FLOW_PAGE = `<main style="font-family: var(--font-sans); color: var(--foreground); background: var(--background)">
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

/** A doc, and a line of what's written in it, which is all a search here can match beyond the title. */
const doc = (docId: string, sessionId: string, title: string, kind: "canvas" | "note", updated: number, written: string) => ({
  doc: Doc.parse({ id: docId, sessionId, title, kind, createdAt: ago(updated + HOUR), updatedAt: ago(updated) }),
  written,
});

const DOCS = [
  doc(DOC.migration, SESSION.opaque, "OPAQUE login migration", "canvas", 46 * MINUTE, "The vault login sends a password hash to the server."),
  doc(DOC.rollback, SESSION.opaque, "Rollback steps", "note", 55 * MINUTE, "Turn the old route back on, then drop the OPAQUE envelopes table."),
  doc(DOC.thresholds, SESSION.drift, "Drift thresholds", "note", 2 * HOUR, "Two percent of pixels per theme before a baseline counts as moved."),
  doc(DOC.policy, SESSION.audit, "Review policy", "canvas", 30 * HOUR, "A person reviews every diff before it lands."),
  doc(DOC.plan, SESSION.plan, "The plan", "canvas", 3 * DAY, "Server first, then the SDK, then retire the old login."),
  doc(DOC.reminder, SESSION.tides, "A reminder", "note", 12 * DAY, "Check the tide table before the weekend."),
];

/** w6-01: what Synapse picked for a task, as the server shows it. */
const CONTEXT = {
  state: "attached",
  skills: ["readme", "voice"],
  files: [
    { path: "03-skills/readme/SKILL.md", tokens: 840 },
    { path: "02-shared-references/voice-and-tone.md", tokens: 2400 },
  ],
  tokens: 3240,
  left: [],
};

const titleOf = (sessionId: string) => SESSIONS.find((s) => s.id === sessionId)?.title ?? null;

const task = (taskId: string, sessionId: string, instructions: string, updated: number, fields: Partial<TaskView>) => {
  const [title = "", ...rest] = instructions.split("\n");
  return TaskView.parse({
    id: taskId,
    sessionId,
    sessionTitle: titleOf(sessionId),
    title,
    instructions,
    plan: rest.map((line) => line.replace(/^- /, "")),
    state: "planned",
    stopping: false,
    progress: null,
    stepsDone: 0,
    alias: "coding",
    spendCapUsd: 2,
    spentUsd: null,
    repo: { remote: "https://github.com/snds/lockdown.git", baseRef: "main" },
    projectTag: SESSIONS.find((s) => s.id === sessionId)?.projectTag ?? null,
    waiting: null,
    outcome: null,
    resolution: null,
    resultUrl: null,
    context: CONTEXT,
    elapsedMs: null,
    createdAt: ago(updated + 10 * MINUTE),
    updatedAt: ago(updated),
    ...fields,
  });
};

const OPAQUE_FILES = [
  { path: "server/auth/opaque.ts", change: "added" },
  { path: "server/auth/login.ts", change: "modified" },
  { path: "server/auth/routes.ts", change: "modified" },
  { path: "server/db/migrations/0042_opaque_envelopes.sql", change: "added" },
  { path: "sdk/src/sign-in.ts", change: "modified" },
  { path: "server/auth/opaque.test.ts", change: "added" },
] as const;

const TASKS = [
  task(TASK.opaque, SESSION.opaque, "Migrate vault login to OPAQUE\n- add the OPAQUE registration and login routes\n- re-enrol an account the next time it signs in\n- move the SDK's sign-in to the new routes\n- run the full test suite", 6 * MINUTE, {
    state: "needs_you",
    stepsDone: 4,
    spentUsd: 1.18,
    elapsedMs: 6 * MINUTE + 12_000,
    waiting: { kind: "proposal", summary: "Added OPAQUE beside the old login. All 128 tests pass.", files: [...OPAQUE_FILES], applyBlocked: null, applyAs: "pull_request" },
  }),
  task(TASK.drift, SESSION.drift, "Add baseline drift check\n- read the visual QA config\n- add baseline/drift.ts\n- add tests for the drift check\n- run the tests", 1 * MINUTE, {
    state: "working",
    progress: { step: 3, of: 4 },
    stepsDone: 2,
    spentUsd: 0.42,
    elapsedMs: 4 * MINUTE + 12_000,
    repo: { remote: "https://github.com/snds/unicron.git", baseRef: "main" },
  }),
  task(TASK.rollback, SESSION.opaque, "Write the rollback steps\n- add docs/rollback.md", 55 * MINUTE, {
    state: "done",
    stepsDone: 1,
    spentUsd: 0.06,
    elapsedMs: 65_000,
    outcome: "Added docs/rollback.md.",
    resolution: "applied",
    resultUrl: "https://github.com/snds/lockdown/pull/212",
  }),
  task(TASK.popover, SESSION.popover, "Promote Popover\n- move Popover into the core set\n- add its accessibility test\n- update the docs page", 1 * MINUTE, {
    state: "needs_you",
    spentUsd: 0.09,
    elapsedMs: 107_000,
    repo: { remote: "https://github.com/snds/unicron.git", baseRef: "main" },
    waiting: { kind: "question", question: "Can I add @axe-core/playwright to the dev dependencies?", permission: true, expiresInMs: 29 * MINUTE },
  }),
  task(TASK.index, SESSION.vale, "Index Vale decisions\n- collect every decision note\n- write the index by date and by topic", 5 * HOUR, {
    state: "queued",
    repo: { remote: "https://github.com/snds/vale.git", baseRef: "main" },
  }),
  task(TASK.token, SESSION.vale, "Rotate the Vale IMAP token\n- find where the token is read\n- read it from the keychain instead\n- update the setup notes", 5 * HOUR + 2 * MINUTE, {
    repo: { remote: "https://github.com/snds/vale.git", baseRef: "main" },
  }),
  task(TASK.audit, SESSION.audit, "Nightly dependency audit\n- scan the lockfiles\n- resolve the updates\n- run the tests\n- open a pull request", 35 * HOUR, {
    state: "failed",
    stepsDone: 1,
    spentUsd: 2,
    elapsedMs: 11 * MINUTE + 40_000,
    outcome: "The task reached its spend cap.",
    repo: { remote: "https://github.com/snds/warpcore.git", baseRef: "main" },
  }),
  // Most recently updated first, as the server lists them.
].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** A run's events, spread evenly over how long it ran, the last one `ended` ago. */
const trace = (ended: number, ran: number, events: object[]) =>
  events.map((event, at) => TaskTraceEntry.parse({ seq: at + 1, at: ago(ended + ran - Math.round((ran * at) / (events.length - 1))), event }));

const TRACES: Record<string, TaskTraceEntry[]> = {
  [TASK.opaque]: trace(6 * MINUTE, 6 * MINUTE + 12_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Add the OPAQUE registration and login routes" },
    { type: "file_changed", step: 0, path: "server/auth/opaque.ts", change: "added" },
    { type: "file_changed", step: 0, path: "server/auth/routes.ts", change: "modified" },
    { type: "file_changed", step: 0, path: "server/db/migrations/0042_opaque_envelopes.sql", change: "added" },
    { type: "step_done", step: 0, summary: "Added the routes and the envelopes table." },
    { type: "step_started", step: 1, title: "Re-enrol an account the next time it signs in" },
    { type: "file_changed", step: 1, path: "server/auth/login.ts", change: "modified" },
    { type: "step_done", step: 1, summary: "The old login registers an envelope after it succeeds." },
    { type: "step_started", step: 2, title: "Move the SDK's sign-in to the new routes" },
    { type: "file_changed", step: 2, path: "sdk/src/sign-in.ts", change: "modified" },
    { type: "step_done", step: 2, summary: "The SDK tries OPAQUE first and falls back to the old login." },
    { type: "step_started", step: 3, title: "Run the full test suite" },
    { type: "file_changed", step: 3, path: "server/auth/opaque.test.ts", change: "added" },
    { type: "command_output", step: 3, stream: "stdout", text: "Tests  128 passed (128)" },
    { type: "proposal", step: 3, proposalId: "p1", summary: "Added OPAQUE beside the old login. All 128 tests pass.", diff: "" },
    { type: "step_done", step: 3, summary: "All 128 tests pass." },
  ]),
  [TASK.drift]: trace(20_000, 4 * MINUTE - 8_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Read the visual QA config" },
    { type: "step_done", step: 0, summary: "The harness keeps one baseline per theme." },
    { type: "step_started", step: 1, title: "Add baseline/drift.ts" },
    { type: "file_changed", step: 1, path: "harness/visual-qa/baseline/drift.ts", change: "added" },
    { type: "step_done", step: 1, summary: "Wrote baseline/drift.ts." },
    { type: "step_started", step: 2, title: "Add tests for the drift check" },
    { type: "file_changed", step: 2, path: "harness/visual-qa/baseline/drift.test.ts", change: "added" },
    { type: "command_output", step: 2, stream: "stdout", text: "Running tests: 41 of 57" },
  ]),
  [TASK.rollback]: trace(55 * MINUTE, 65_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Add docs/rollback.md" },
    { type: "file_changed", step: 0, path: "docs/rollback.md", change: "added" },
    { type: "proposal", step: 0, proposalId: "p1", summary: "Added docs/rollback.md.", diff: "" },
    { type: "step_done", step: 0, summary: "Added docs/rollback.md." },
    { type: "applied" },
  ]),
  [TASK.popover]: trace(1 * MINUTE, 107_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Move Popover into the core set" },
    { type: "file_changed", step: 0, path: "packages/ui/src/core/popover.tsx", change: "renamed", fromPath: "packages/ui/src/labs/popover.tsx" },
    { type: "step_done", step: 0, summary: "Moved it, and updated the exports." },
    { type: "step_started", step: 1, title: "Add its accessibility test" },
    { type: "needs_input", step: 1, question: "Can I add @axe-core/playwright to the dev dependencies?" },
  ]),
  [TASK.index]: [],
  [TASK.token]: [],
  [TASK.audit]: trace(35 * HOUR, 11 * MINUTE + 40_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Scan the lockfiles" },
    { type: "step_done", step: 0, summary: "31 packages have updates." },
    { type: "step_started", step: 1, title: "Resolve the updates" },
    { type: "command_output", step: 1, stream: "stdout", text: "Resolved 17 of 31" },
    { type: "failed", step: 1, message: "The task reached its spend cap.", retryable: false },
  ]),
};

const OPAQUE_DIFF = `diff --git a/server/auth/opaque.ts b/server/auth/opaque.ts
new file mode 100644
--- /dev/null
+++ b/server/auth/opaque.ts
@@ -0,0 +1,12 @@
+import * as opaque from "@serenity-kit/opaque";
+import { envelopes } from "../db/envelopes";
+import { fakeRecord, serverSetup } from "./setup";
+
+export async function loginStart(email: string, request: Uint8Array) {
+  const record = await envelopes.find(email);
+  // The same answer for an unknown account, so the reply doesn't say who has one.
+  return opaque.startLogin(serverSetup, record ?? fakeRecord(email), request);
+}
+
+export const loginFinish = (state: Uint8Array, finish: Uint8Array) =>
+  opaque.finishLogin(state, finish);
diff --git a/server/auth/login.ts b/server/auth/login.ts
--- a/server/auth/login.ts
+++ b/server/auth/login.ts
@@ -18,9 +18,11 @@ export async function login(email: string, hash: string) {
   const account = await accounts.find(email);
-  if (!account || !verify(account.hash, hash)) return null;
-  return sessions.issue(account.id);
+  if (!account || !verify(account.hash, hash)) return { session: null, enrol: false };
+  // Proved once the old way: the SDK registers an envelope before it goes on.
+  const enrol = !(await envelopes.has(account.id));
+  return { session: await sessions.issue(account.id), enrol };
 }
diff --git a/server/auth/routes.ts b/server/auth/routes.ts
--- a/server/auth/routes.ts
+++ b/server/auth/routes.ts
@@ -4,6 +4,9 @@ import { login } from "./login";
 export const auth = new Hono();
 auth.post("/login", (c) => handle(c, login));
+auth.post("/opaque/register", (c) => handle(c, register));
+auth.post("/opaque/login/start", (c) => handle(c, loginStart));
+auth.post("/opaque/login/finish", (c) => handle(c, loginFinish));
diff --git a/server/db/migrations/0042_opaque_envelopes.sql b/server/db/migrations/0042_opaque_envelopes.sql
new file mode 100644
--- /dev/null
+++ b/server/db/migrations/0042_opaque_envelopes.sql
@@ -0,0 +1,5 @@
+CREATE TABLE opaque_envelopes (
+  account_id uuid PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
+  record bytea NOT NULL,
+  created_at timestamptz NOT NULL DEFAULT now()
+);
diff --git a/sdk/src/sign-in.ts b/sdk/src/sign-in.ts
--- a/sdk/src/sign-in.ts
+++ b/sdk/src/sign-in.ts
@@ -9,5 +9,8 @@ export async function signIn(email: string, password: string) {
-  return post("/login", { email, hash: await hashPassword(password) });
+  const session = await opaqueSignIn(email, password);
+  if (session) return session;
+  const old = await post("/login", { email, hash: await hashPassword(password) });
+  if (old.enrol) await opaqueRegister(email, password);
+  return old.session;
 }
diff --git a/server/auth/opaque.test.ts b/server/auth/opaque.test.ts
new file mode 100644
--- /dev/null
+++ b/server/auth/opaque.test.ts
@@ -0,0 +1,6 @@
+it("answers an unknown account the way it answers a known one", async () => {
+  const known = await loginStart("known@example.com", request);
+  const unknown = await loginStart("nobody@example.com", request);
+  expect(unknown.byteLength).toBe(known.byteLength);
+});
`;

const DIFFS: Record<string, string> = {
  [TASK.opaque]: OPAQUE_DIFF,
  [TASK.rollback]: "diff --git a/docs/rollback.md b/docs/rollback.md\nnew file mode 100644\n--- /dev/null\n+++ b/docs/rollback.md\n@@ -0,0 +1,3 @@\n+# Rolling back OPAQUE\n+\n+Turn the old route back on, then drop the envelopes table.\n",
};

export type World = { sessions: Session[]; messages: Record<string, Message[]>; docs: typeof DOCS; tasks: TaskView[] };

/** Conversations, docs and tasks in every state the app draws. */
export const WORLD: World = { sessions: SESSIONS, messages: MESSAGES, docs: DOCS, tasks: TASKS };
/** A first visit: signed in, models connected, nothing made yet. */
export const EMPTY: World = { sessions: [], messages: {}, docs: [], tasks: [] };

const holds = (text: string | null, q: string) => Boolean(text?.toLowerCase().includes(q.toLowerCase()));

function searchSessions(world: World, q: string) {
  return world.sessions.flatMap((found) => {
    const line = world.messages[found.id]?.flatMap((m) => m.content.split("\n")).find((text) => holds(text, q)) ?? null;
    if (!holds(found.title, q) && !line) return [];
    return [SearchResult.parse({ session: found, snippet: holds(found.title, q) ? null : line!.slice(0, 160) })];
  });
}

function library(world: World, q: string | null, kind: string | null) {
  return world.docs
    .filter(({ doc: d }) => !kind || d.kind === kind)
    .filter(({ doc: d, written }) => !q || holds(d.title, q) || holds(written, q))
    .map(({ doc: d, written }) => LibraryItem.parse({ ...d, sessionTitle: titleOf(d.sessionId), snippet: q && !holds(d.title, q) ? written : null }));
}

const UUID = "([0-9a-f-]{36})";

/** What the API would answer a GET with, or undefined for a path this world doesn't have. */
function answer(world: World, url: URL): object | undefined {
  const path = url.pathname.replace(/^\/api/, "");
  const query = url.searchParams;
  const one = (pattern: string) => new RegExp(`^${pattern}$`).exec(path)?.[1];
  let found: string | undefined;

  if (path === "/me") return ME;
  if (path === "/health") return HEALTH;
  if (path === "/aliases") return ALIASES;
  if (path === "/spend") return { spend: SPEND };
  if (path === "/spend/caps") return { caps: CAPS };
  if (path === "/providers") return PROVIDERS;
  if (path === "/sources") return SOURCES;
  if (path === "/updates") return { status: UPDATES };
  if (path === "/monitor/attention") return ATTENTION;
  if (path === "/sessions") return { sessions: query.get("archived") === "true" ? [] : world.sessions };
  if (path === "/sessions/search") return { results: searchSessions(world, query.get("q") ?? "") };
  if (path === "/docs") return { items: library(world, query.get("q"), query.get("kind")) };
  if (path === "/tasks") {
    const tasks = world.tasks.filter((t) => (!query.get("state") || t.state === query.get("state")) && (!query.get("sessionId") || t.sessionId === query.get("sessionId")));
    return { tasks, available: true };
  }
  if ((found = one(`/sessions/${UUID}`))) {
    const match = world.sessions.find((s) => s.id === found);
    return match && { session: match };
  }
  if ((found = one(`/sessions/${UUID}/messages`))) return { messages: world.messages[found] ?? [] };
  if ((found = one(`/sessions/${UUID}/replies/active`))) return { reply: null };
  if ((found = one(`/sessions/${UUID}/docs`))) return { docs: world.docs.filter(({ doc: d }) => d.sessionId === found).map(({ doc: d }) => d) };
  if ((found = one(`/tasks/${UUID}`))) {
    const match = world.tasks.find((t) => t.id === found);
    return match && { task: match, trace: TRACES[found] ?? [] };
  }
  if ((found = one(`/tasks/${UUID}/diff`))) return DIFFS[found] === undefined ? undefined : { diff: DIFFS[found] };
  return undefined;
}

/**
 * Answers every API call the page makes from the world. A call it has no answer for gets a 404 and is written
 * down in `unanswered`, so a screen that starts asking for something new fails its picture rather than drawing
 * an error state by accident. The docs' sync connection closes at once, as it does without a server.
 */
export async function standIn(page: Page, world: World = WORLD) {
  const unanswered: string[] = [];
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const body = request.method() === "GET" ? answer(world, url) : undefined;
      if (body) return route.fulfill({ json: body });
      unanswered.push(`${request.method()} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not in this world." } } });
    },
  );
  return { unanswered };
}
