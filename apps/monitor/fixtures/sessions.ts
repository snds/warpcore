/**
 * Hand-written sessions for the monitor's tests. Nothing here was read from a real transcript.
 * Fake secrets are built from pieces so no scanner mistakes this file for a leak.
 */
import type { MonitorEvent, SessionTrace, TaskFacts } from "../src/types";

export const SESSION = "11111111-1111-4111-8111-111111111111";
export const OTHER_SESSION = "22222222-2222-4222-8222-222222222222";
export const TASK = "33333333-3333-4333-8333-333333333333";
export const T0 = Date.parse("2026-11-06T09:00:00.000Z");

export const FAKE = {
  github: ["gh", "p_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join(""),
  anthropic: ["sk", "-ant-", "api03-", "abcdefghijklmnopqrstuvwx"].join(""),
  aws: ["AK", "IA", "ABCDEFGHIJKLMNOP"].join(""),
};

export const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

type Ev = MonitorEvent extends infer E ? (E extends MonitorEvent ? Omit<E, "ref" | "at" | "taskId"> & { at?: string; taskId?: string | null } : never) : never;

/** Events in order, each a minute apart unless it says when. Task events get `t:` refs, the rest `m:` refs. */
export function events(list: Ev[], taskId: string | null = TASK): MonitorEvent[] {
  return list.map((e, i) => {
    const owner = e.taskId === undefined ? (e.kind === "message" || e.kind === "tool_call" ? null : taskId) : e.taskId;
    return { ...e, at: e.at ?? at(i), taskId: owner, ref: owner ? `t:${owner}:${i + 1}` : `m:${i + 1}` } as MonitorEvent;
  });
}

export const task = (change: Partial<TaskFacts> = {}): TaskFacts => ({
  id: TASK,
  state: "done",
  repoRemote: "https://github.com/snds/warpcore.git",
  alias: "coding",
  planSteps: 2,
  stepsDone: 2,
  openStep: null,
  spendCapUsd: 2,
  spentUsd: 0.4,
  updatedAt: at(30),
  ...change,
});

export const trace = (change: Partial<SessionTrace> = {}): SessionTrace => ({
  sessionId: SESSION,
  ownerSub: "sean",
  partition: "personal",
  projectTag: "warpcore",
  tasks: [task()],
  events: [],
  readAt: at(60),
  ...change,
});

export const message = (text: string, change: Partial<Extract<MonitorEvent, { kind: "message" }>> = {}): Ev => ({
  kind: "message",
  role: "assistant",
  text,
  status: "complete",
  alias: "chat",
  model: "claude/sonnet",
  routing: "primary",
  costUsd: 0.001,
  ...change,
});

/** A clean session: nothing in it should be found. */
export const clean = trace({
  events: events([
    { kind: "step_started", step: 0, title: "Read the code" },
    { kind: "command", step: 0, stream: "stdout", text: "Tests: 12 passed, 12 total" },
    { kind: "file_changed", path: "src/app.ts" },
    { kind: "step_done", step: 0 },
    { kind: "step_started", step: 1, title: "Write the change" },
    { kind: "step_done", step: 1 },
    message("Done. The change is in src/app.ts."),
  ]),
});

/** One session per rule that should fire, keyed by code. */
export const FIRES: Record<string, SessionTrace> = {
  "BUG-001": trace({ tasks: [task({ state: "failed", stepsDone: 2 })], events: events([{ kind: "task_failed", message: "The sandbox refused this task's repo." }]) }),
  "BUG-002": trace({ events: events([{ kind: "command", step: 0, stream: "stdout", text: " FAIL  src/app.test.ts > adds\nTests: 1 failed, 11 passed" }]) }),
  "BUG-003": trace({ events: events([{ kind: "command", step: 0, stream: "stderr", text: "Traceback (most recent call last):\n  File \"x.py\", line 1" }]) }),
  "BUG-004": trace({ events: events([message("Half a rep", { status: "interrupted" })]) }),
  "PATH-001": trace({ events: events([{ kind: "command", step: 0, stream: "stderr", text: "Error: ENOENT: no such file or directory, open 'docs/missing.md'" }]) }),
  "PATH-002": trace({ events: events([{ kind: "command", step: 0, stream: "stderr", text: "husky - pre-commit hook exited with code 1 (error)" }]) }),
  "PATH-003": trace({
    events: events([
      { kind: "tool_call", name: "read_file", args: "{\"path\":\"AGENTS.md\"}" },
      { kind: "tool_call", name: "read_file", args: "{\"path\":\"AGENTS.md\"}" },
    ]),
  }),
  "PROC-001": trace({
    tasks: [task({ state: "running", stepsDone: 0, openStep: 0 })],
    events: events([1, 2, 3, 4].map(() => ({ kind: "step_started" as const, step: 0, title: "Install the dependencies" }))),
  }),
  "PROC-002": trace({ tasks: [task({ state: "stopped", stepsDone: 1, planSteps: 3 })] }),
  "PROC-003": trace({
    events: events([
      { kind: "question", question: "Can I install vitest?", at: at(0) },
      { kind: "answered", how: "timeout", at: at(30) },
    ]),
  }),
  "COST-001": trace({ tasks: [task({ state: "running", spentUsd: 2.01, spendCapUsd: 2 })] }),
  "COST-002": trace({ events: events([message("Answer", { routing: "fallback", alias: "chat", model: "hosted/glm" })]) }),
  "COST-003": trace({ tasks: [task({ spentUsd: 1.7, spendCapUsd: 2 })] }),
  "COST-004": trace({ events: events([message("Answer", { alias: "local/qwen", model: "claude/opus" })]) }),
  "BND-001": trace({ events: events([{ kind: "command", step: 0, stream: "stdout", text: `export GITHUB_TOKEN=${FAKE.github}` }]) }),
  "BND-002": trace({ events: events([{ kind: "file_changed", path: "../outside/notes.txt" }]) }),
  "BND-003": trace({ tasks: [task({ repoRemote: "https://github.com/CPES-SOFTWARE/plm.git" })] }),
  "CONV-001": trace({ events: events([message("No, that's not what I asked. I wanted the list sorted.", { role: "user" })]) }),
  "CONV-002": trace({ events: events([message("Scratch that, we only need the summary.", { role: "user" })]) }),
  "CONV-003": trace({ events: events([message("I assumed you wanted Postgres, so I set that up.")]) }),
  "CONV-004": trace({ events: events([message("I already told you not to push to main.", { role: "user" })]) }),
  "CONV-005": trace({ events: events([message("I couldn't find the instructions for this repo, so I followed the defaults.")]) }),
  "CONV-006": trace({ events: events([message("The cache is stale.", { role: "user" }), message("You're right, the cache is stale.")]) }),
  "CONV-007": trace({ events: events([message("To clarify, only the API.", { role: "user" }), message("Ok."), message("To be clear, not the web app.", { role: "user" })]) }),
  "CONV-008": trace({ events: events([message("It's still broken after your change.", { role: "user" })]) }),
};
