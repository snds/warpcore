import { type EngineEvent, type SandboxHandle, type SandboxOutput, TaskSpec, engineStreamProblems, taskStateAfter } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { SYSTEM_NOTE } from "./claude-code";
import { OPENHANDS_RUNNER, createOpenHandsAdapter, parseOpenHandsLine } from "./openhands";

const BASE = "abc1234abc1234abc1234abc1234abc1234abc12";
const TASK = TaskSpec.parse({
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  sessionId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  engine: "openhands",
  alias: "coding",
  instructions: "Add a file",
  repo: { remote: "https://github.com/a/b", baseRef: "main" },
});

const j = (value: object) => `${JSON.stringify(value)}\n`;
const text = (value: string) => [{ type: "text", text: value }];
const run = (id: string, command: string, exit = 0, output = "ok\n") =>
  j({ kind: "ActionEvent", id: `a${id}`, tool_name: "terminal", tool_call_id: id, thought: [], action: { kind: "TerminalAction", command } }) +
  j({ kind: "ObservationEvent", id: `o${id}`, tool_name: "terminal", tool_call_id: id, action_id: `a${id}`, observation: { kind: "TerminalObservation", content: text(output), is_error: false, exit_code: exit } });
const edit = (id: string, path: string) =>
  j({ kind: "ActionEvent", id: `a${id}`, tool_name: "file_editor", tool_call_id: id, action: { kind: "FileEditorAction", command: "create", path, file_text: "hi" } }) +
  j({ kind: "ObservationEvent", id: `o${id}`, tool_call_id: id, observation: { kind: "FileEditorObservation", content: text(`File created at ${path}`), is_error: false } });
const finish = (message: string) => j({ kind: "ActionEvent", id: "af", tool_name: "finish", tool_call_id: "f", action: { kind: "FinishAction", message } });
const end = (status = "finished") => j({ kind: "WarpcoreEnd", status });

class Fake implements SandboxHandle {
  id = "fake";
  workdir = "/work";
  gateway = { baseUrl: "http://10.0.2.101:4000", apiKey: "placeholder" };
  commands: { command: string[]; env?: Record<string, string> }[] = [];
  written = new Map<string, string>();
  untracked = "";
  diff = "";
  constructor(
    private readonly engine: { stdout?: string; stderr?: string; exit?: number; hang?: boolean },
    private readonly judge = "",
  ) {}

  private answer(code: number, stdout = ""): AsyncIterableIterator<SandboxOutput> {
    const parts: SandboxOutput[] = [...(stdout ? [{ type: "stdout" as const, text: stdout }] : []), { type: "exit", code }];
    return (async function* () {
      yield* parts;
    })();
  }

  exec(command: string[], options: { env?: Record<string, string> } = {}): AsyncIterable<SandboxOutput> {
    this.commands.push({ command, ...(options.env ? { env: options.env } : {}) });
    const line = command.join(" ");
    if (line.includes("base64 -d")) {
      this.written.set(command[3] ?? "", Buffer.from(command.slice(4).join(""), "base64").toString("utf8"));
      return this.answer(0);
    }
    if (line.includes("openhands_run.py")) return this.run();
    if (line.includes("exec timeout")) return this.answer(0, this.judge);
    if (line === "git rev-parse HEAD") return this.answer(0, `${BASE}\n`);
    if (line.startsWith("git ls-files")) return this.answer(0, this.untracked);
    if (line.startsWith("git diff --cached")) return this.answer(0, this.diff);
    return this.answer(0);
  }

  private run(): AsyncIterableIterator<SandboxOutput> {
    const { stdout, stderr, exit, hang } = this.engine;
    let wake: (() => void) | null = null;
    let stopped = false;
    const queue: SandboxOutput[] = [...(stderr ? [{ type: "stderr" as const, text: stderr }] : []), ...(stdout ? [{ type: "stdout" as const, text: stdout }] : [])];
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next: async () => {
        const item = queue.shift();
        if (item) return { done: false, value: item };
        if (hang && !stopped) await new Promise<void>((resolve) => (wake = resolve));
        if (stopped) return { done: true, value: undefined };
        stopped = true;
        return { done: false, value: { type: "exit", code: exit ?? 0 } };
      },
      return: async () => {
        stopped = true;
        (wake as (() => void) | null)?.();
        return { done: true, value: undefined };
      },
    };
  }
}

async function drain(stream: AsyncIterable<EngineEvent>): Promise<EngineEvent[]> {
  const events: EngineEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe("openhands adapter", () => {
  it("turns the events into steps and a proposal, following the contract", async () => {
    const sandbox = new Fake({ stdout: "Agent is working\n" + run("c0", "ls", 0, "README\n") + edit("c1", "/work/hello.txt") + finish("Added it.") + end() });
    // The fake's files exist from the start, so which step a change lands in isn't checked here.
    sandbox.diff = "diff --git a/hello.txt b/hello.txt\n+hi\n";
    const events = await drain(createOpenHandsAdapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.map((event) => event.type)).toEqual(["step_started", "command_output", "step_done", "step_started", "command_output", "proposal", "step_done"]);
    expect(events[0]).toMatchObject({ title: "Run ls" });
    expect(events[3]).toMatchObject({ title: "Edit hello.txt" });
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: "Added it." });
  });

  it("runs the SDK through the gateway with its own Python, two tools and nothing from the repo", async () => {
    const sandbox = new Fake({ stdout: finish("Done.") + end() });
    await drain(createOpenHandsAdapter().start(TASK, sandbox));
    const call = sandbox.commands.find((entry) => entry.command[0]?.endsWith("/python"));
    expect(call?.command).toEqual(["/opt/openhands/bin/python", "-I", "/home/task/.warpcore/openhands_run.py"]);
    expect(call?.env).toMatchObject({ WARPCORE_GATEWAY_KEY: "placeholder", WC_ALIAS: "coding", WC_BASE_URL: "http://10.0.2.101:4000/v1", WC_CONTEXT_TOKENS: "65536" });
    expect(sandbox.written.get("/home/task/.warpcore/openhands_run.py")).toBe(OPENHANDS_RUNNER);
    expect(sandbox.written.get("/home/task/.warpcore/system.md")).toBe(SYSTEM_NOTE);
    expect(sandbox.written.get("/home/task/.warpcore/task.md")).toContain("Add a file");
    expect(OPENHANDS_RUNNER).toContain("tools=[Tool(name=TerminalTool.name), Tool(name=FileEditorTool.name)]");
    expect(OPENHANDS_RUNNER).not.toContain("placeholder");
  });

  it("ends at a question on the marker", async () => {
    const events = await drain(createOpenHandsAdapter().start(TASK, new Fake({ stdout: finish("NEEDS_INPUT: Which colour?") + end() })));
    expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "Which colour?" });
    expect(engineStreamProblems(events)).toEqual([]);
  });

  it("takes the final message from a reply with no tool call", async () => {
    const reply = j({ kind: "MessageEvent", source: "agent", llm_message: { role: "assistant", content: text("The README says hello.") } });
    const events = await drain(createOpenHandsAdapter().start(TASK, new Fake({ stdout: reply + end() })));
    expect(events.at(-1)).toMatchObject({ type: "step_done", summary: "The README says hello." });
  });

  it("reports an error, and the spend cap without retrying it", async () => {
    const failed = await drain(createOpenHandsAdapter().start(TASK, new Fake({ stdout: j({ kind: "ConversationErrorEvent", code: "LLMError", detail: "bad gateway sk-abc" }) + end("error") })));
    expect(failed.at(-1)).toMatchObject({ type: "failed", retryable: true, message: expect.stringContaining("bad gateway [key]") });
    const capped = await drain(createOpenHandsAdapter().start(TASK, new Fake({ stdout: j({ kind: "ConversationErrorEvent", code: "LLMError", detail: "Budget has been exceeded" }) + end("error") })));
    expect(capped.at(-1)).toMatchObject({ type: "failed", retryable: false, message: "The task reached its spend cap." });
  });

  it("fails when the runner dies before it ends", async () => {
    const events = await drain(createOpenHandsAdapter().start(TASK, new Fake({ stderr: "ModuleNotFoundError: openhands", exit: 1 })));
    expect(events.at(-1)).toMatchObject({ type: "failed", message: "The engine stopped without finishing (exit 1). ModuleNotFoundError: openhands" });
  });

  it("keeps the work when its own stuck check, or its step limit, ends the run", async () => {
    const sandbox = new Fake({ stdout: run("c0", "npm test", 1) + end("stuck") });
    sandbox.diff = "diff --git a/a b/a\n";
    const stuck = await drain(createOpenHandsAdapter().start(TASK, sandbox));
    expect(stuck.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("kept repeating itself") });
    const limited = await drain(createOpenHandsAdapter().start(TASK, new Fake({ stdout: run("c0", "ls") + j({ kind: "ConversationErrorEvent", code: "MaxIterationsReached", detail: "x" }) + end("error") })));
    expect(limited.at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("used all 100 of its steps") });
  });

  it("stops a retry storm as it happens, keeping the work", async () => {
    const storm = Array.from({ length: 10 }, (_, at) => run(`c${at}`, `npm test -- --grep thing${at % 2 ? " --bail" : ""}`, 1, "1 failing")).join("");
    const sandbox = new Fake({ stdout: storm, hang: true });
    sandbox.diff = "diff --git a/a b/a\n";
    const events = await drain(createOpenHandsAdapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("retried a failing call 6 times") });
  });

  it("stops a run that goes quiet", async () => {
    const events = await drain(createOpenHandsAdapter({ silence: { modelMs: 30, toolMs: 30 } }).start(TASK, new Fake({ hang: true })));
    expect(events.at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("so the run was stopped") });
  });

  it("can be stopped by the API, and cancelled with nothing added", async () => {
    const adapter = createOpenHandsAdapter();
    const stopping = drain(adapter.start(TASK, new Fake({ hang: true })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await adapter.stop?.(TASK.id, "Spending too fast.");
    expect((await stopping).at(-1)).toMatchObject({ type: "failed", message: "Spending too fast." });
    const cancelling = drain(adapter.start(TASK, new Fake({ hang: true })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await adapter.cancel(TASK.id);
    expect(await cancelling).toEqual([]);
  });

  it("drops lines it doesn't know", () => {
    for (const raw of ["Agent is working", "Goodbye!", "{}", JSON.stringify({ kind: "ConversationStateUpdateEvent", key: "x", value: 1 }), "{nope"]) expect(parseOpenHandsLine(raw)).toBeNull();
  });
});
