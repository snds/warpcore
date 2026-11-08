import { describe, expect, it } from "vitest";
import { Checkpoint, EngineEvent, engineStreamProblems, formatTraceparent, parseTraceparent, runTree, TaskSpec, taskStateAfter, type EngineAdapter } from "./index";

const ID = "11111111-1111-4111-8111-111111111111";
const task = { id: ID, sessionId: ID, engine: "claude-code", alias: "code", instructions: "Fix it", repo: { remote: "git@github.com:snds/example.git", baseRef: "main" } };
const checkpoint = { taskId: ID, step: 1, taskFile: "Fix it", stepLog: [{ step: 0, title: "Read", summary: "Read it" }], summary: "Halfway", createdAt: "2026-11-06T00:00:00.000Z" };

const started = { type: "step_started", step: 0, title: "Work" } as const;
const done = { type: "step_done", step: 0, summary: "Done" } as const;
const proposal = { type: "proposal", step: 0, proposalId: "p1", summary: "A change", diff: "+x" } as const;
const question = { type: "needs_input", step: 0, question: "Which?" } as const;
const failed = { type: "failed", step: 0, message: "No", retryable: false } as const;

describe("TaskSpec", () => {
  it("takes the decided defaults: through the gateway, auto, $2", () => {
    expect(TaskSpec.parse(task)).toMatchObject({ mode: "gateway", policy: "auto", spendCapUsd: 2 });
  });

  it("holds the per-task cap to $0 to $10", () => {
    expect(TaskSpec.safeParse({ ...task, spendCapUsd: 0 }).success).toBe(true);
    expect(TaskSpec.safeParse({ ...task, spendCapUsd: 10.01 }).success).toBe(false);
    expect(TaskSpec.safeParse({ ...task, spendCapUsd: -1 }).success).toBe(false);
  });

  it("needs a conversation to belong to", () => {
    const { sessionId: _, ...orphan } = task;
    expect(TaskSpec.safeParse(orphan).success).toBe(false);
  });

  it("knows only the decided engines", () => {
    expect(TaskSpec.safeParse({ ...task, engine: "other" }).success).toBe(false);
  });
});

describe("EngineEvent", () => {
  it.each(["src/a.ts", "a b/c.ts", "..hidden/file", "a..b"])("accepts %s as a path in the repo", (path) => {
    expect(EngineEvent.safeParse({ type: "file_changed", step: 0, path, change: "modified" }).success).toBe(true);
  });

  it.each(["/etc/passwd", "../outside", "a/../../outside", "C:/Windows", "a\\..\\b", "bad\u0000path", ""])("refuses %j as a changed file", (path) => {
    expect(EngineEvent.safeParse({ type: "file_changed", step: 0, path, change: "modified" }).success).toBe(false);
    expect(EngineEvent.safeParse({ type: "file_changed", step: 0, path: "ok", fromPath: path, change: "renamed" }).success).toBe(false);
  });

  it("refuses an event it doesn't know", () => {
    expect(EngineEvent.safeParse({ type: "pushed", step: 0 }).success).toBe(false);
  });
});

describe("Checkpoint", () => {
  it("accepts a task file, a step log and a summary", () => {
    expect(Checkpoint.safeParse(checkpoint).success).toBe(true);
  });

  it.each([{ transcript: [] }, { engineSessionId: "abc" }, { engine: "claude-code" }])("refuses anything tying it to one engine: %j", (extra) => {
    expect(Checkpoint.safeParse({ ...checkpoint, ...extra }).success).toBe(false);
  });

  it("refuses the same inside a step", () => {
    expect(Checkpoint.safeParse({ ...checkpoint, stepLog: [{ step: 0, title: "t", summary: "s", messages: [] }] }).success).toBe(false);
  });
});

describe("taskStateAfter", () => {
  it("waits for a person when there's a diff, whatever else the engine said", () => {
    expect(taskStateAfter([started, proposal, done])).toBe("awaiting_approval");
  });

  it("is finished when nothing was proposed", () => {
    expect(taskStateAfter([started, done])).toBe("finished");
    expect(taskStateAfter([])).toBe("finished");
  });

  it("waits on a question, and a question after a diff still comes first", () => {
    expect(taskStateAfter([started, question])).toBe("needs_input");
    expect(taskStateAfter([started, proposal, question])).toBe("needs_input");
  });

  it("reports a failure, unless it was a pause that was asked for and nothing failed", () => {
    expect(taskStateAfter([started, failed])).toBe("failed");
    expect(taskStateAfter([started, failed], { pause: true })).toBe("failed");
    expect(taskStateAfter([started, done], { pause: true })).toBe("paused");
  });

  it("calls a cancelled task cancelled, however it ended", () => {
    expect(taskStateAfter([started, failed], { cancel: true })).toBe("cancelled");
    expect(taskStateAfter([started, proposal], { cancel: true, pause: true })).toBe("cancelled");
  });
});

describe("engineStreamProblems", () => {
  const events = (...list: EngineEvent[]) => list;

  it.each([
    ["a whole step", events(started, { type: "command_output", step: 0, stream: "stdout", text: "ok" }, { type: "file_changed", step: 0, path: "a", change: "added" }, proposal, done)],
    ["several steps", events(started, done, { ...started, step: 1 }, { ...done, step: 1 })],
    ["a gap in step numbers, as a resumed task starts later", events({ ...started, step: 3 }, { ...done, step: 3 })],
    ["ending on a question", events(started, question)],
    ["ending on a failure", events(started, failed)],
    ["failing before any step", events({ ...failed, step: null })],
    ["nothing at all", events()],
  ])("accepts %s", (_, list) => {
    expect(engineStreamProblems(list)).toEqual([]);
  });

  it.each([
    ["an event outside a step", events(done), "isn't open"],
    ["another step's event", events(started, { ...done, step: 1 }), "isn't open"],
    ["a step starting inside another", events(started, { ...started, step: 1 }), "still open"],
    ["steps going backwards", events({ ...started, step: 2 }, { ...done, step: 2 }, { ...started, step: 1 }, { ...done, step: 1 }), "doesn't come after"],
    ["a step repeated", events(started, done, started, done), "doesn't come after"],
    ["a step never finished", events(started), "never finished"],
    ["carrying on after a failure", events(started, failed, done), "nothing can follow"],
    ["carrying on after a question", events(started, question, done), "has to end at a question"],
  ])("finds %s", (_, list, words) => {
    expect(engineStreamProblems(list).join("\n")).toContain(words);
  });
});

describe("EngineAdapter", () => {
  it("can be implemented by a small engine, which comes out well formed", async () => {
    async function* run(): AsyncIterable<EngineEvent> {
      yield started;
      yield proposal;
      yield done;
    }
    const engine: EngineAdapter = {
      id: "claude-code",
      start: () => run(),
      pause: () => Promise.resolve(Checkpoint.parse(checkpoint)),
      resume: () => run(),
      cancel: () => Promise.resolve(),
    };
    const seen: EngineEvent[] = [];
    const sandbox = { id: "s", workdir: "/workspace", gateway: { baseUrl: "http://gateway:4000", apiKey: "test" }, exec: () => (async function* () {})() };
    for await (const event of engine.start(TaskSpec.parse(task), sandbox)) seen.push(EngineEvent.parse(event));
    expect(engineStreamProblems(seen)).toEqual([]);
    expect(taskStateAfter(seen)).toBe("awaiting_approval");
  });
});

describe("the span tree", () => {
  const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
  const span = (runId: string, parentRunId: string | null) => ({ traceId: TRACE, runId, parentRunId });
  const A = "00f067aa0ba902b7";
  const B = "1111111111111111";
  const C = "2222222222222222";

  it("reads a W3C traceparent, and refuses what isn't one", () => {
    expect(parseTraceparent(`00-${TRACE}-${A}-01`)).toEqual({ traceId: TRACE, parentRunId: A, sampled: true });
    expect(parseTraceparent(`01-${TRACE}-${A}-00-more`)).toEqual({ traceId: TRACE, parentRunId: A, sampled: false });
    for (const bad of [`00-${TRACE}-${A}-01-more`, `ff-${TRACE}-${A}-01`, `00-${"0".repeat(32)}-${A}-01`, `00-${TRACE}-${"0".repeat(16)}-01`, `00-${TRACE.toUpperCase()}-${A}-01`, "nonsense", ""]) {
      expect(parseTraceparent(bad), bad).toBeNull();
    }
    expect(formatTraceparent(TRACE, A)).toBe(`00-${TRACE}-${A}-01`);
  });

  it("takes a traceparent on a task, and only a real one", () => {
    expect(TaskSpec.safeParse({ ...task, traceparent: `00-${TRACE}-${A}-01` }).success).toBe(true);
    expect(TaskSpec.safeParse({ ...task, traceparent: "00-nope" }).success).toBe(false);
  });

  it("lets every event carry its run, and still takes events without one", () => {
    for (const event of [started, done, proposal, question, failed]) {
      expect(EngineEvent.parse({ ...event, ...span(A, null) })).toMatchObject({ runId: A, parentRunId: null });
      expect(EngineEvent.safeParse(event).success).toBe(true);
    }
    expect(EngineEvent.safeParse({ ...started, runId: "short" }).success).toBe(false);
    expect(EngineEvent.safeParse({ ...started, traceId: "0".repeat(32) }).success).toBe(false);
  });

  it("puts runs in a tree by their parents, in the order they came", () => {
    const events = [
      { ...started, ...span(A, null) },
      { ...started, ...span(B, A) },
      { ...done, ...span(B, A) },
      { ...started, ...span(C, A) },
      { ...done, ...span(A, null) },
      { ...done }, // no run: left out
    ] as EngineEvent[];
    const tree = runTree(events);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.events).toHaveLength(2);
    expect(tree[0]?.children.map((child) => child.runId)).toEqual([B, C]);
    expect(tree[0]?.children[0]?.events).toHaveLength(2);
  });

  it("shows a run whose parent isn't there as a root, and survives runs that claim each other", () => {
    expect(runTree([{ ...started, ...span(B, A) }] as EngineEvent[]).map((node) => node.runId)).toEqual([B]);
    const loop = runTree([{ ...started, ...span(A, B) }, { ...started, ...span(B, C) }, { ...started, ...span(C, B) }] as EngineEvent[]);
    expect(loop.length).toBeGreaterThan(0);
  });
});
