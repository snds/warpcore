import { type EngineEvent, type SandboxHandle, type SandboxOutput, TaskSpec, engineStreamProblems, taskStateAfter } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { createNanocoderAdapter, nanocoderConfig, parseReport } from "./nanocoder";

const BASE = "abc1234abc1234abc1234abc1234abc1234abc12";
const TASK = TaskSpec.parse({
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  sessionId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  engine: "nanocoder",
  alias: "coding",
  instructions: "Add a file",
  repo: { remote: "https://github.com/a/b", baseRef: "main" },
});

const report = (extra: object = {}) =>
  JSON.stringify(
    {
      kind: "success",
      exitCode: 0,
      finalText: "Added it.",
      reasoning: null,
      steps: 3,
      toolCalls: [
        { name: "execute_bash", arguments: { command: "ls" }, result: "README\n", error: null },
        { name: "write_file", arguments: { path: "hello.txt", content: "hi" }, result: "ok", error: null },
      ],
      filesChanged: ["hello.txt"],
      usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
      ...extra,
    },
    null,
    2,
  );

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
    if (line.includes("--prompt-file")) return this.run();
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

describe("nanocoder adapter", () => {
  it("turns the report into steps and a proposal, following the contract", async () => {
    const sandbox = new Fake({ stdout: `${report()}\n` });
    sandbox.untracked = "hello.txt\0";
    sandbox.diff = "diff --git a/hello.txt b/hello.txt\n+hi\n";
    const events = await drain(createNanocoderAdapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.map((event) => event.type)).toEqual(["step_started", "command_output", "step_done", "step_started", "step_done", "step_started", "file_changed", "proposal", "step_done"]);
    expect(events[0]).toMatchObject({ title: "Run ls" });
    expect(events[3]).toMatchObject({ title: "write_file hello.txt" });
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: "Added it.", diff: sandbox.diff });
  });

  it("runs the pinned profile with every call approved, the prompt in a file, and the config outside the repo", async () => {
    const sandbox = new Fake({ stdout: report() });
    await drain(createNanocoderAdapter().start(TASK, sandbox));
    const run = sandbox.commands.find((entry) => entry.command.join(" ").includes("--prompt-file"));
    expect(run?.command[2]).toContain("--mode yolo --trust-directory --json run --prompt-file");
    expect(run?.env).toMatchObject({ WARPCORE_GATEWAY_KEY: "placeholder", NANOCODER_NO_UPDATE_CHECK: "1", NANOCODER_LOG_DISABLE_FILE: "true" });
    const config = JSON.parse(sandbox.written.get("/home/task/.config/nanocoder/agents.config.json") ?? "{}");
    expect(config.nanocoder.tune).toMatchObject({ toolProfile: "minimal" });
    expect(config.nanocoder.disabledTools).toEqual(["agent"]);
    expect(config.nanocoder.providers[0]).toMatchObject({ baseUrl: "http://10.0.2.101:4000/v1", models: ["coding"], contextWindow: 65536, apiKey: "${WARPCORE_GATEWAY_KEY}" });
    expect(sandbox.written.get("/home/task/.warpcore/task.md")).toContain("Add a file");
    expect([...sandbox.written.keys()].every((path) => !path.startsWith("/work"))).toBe(true);
  });

  it("never writes the key into its config", () => {
    expect(nanocoderConfig("http://g:4000/", "coding")).not.toContain("placeholder");
    expect(JSON.parse(nanocoderConfig("http://g:4000/", "coding")).nanocoder.providers[0].baseUrl).toBe("http://g:4000/v1");
  });

  it("ends at a question on the marker, keeping the work", async () => {
    const sandbox = new Fake({ stdout: report({ finalText: "Did a.\nNEEDS_INPUT: What goes in b?" }) });
    sandbox.diff = "diff --git a/a b/a\n";
    const adapter = createNanocoderAdapter();
    const events = await drain(adapter.start(TASK, sandbox));
    expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "What goes in b?" });
    expect(engineStreamProblems(events)).toEqual([]);
    expect((await adapter.pause(TASK.id)).taskFile).toContain("diff --git a/a b/a");
  });

  it("asks the second look when there's no marker", async () => {
    const events = await drain(createNanocoderAdapter().start(TASK, new Fake({ stdout: report({ finalText: "I'm waiting for your input." }) }, "NEEDS_INPUT: Which colour?")));
    expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "Which colour?" });
  });

  it("reports its own stop, scrubbed", async () => {
    const events = await drain(createNanocoderAdapter().start(TASK, new Fake({ stdout: report({ kind: "error", exitCode: 1, message: "Repeated tool call, stopping. key sk-abc123" }), exit: 1 })));
    expect(events.at(-1)).toMatchObject({ type: "failed", retryable: true, message: "Repeated tool call, stopping. key [key]" });
  });

  it("says when the spend cap is reached, and doesn't retry it", async () => {
    const events = await drain(createNanocoderAdapter().start(TASK, new Fake({ stdout: report({ kind: "error", message: "Budget has been exceeded!" }) })));
    expect(events.at(-1)).toMatchObject({ type: "failed", retryable: false, message: "The task reached its spend cap." });
  });

  it("fails plainly without a report", async () => {
    const events = await drain(createNanocoderAdapter().start(TASK, new Fake({ stdout: "not json", stderr: "boom sk-xyz", exit: 1 })));
    expect(events.at(-1)).toMatchObject({ type: "failed", message: "The engine stopped without a report (exit 1). boom [key]" });
  });

  it("stops a run that's quiet too long, and keeps its work", async () => {
    const sandbox = new Fake({ hang: true });
    sandbox.diff = "diff --git a/a b/a\n";
    const events = await drain(createNanocoderAdapter({ quietMs: 30 }).start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("The run was stopped here") });
  });

  it("can be stopped by the API, and fails visibly with no work", async () => {
    const adapter = createNanocoderAdapter();
    const draining = drain(adapter.start(TASK, new Fake({ hang: true })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await adapter.stop?.(TASK.id, "It was spending too fast.");
    expect((await draining).at(-1)).toMatchObject({ type: "failed", message: "It was spending too fast." });
  });

  it("can be cancelled, adding no failure", async () => {
    const adapter = createNanocoderAdapter();
    const draining = drain(adapter.start(TASK, new Fake({ hang: true })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await adapter.cancel(TASK.id);
    expect(await draining).toEqual([]);
  });
});

describe("parseReport", () => {
  it("takes the last JSON object, after anything else printed", () => {
    expect(parseReport(`hook said {hi}\n${report()}\n`)?.finalText).toBe("Added it.");
    expect(parseReport(report())?.toolCalls).toHaveLength(2);
    expect(parseReport("nothing")).toBeNull();
    expect(parseReport('{"no":"kind"}')).toBeNull();
  });
});
