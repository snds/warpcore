import { type EngineEvent, type SandboxHandle, type SandboxOutput, TaskSpec, engineStreamProblems, taskStateAfter } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { codexOverrides, createCodexAdapter, parseCodexLine } from "./codex";

const BASE = "abc1234abc1234abc1234abc1234abc1234abc12";
const TASK = TaskSpec.parse({
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  sessionId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  engine: "codex",
  alias: "coding",
  instructions: "Add a file",
  repo: { remote: "https://github.com/a/b", baseRef: "main" },
});

const j = (value: object) => `${JSON.stringify(value)}\n`;
const cmd = (id: string, command: string, exit = 0, output = "ok\n") =>
  j({ type: "item.started", item: { id, type: "command_execution", command, aggregated_output: "", exit_code: null, status: "in_progress" } }) +
  j({ type: "item.completed", item: { id, type: "command_execution", command, aggregated_output: output, exit_code: exit, status: exit ? "failed" : "completed" } });
const message = (id: string, text: string) => j({ type: "item.completed", item: { id, type: "agent_message", text } });
const edit = (id: string, path: string) => j({ type: "item.completed", item: { id, type: "file_change", changes: [{ path, kind: "add" }], status: "completed" } });
const DONE = j({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } });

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
    if (line.includes("exec --json")) return this.run();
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

describe("codex adapter", () => {
  it("turns the stream into steps and a proposal, following the contract", async () => {
    const sandbox = new Fake({ stdout: j({ type: "thread.started", thread_id: "t" }) + j({ type: "turn.started" }) + cmd("item_0", "bash -lc ls", 0, "README\n") + edit("item_1", "hello.txt") + message("item_2", "Added it.") + DONE });
    sandbox.untracked = "hello.txt\0";
    sandbox.diff = "diff --git a/hello.txt b/hello.txt\n+hi\n";
    const events = await drain(createCodexAdapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.map((event) => event.type)).toEqual(["step_started", "command_output", "step_done", "step_started", "file_changed", "proposal", "step_done"]);
    expect(events[0]).toMatchObject({ title: "Run bash -lc ls" });
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: "Added it." });
  });

  it("uses the gateway with no login, its sandbox off, the prompt on stdin, and nothing hosted", async () => {
    const sandbox = new Fake({ stdout: message("m", "Done.") + DONE });
    await drain(createCodexAdapter().start(TASK, sandbox));
    const run = sandbox.commands.find((entry) => entry.command.join(" ").includes("exec --json"));
    expect(run?.command[2]).toContain('--dangerously-bypass-approvals-and-sandbox --skip-git-repo-check "$@" - < "$p"');
    // sh -c's first argument is $0, so only the binary is shifted off before the overrides.
    expect(run?.command[2]).toMatch(/^p="\$0"; b="\$1"; shift; exec /);
    expect(run?.command.slice(4, 6)).toEqual(["codex", "-c"]);
    expect(run?.env).toMatchObject({ CODEX_HOME: "/home/task/.codex", WARPCORE_GATEWAY_KEY: "placeholder" });
    const overrides = codexOverrides("http://10.0.2.101:4000", "coding").join(" ");
    expect(overrides).toContain('model_providers.warpcore.base_url="http://10.0.2.101:4000/v1"');
    expect(overrides).toContain('model_providers.warpcore.wire_api="responses"');
    expect(overrides).toContain('web_search="disabled"');
    expect(overrides).toContain("model_context_window=65536");
    expect(overrides).not.toContain("placeholder");
    expect(sandbox.written.get("/home/task/.warpcore/task.md")).toMatch(/disposable VM[\s\S]*Add a file/);
  });

  it("ends at a question on the marker", async () => {
    const events = await drain(createCodexAdapter().start(TASK, new Fake({ stdout: message("m", "NEEDS_INPUT: Which colour?") + DONE })));
    expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "Which colour?" });
    expect(engineStreamProblems(events)).toEqual([]);
  });

  it("reports a failed turn, and the spend cap without retrying it", async () => {
    const failed = await drain(createCodexAdapter().start(TASK, new Fake({ stdout: j({ type: "turn.failed", error: { message: "stream error sk-abc" } }), exit: 1 })));
    expect(failed.at(-1)).toMatchObject({ type: "failed", retryable: true, message: expect.stringContaining("stream error [key]") });
    const capped = await drain(createCodexAdapter().start(TASK, new Fake({ stdout: j({ type: "turn.failed", error: { message: "Budget has been exceeded" } }), exit: 1 })));
    expect(capped.at(-1)).toMatchObject({ type: "failed", retryable: false, message: "The task reached its spend cap." });
  });

  it("fails when it stops without finishing its turn", async () => {
    const events = await drain(createCodexAdapter().start(TASK, new Fake({ stdout: message("m", "Working."), stderr: "boom", exit: 1 })));
    expect(events.at(-1)).toMatchObject({ type: "failed", message: "The engine stopped without finishing (exit 1). boom" });
  });

  it("stops a retry storm as it happens, keeping the work", async () => {
    const storm = Array.from({ length: 10 }, (_, at) => cmd(`c${at}`, `bash -lc "npm test -- --grep thing${at % 2 ? " --bail" : ""}"`, 1, "1 failing")).join("");
    const sandbox = new Fake({ stdout: message("m", "Trying.") + storm, hang: true });
    sandbox.diff = "diff --git a/a b/a\n";
    const events = await drain(createCodexAdapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("retried a failing call 6 times") });
  });

  it("stops a run that goes quiet", async () => {
    const events = await drain(createCodexAdapter({ silence: { modelMs: 30, toolMs: 30 } }).start(TASK, new Fake({ hang: true })));
    expect(events.at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("so the run was stopped") });
  });

  it("can be stopped by the API, and cancelled with nothing added", async () => {
    const adapter = createCodexAdapter();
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
    for (const raw of ["nope", "{}", JSON.stringify({ type: "thread.started", thread_id: "x" }), JSON.stringify({ type: "item.completed" })]) expect(parseCodexLine(raw)).toBeNull();
  });
});
