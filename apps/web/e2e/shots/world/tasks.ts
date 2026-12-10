import { MonitorAttention, TaskTraceEntry, TaskView } from "@warpcore/contracts";
import { SESSION, SESSIONS, titleOf } from "./chat";
import { ago, answer, HOUR, id, MINUTE, type Area } from "./kit";

/** Tasks' part of the stand-in: tasks in every state the app draws, their runs and diffs, and the Monitor's list. */

export const TASK = {
  opaque: id(2, 1),
  rollback: id(2, 2),
  drift: id(2, 3),
  popover: id(2, 4),
  index: id(2, 5),
  token: id(2, 6),
  audit: id(2, 7),
  // Only in the scenes that ask for them (`DETAIL_STATES`), so the other areas' pictures keep their counts.
  held: id(2, 8),
  game: id(2, 9),
  stopping: id(2, 10),
  // Only in the scenes that ask for them (`ENDED_STATES`): a done task, a stopped one, and a proposal approving can't apply.
  shipped: id(2, 11),
  halted: id(2, 12),
  blocked: id(2, 13),
  /** A task that was deleted: the server answers 404 for it. */
  gone: id(2, 99),
};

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

const task = (taskId: string, sessionId: string, instructions: string, updated: number, fields: Partial<TaskView>) => {
  const [title = "", ...rest] = instructions.split("\n");
  return TaskView.parse({
    id: taskId,
    sessionId,
    sessionTitle: titleOf(SESSIONS, sessionId),
    title,
    instructions,
    plan: rest.map((line) => line.replace(/^- /, "")),
    state: "planned",
    stopping: false,
    progress: null,
    stepsDone: 0,
    alias: "coding",
    projectId: "33333333-3333-4333-8333-333333333333",
    engine: "claude-code",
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
+  · The same answer for an unknown account, so the reply doesn't say who has one.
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
+  · Proved once the old way: the SDK registers an envelope before it goes on.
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

/**
 * Three more states of a task's detail (Warpcore U-14), laid over the world by the scenes that draw
 * them: held by the monitor, paused for a game, and stopping. Not in `TASKS`, so the Tasks list, the
 * nav's count and the other areas' pictures stay as they are.
 */
const MORE = [
  task(TASK.held, SESSION.vale, "Index the Vale mail archive\n- list the archive folders\n- write the index\n- run the tests", 3 * MINUTE, {
    state: "needs_you",
    stepsDone: 1,
    spentUsd: 0.31,
    elapsedMs: 3 * MINUTE + 40_000,
    repo: { remote: "https://github.com/snds/vale.git", baseRef: "main" },
    waiting: { kind: "monitor", issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: "claude://claude.ai/new?q=Triage%20MON-0007", resumable: true },
  }),
  task(TASK.game, SESSION.drift, "Tidy the visual QA fixtures\n- find unused fixtures\n- remove them\n- run the tests", 2 * MINUTE, {
    state: "paused",
    progress: { step: 2, of: 3 },
    stepsDone: 1,
    spentUsd: 0.18,
    elapsedMs: 2 * MINUTE + 30_000,
    gaming: { how: "paused", fromAlias: "coding", since: ago(2 * MINUTE) },
    repo: { remote: "https://github.com/snds/unicron.git", baseRef: "main" },
  }),
  task(TASK.stopping, SESSION.popover, "Rename the Popover tokens\n- rename the tokens\n- update the components\n- run the tests", 30_000, {
    state: "working",
    stopping: true,
    progress: { step: 2, of: 3 },
    stepsDone: 1,
    spentUsd: 0.27,
    elapsedMs: 3 * MINUTE + 5_000,
    repo: { remote: "https://github.com/snds/unicron.git", baseRef: "main" },
  }),
];

const MORE_TRACES: Record<string, TaskTraceEntry[]> = {
  [TASK.held]: trace(3 * MINUTE, 3 * MINUTE + 40_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "List the archive folders" },
    { type: "step_done", step: 0, summary: "Found 14 folders." },
    { type: "step_started", step: 1, title: "Write the index" },
    { type: "command_output", step: 1, stream: "stdout", text: "Wrote index/archive.json" },
  ]),
  [TASK.game]: trace(2 * MINUTE, 2 * MINUTE + 30_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Find unused fixtures" },
    { type: "step_done", step: 0, summary: "12 fixtures aren't used." },
    { type: "step_started", step: 1, title: "Remove them" },
    { type: "file_changed", step: 1, path: "harness/visual-qa/fixtures/old-card.json", change: "deleted" },
    { type: "gaming", how: "paused" },
  ]),
  [TASK.stopping]: trace(30_000, 3 * MINUTE, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Rename the tokens" },
    { type: "file_changed", step: 0, path: "packages/tokens/tokens/popover.json", change: "modified" },
    { type: "step_done", step: 0, summary: "Renamed 8 tokens." },
    { type: "step_started", step: 1, title: "Update the components" },
    { type: "file_changed", step: 1, path: "packages/ui/src/components/ui/popover.tsx", change: "modified" },
    { type: "stop_asked" },
  ]),
};

/**
 * The ended states and a blocked review (Warpcore U-15), laid over the world by the scenes that draw
 * them: a done task whose pull request was opened, a task stopped partway with changes made, and a
 * proposal that approving can't apply here (its repo isn't on GitHub).
 */
const ENDED = [
  task(TASK.shipped, SESSION.popover, "Promote the Badge tones\n- add the warning and success tones\n- use them in the status rows\n- run the tests", 40 * MINUTE, {
    state: "done",
    stepsDone: 3,
    spentUsd: 0.64,
    elapsedMs: 7 * MINUTE + 20_000,
    outcome: "Opened a pull request.",
    resolution: "applied",
    resultUrl: "https://github.com/snds/unicron/pull/219",
    repo: { remote: "https://github.com/snds/unicron.git", baseRef: "main" },
  }),
  task(TASK.halted, SESSION.vale, "Rename the vault fields\n- rename the fields in the schema\n- update the readers\n- run the tests", 25 * MINUTE, {
    state: "stopped",
    stepsDone: 1,
    spentUsd: 0.22,
    elapsedMs: 2 * MINUTE + 50_000,
    outcome: "Stopped.",
    repo: { remote: "https://github.com/snds/vale.git", baseRef: "main" },
  }),
  task(TASK.blocked, SESSION.audit, "Pin the CI images\n- pin each image to its digest\n- run the pipeline", 9 * MINUTE, {
    state: "needs_you",
    stepsDone: 2,
    spentUsd: 0.31,
    elapsedMs: 3 * MINUTE + 5_000,
    repo: { remote: "https://gitlab.com/snds/infra.git", baseRef: "main" },
    waiting: {
      kind: "proposal",
      summary: "Pinned the three CI images to their digests.",
      files: [
        { path: ".gitlab-ci.yml", change: "modified" },
        { path: "ci/images.lock", change: "added" },
      ],
      applyBlocked: "Only GitHub repos can take changes from here yet. Save the patch to apply it yourself.",
      applyAs: null,
    },
  }),
];

const ENDED_TRACES: Record<string, TaskTraceEntry[]> = {
  [TASK.shipped]: trace(40 * MINUTE, 7 * MINUTE + 20_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Add the warning and success tones" },
    { type: "file_changed", step: 0, path: "packages/ui/src/components/ui/badge.tsx", change: "modified" },
    { type: "step_done", step: 0, summary: "Badge takes warning and success." },
    { type: "step_started", step: 1, title: "Use them in the status rows" },
    { type: "file_changed", step: 1, path: "packages/ui/src/components/ui/update-status.tsx", change: "modified" },
    { type: "step_done", step: 1, summary: "The update rows use the new tones." },
    { type: "step_started", step: 2, title: "Run the tests" },
    { type: "command_output", step: 2, stream: "stdout", text: "Tests  412 passed (412)" },
    { type: "proposal", step: 2, proposalId: "p1", summary: "Badge has warning and success tones.", diff: "" },
    { type: "step_done", step: 2, summary: "All 412 tests pass." },
    { type: "applied" },
  ]),
  [TASK.halted]: trace(25 * MINUTE, 2 * MINUTE + 50_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Rename the fields in the schema" },
    { type: "file_changed", step: 0, path: "vault/schema.ts", change: "modified" },
    { type: "step_done", step: 0, summary: "Renamed 4 fields." },
    { type: "step_started", step: 1, title: "Update the readers" },
    { type: "stop_asked" },
    { type: "stopped" },
  ]),
  [TASK.blocked]: trace(9 * MINUTE, 3 * MINUTE + 5_000, [
    { type: "started" },
    { type: "step_started", step: 0, title: "Pin each image to its digest" },
    { type: "file_changed", step: 0, path: ".gitlab-ci.yml", change: "modified" },
    { type: "file_changed", step: 0, path: "ci/images.lock", change: "added" },
    { type: "step_done", step: 0, summary: "Pinned 3 images." },
    { type: "step_started", step: 1, title: "Run the pipeline" },
    { type: "proposal", step: 1, proposalId: "p1", summary: "Pinned the three CI images to their digests.", diff: "" },
    { type: "step_done", step: 1, summary: "The pipeline passes." },
  ]),
};

const ENDED_DIFFS: Record<string, string> = {
  [TASK.shipped]: `diff --git a/packages/ui/src/components/ui/badge.tsx b/packages/ui/src/components/ui/badge.tsx
--- a/packages/ui/src/components/ui/badge.tsx
+++ b/packages/ui/src/components/ui/badge.tsx
@@ -12,6 +12,8 @@ const badge = cva(BASE, {
       live: "text-secondary-live",
       "needs-you": "bg-needs-you-fill text-needs-you-on-fill",
       critical: "text-critical-text",
+      warning: "text-warning-text",
+      success: "text-success-text",
     },
   },
 });
diff --git a/packages/ui/src/components/ui/update-status.tsx b/packages/ui/src/components/ui/update-status.tsx
--- a/packages/ui/src/components/ui/update-status.tsx
+++ b/packages/ui/src/components/ui/update-status.tsx
@@ -40,3 +40,3 @@ function UpdateStatusRow({ state }: UpdateStatusRowProps) {
-  const tone = state === "failed" ? "critical" : "neutral";
+  const tone = state === "failed" ? "critical" : state === "ready" ? "success" : "neutral";
   return <FieldRow label="Version" badge={<Badge tone={tone}>{WORD[state]}</Badge>} />;
`,
  [TASK.halted]: `diff --git a/vault/schema.ts b/vault/schema.ts
--- a/vault/schema.ts
+++ b/vault/schema.ts
@@ -3,6 +3,6 @@ export const Item = z.object({
   id: z.string(),
-  name: z.string(),
-  user: z.string(),
+  title: z.string(),
+  username: z.string(),
   url: z.string().url().nullable(),
 });
`,
  [TASK.blocked]: `diff --git a/.gitlab-ci.yml b/.gitlab-ci.yml
--- a/.gitlab-ci.yml
+++ b/.gitlab-ci.yml
@@ -1,6 +1,6 @@
 build:
-  image: node:22
+  image: node:22@sha256:4f3c9d0b7e1a
   script:
     - pnpm install --frozen-lockfile
 test:
-  image: mcr.microsoft.com/playwright:v1.57.0
+  image: mcr.microsoft.com/playwright:v1.57.0@sha256:9a81e2c4d07f
diff --git a/ci/images.lock b/ci/images.lock
new file mode 100644
--- /dev/null
+++ b/ci/images.lock
@@ -0,0 +1,3 @@
+node:22 sha256:4f3c9d0b7e1a
+mcr.microsoft.com/playwright:v1.57.0 sha256:9a81e2c4d07f
+alpine:3.22 sha256:c0d5e8a1f2b3
`,
};

/** The Monitor's paused tasks and flagged issues: none, so no banner. */
const ATTENTION = MonitorAttention.parse({ paused: [], flagged: [] });

/** The session monitor has paused two tasks and flagged one issue: its banner, in the warning tone. */
export const MONITOR = MonitorAttention.parse({
  paused: [
    { taskId: TASK.drift, sessionId: SESSION.drift, issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: "claude://claude.ai/new?q=Triage%20MON-0007", resumable: true },
    { taskId: TASK.index, sessionId: SESSION.vale, issueId: "MON-0008", code: "BND-002", title: "A write outside the repo", triage: "claude://claude.ai/new?q=Triage%20MON-0008", resumable: false },
  ],
  flagged: [{ issueId: "MON-0009", code: "PATH-002", title: "The harness path keeps missing", severity: "next_review", sessions: 3, lastSeen: ago(40 * MINUTE), triage: "claude://claude.ai/new?q=Triage%20MON-0009", triageOpenedAt: null }],
});

/**
 * The Monitor's review (Warpcore U-05): two paused tasks, an urgent issue whose triage session was opened, and one for
 * the next review.
 */
export const MONITOR_REVIEW = MonitorAttention.parse({
  paused: MONITOR.paused,
  flagged: [
    { issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", severity: "urgent", sessions: 1, lastSeen: ago(12 * MINUTE), triage: "claude://claude.ai/new?q=Triage%20MON-0007", triageOpenedAt: ago(5 * MINUTE) },
    ...MONITOR.flagged,
  ],
});

/** The tasks with nothing waiting on the person: for pictures of another notice than the needs-you one. */
export const TASKS_NOT_WAITING = TASKS.filter((t) => t.state !== "needs_you");

/** The world with the held, paused and stopping tasks in it, for the scenes of those details. */
export const DETAIL_STATES = { tasks: [...MORE, ...TASKS], traces: { ...TRACES, ...MORE_TRACES } };

/** The world with the done, stopped and blocked tasks in it, for the scenes of the ended details and the blocked review. */
export const ENDED_STATES = { tasks: [...ENDED, ...TASKS], traces: { ...TRACES, ...ENDED_TRACES }, diffs: { ...DIFFS, ...ENDED_DIFFS } };

/**
 * A list at the server's cap: the world's tasks, then done ones back over the weeks, 200 in all. The list says `200+`
 * and ends with "Showing the newest 200."
 */
export const CAPPED = {
  tasks: [
    ...TASKS,
    ...Array.from({ length: 200 - TASKS.length }, (_, n) =>
      task(id(2, 300 + n), [SESSION.opaque, SESSION.vale, SESSION.drift, SESSION.audit][n % 4]!, `Nightly check ${n + 1}\n- run the checks`, (2 + n) * 6 * HOUR, {
        state: "done",
        stepsDone: 1,
        spentUsd: 0.04,
        elapsedMs: 50_000,
        outcome: "Nothing to change.",
        resolution: null,
      }),
    ),
  ],
};

export type TasksWorld = {
  tasks: TaskView[];
  traces: Record<string, TaskTraceEntry[]>;
  diffs: Record<string, string>;
  attention: MonitorAttention;
  /** The server can't run tasks (`available` false), so a plan's Start is held. Only the scenes that ask. */
  tasksUnavailable?: boolean;
  /** The server refuses a new task, in its own words. Only the scene that draws the refusal. */
  refuseNewTask?: string;
};

/** The server's own words for a task it won't make (apps/api tasks/routes.ts). */
export const REFUSED = "Check the task: what to do, and an https repo with a branch.";

export const tasks: Area<TasksWorld> = {
  world: { tasks: TASKS, traces: TRACES, diffs: DIFFS, attention: ATTENTION },
  empty: { tasks: [], traces: {}, diffs: {} },
  handlers: {
    "GET /tasks": ({ world, query }) => {
      const found = world.tasks.filter((t) => (!query.get("state") || t.state === query.get("state")) && (!query.get("sessionId") || t.sessionId === query.get("sessionId")));
      return { tasks: found, available: !world.tasksUnavailable };
    },
    // The task's branch is up to date with its base.
    "GET /tasks/:id/behind": () => ({ behind: 0 }),
    "GET /tasks/:id": ({ world, params }) => {
      const match = world.tasks.find((t) => t.id === params.id);
      if (params.id === TASK.gone) return answer(404, { error: { code: "not_found", message: "No such task." } });
      return match && { task: match, trace: world.traces[params.id!] ?? [] };
    },
    "GET /tasks/:id/diff": ({ world, params }) => (world.diffs[params.id!] === undefined ? undefined : { diff: world.diffs[params.id!] }),
    "GET /monitor/attention": ({ world }) => world.attention,
    // New task's Plan. The scenes that press it only draw the refusal.
    "POST /sessions/:id/tasks": ({ world }) => (world.refuseNewTask ? answer(400, { error: { code: "invalid", message: world.refuseNewTask } }) : undefined),
  },
};
