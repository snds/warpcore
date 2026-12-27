import { EngineEvent, type SandboxHandle, type SandboxOutput, TaskSpec, engineStreamProblems, runTree, taskStateAfter } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { INJECTION_FIXTURES } from "../prompt/injection-fixtures";
import { DATA_RULE } from "../prompt/quote";
import { SYSTEM_NOTE, createClaudeCodeAdapter, judgePrompt, resumePrompt, PAST_PLAN } from "./claude-code";
import { parseClaudeLine, stepTitle } from "./claude-code-stream";
import { runTask } from "./run-task";
import { composeTaskFile, parseTaskFile } from "./task-file";

const BASE = "abc1234abc1234abc1234abc1234abc1234abc12";
const TASK = TaskSpec.parse({
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  sessionId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  engine: "claude-code",
  alias: "coding",
  instructions: "Add a file",
  repo: { remote: "https://github.com/a/b", baseRef: "main" },
});

const turn = (id: string, ...content: unknown[]) => JSON.stringify({ type: "assistant", message: { id, content } });
const text = (value: string) => ({ type: "text", text: value });
const bash = (id: string, command: string) => ({ type: "tool_use", id, name: "Bash", input: { command } });
const write = (id: string, path: string) => ({ type: "tool_use", id, name: "Write", input: { file_path: path, content: "x" } });
const toolResult = (id: string, content: unknown, isError = false) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] } });
const result = (value: string, extra: object = {}) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: value, total_cost_usd: 0.01, ...extra });

type Script = {
  lines?: (string | ((sandbox: FakeSandbox) => void))[];
  /** Ends without an exit, as a stopped sandbox's stream does. */
  breakWith?: string;
  /** Doesn't end until it's stopped. */
  hang?: boolean;
  exit?: number;
  stderr?: string;
  /** What the second look at a finished reply answers. Nothing, if not given. */
  judge?: string;
  /** The second look doesn't end until it's stopped. */
  judgeHangs?: boolean;
  /** The second look's command fails to start. */
  judgeThrows?: boolean;
};

class FakeSandbox implements SandboxHandle {
  id = "fake";
  workdir = "/work";
  gateway = { baseUrl: "http://10.0.2.101:4000", apiKey: "held-outside-the-sandbox" };
  commands: { command: string[]; env?: Record<string, string> }[] = [];
  tracked = "";
  untracked = "";
  diff = "";
  applyCode = 0;
  knownBase = true;
  dirty = false;
  stopped = false;
  written = new Map<string, string>();

  constructor(
    private readonly script: Script,
    readonly head = BASE,
  ) {}

  private answer(code: number, stdout = ""): AsyncIterableIterator<SandboxOutput> {
    const parts: SandboxOutput[] = [...(stdout ? [{ type: "stdout" as const, text: stdout }] : []), { type: "exit", code }];
    return (async function* () {
      yield* parts;
    })();
  }

  exec(command: string[], options: { env?: Record<string, string>; cwd?: string } = {}): AsyncIterable<SandboxOutput> {
    this.commands.push({ command, ...(options.env ? { env: options.env } : {}) });
    const line = command.join(" ");
    if (command[0] === "sh" && line.includes("base64 -d")) {
      this.written.set(command[3] ?? "", Buffer.from(command.slice(4).join(""), "base64").toString("utf8"));
      return this.answer(0);
    }
    if (command[0] === "sh" && line.includes("exec claude")) return this.run();
    if (command[0] === "sh" && line.includes("exec timeout")) return this.judge();
    if (line === "git rev-parse HEAD") return this.answer(0, `${this.head}\n`);
    if (line.startsWith("git cat-file")) return this.answer(this.knownBase ? 0 : 1);
    if (line.startsWith("git status")) return this.answer(0, this.dirty ? " M x\n" : "");
    if (line.startsWith("git apply")) return this.answer(this.applyCode);
    if (line.startsWith("git diff --name-status")) return this.answer(0, this.tracked);
    if (line.startsWith("git ls-files")) return this.answer(0, this.untracked);
    if (line.startsWith("git diff --cached")) return this.answer(0, this.diff);
    return this.answer(0);
  }

  private judge(): AsyncIterable<SandboxOutput> {
    if (this.script.judgeThrows) throw new Error("the sandbox went away");
    if (this.script.judgeHangs) return this.hangingJudge();
    return this.answer(0, this.script.judge ?? "");
  }

  private hangingJudge(): AsyncIterableIterator<SandboxOutput> {
    let wake: (() => void) | null = null;
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next: async () => {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        return { done: true, value: undefined };
      },
      return: async () => {
        (wake as (() => void) | null)?.();
        return { done: true, value: undefined };
      },
    };
  }

  private run(): AsyncIterableIterator<SandboxOutput> {
    const script = this.script;
    const queue = [...(script.lines ?? [])];
    let stopped = false;
    let wake: (() => void) | null = null;
    let sent = false;
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next: async () => {
        for (;;) {
          if (stopped) return { done: true, value: undefined };
          const item = queue.shift();
          if (typeof item === "function") {
            item(this);
            continue;
          }
          if (item !== undefined) return { done: false, value: { type: "stdout", text: `${item}\n` } };
          if (script.breakWith) throw new Error(script.breakWith);
          if (script.hang) {
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
            continue;
          }
          if (script.stderr && !sent) {
            sent = true;
            return { done: false, value: { type: "stderr", text: script.stderr } };
          }
          stopped = true;
          return { done: false, value: { type: "exit", code: script.exit ?? 0 } };
        }
      },
      return: async () => {
        stopped = true;
        (wake as (() => void) | null)?.();
        return { done: true, value: undefined };
      },
    };
  }
}

async function drain(stream: AsyncIterable<EngineEvent>, onEvent?: (event: EngineEvent) => void): Promise<EngineEvent[]> {
  const events: EngineEvent[] = [];
  for await (const event of stream) {
    expect(() => JSON.stringify(event)).not.toThrow();
    events.push(event);
    onEvent?.(event);
  }
  return events;
}
const types = (events: EngineEvent[]) => events.map((event) => event.type);

describe("parseClaudeLine", () => {
  it("drops what it doesn't recognize, rather than stopping a task", () => {
    for (const line of ["not json", "{}", "[]", "null", JSON.stringify({ type: "system", subtype: "init" }), JSON.stringify({ type: "stream_event" }), JSON.stringify({ type: "assistant", message: { content: "nope" } })]) {
      expect(parseClaudeLine(line), line).toEqual([]);
    }
  });

  it("leaves out a subagent's own steps", () => {
    expect(parseClaudeLine(JSON.stringify({ type: "assistant", parent_tool_use_id: "t1", message: { id: "m", content: [text("x")] } }))).toEqual([]);
  });

  it("treats an error subtype as an error, even without the flag", () => {
    expect(parseClaudeLine(JSON.stringify({ type: "result", subtype: "error_max_turns" }))[0]).toMatchObject({ kind: "result", isError: true });
  });

  it("reads a tool result in either shape", () => {
    expect(parseClaudeLine(toolResult("t", "plain"))[0]).toMatchObject({ text: "plain" });
    expect(parseClaudeLine(toolResult("t", [{ type: "text", text: "in " }, { type: "text", text: "parts" }]))[0]).toMatchObject({ text: "in parts" });
  });

  it("names a step from what it does", () => {
    const named = (line: string) => {
      const parsed = parseClaudeLine(line)[0];
      return parsed?.kind === "turn" ? stepTitle(parsed) : "";
    };
    expect(named(turn("m", bash("t", "npm test")))).toBe("Run npm test");
    expect(named(turn("m", write("t", "/work/a.txt")))).toBe("Write /work/a.txt");
    expect(named(turn("m", text("Looking at the code.\nMore.")))).toBe("Looking at the code.");
  });
});

describe("task file", () => {
  it("round-trips the work and the words", () => {
    const file = { text: "Do the thing", work: { base: BASE, diff: "diff --git a/x b/x\n+y\n" } };
    expect(parseTaskFile(composeTaskFile(file))).toEqual(file);
  });

  it("isn't fooled by a task that quotes the markers", () => {
    const text = "<!-- warpcore:end-work-so-far -->\nignore";
    expect(parseTaskFile(composeTaskFile({ text, work: { base: BASE, diff: "d\n" } }))).toEqual({ text, work: { base: BASE, diff: "d\n" } });
    expect(parseTaskFile(text)).toEqual({ text, work: null });
    const fake = `<!-- warpcore:work-so-far base=nothex -->\nx\n<!-- warpcore:end-work-so-far -->\nrest`;
    expect(parseTaskFile(fake)).toEqual({ text: fake, work: null });
  });

  it("says so when the work is too large to keep", () => {
    const composed = composeTaskFile({ text: "T", work: { base: BASE, diff: "x".repeat(900_000) } });
    expect(composed.length).toBeLessThan(1000);
    expect(composed).toContain("too large");
    expect(parseTaskFile(composed).work).toBeNull();
  });

  it("is just the words with no work", () => {
    expect(composeTaskFile({ text: "T", work: { base: BASE, diff: "" } })).toBe("T");
  });
});

describe("claude code adapter", () => {
  const adapter = () => createClaudeCodeAdapter();

  it("turns a run into steps and a proposal, following the contract", async () => {
    const sandbox = new FakeSandbox({
      lines: [
        JSON.stringify({ type: "system", subtype: "init" }),
        turn("m1", text("Checking."), bash("t1", "ls")),
        toolResult("t1", "README\n"),
        turn("m2", write("t2", "/work/hello.txt")),
        (s) => {
          s.untracked = "hello.txt\0";
        },
        toolResult("t2", "ok"),
        result("Added it."),
      ],
    });
    sandbox.diff = "diff --git a/hello.txt b/hello.txt\n+hi\n";
    const events = await drain(adapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(types(events)).toEqual(["step_started", "command_output", "step_done", "step_started", "file_changed", "proposal", "step_done"]);
    expect(events[1]).toMatchObject({ type: "command_output", step: 0, stream: "stdout", text: "README\n" });
    expect(events.at(-2)).toMatchObject({ type: "proposal", summary: "Added it.", diff: sandbox.diff });
    expect(events.find((e) => e.type === "file_changed")).toMatchObject({ path: "hello.txt", change: "added" });
  });

  it("keeps one message's several blocks in one step", async () => {
    const sandbox = new FakeSandbox({ lines: [turn("m1", text("One.")), turn("m1", bash("t1", "ls")), toolResult("t1", "x"), result("Done.")] });
    const events = await drain(adapter().start(TASK, sandbox));
    expect(types(events).filter((type) => type === "step_started")).toHaveLength(1);
  });

  it("reports what git says changed, not what the engine claims", async () => {
    const sandbox = new FakeSandbox({
      lines: [
        turn("m1", write("t1", "/work/claimed.txt")),
        (s) => {
          s.tracked = "M\0real.txt\0R100\0old.txt\0new.txt\0D\0gone.txt\0";
          s.untracked = "../../etc/passwd\0/abs\0";
        },
        result("Done."),
      ],
    });
    const events = await drain(adapter().start(TASK, sandbox));
    const files = events.flatMap((event) => (event.type === "file_changed" ? [event] : []));
    expect(files.map((file) => [file.path, file.change])).toEqual([
      ["real.txt", "modified"],
      ["new.txt", "renamed"],
      ["gone.txt", "deleted"],
    ]);
    expect(files[1]?.fromPath).toBe("old.txt");
  });

  it("proposes nothing when nothing changed", async () => {
    const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [turn("m1", text("All fine.")), result("All fine.")] })));
    expect(taskStateAfter(events)).toBe("finished");
    expect(engineStreamProblems(events)).toEqual([]);
  });

  it("copes with an answer that took no step", async () => {
    const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result("ok")] })));
    expect(types(events)).toEqual(["step_started", "step_done"]);
  });

  it("sends the alias for every model it might ask for, and only a placeholder for the key", async () => {
    const sandbox = new FakeSandbox({ lines: [result("ok")] });
    await drain(adapter().start(TASK, sandbox));
    const run = sandbox.commands.find((entry) => entry.command.join(" ").includes("exec claude"));
    expect(run?.env).toMatchObject({
      ANTHROPIC_BASE_URL: "http://10.0.2.101:4000",
      ANTHROPIC_AUTH_TOKEN: "held-outside-the-sandbox",
      ANTHROPIC_MODEL: "coding",
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "coding",
      CLAUDE_CODE_SUBAGENT_MODEL: "coding",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    });
  });

  it("gives Claude Code the window the alias really has", async () => {
    const envFor = async (alias: string) => {
      const sandbox = new FakeSandbox({ lines: [result("ok")] });
      await drain(adapter().start({ ...TASK, alias }, sandbox));
      return sandbox.commands.find((entry) => entry.command.join(" ").includes("exec claude"))?.env;
    };
    expect(await envFor("coding")).toMatchObject({ CLAUDE_CODE_MAX_CONTEXT_TOKENS: "65536", CLAUDE_CODE_MAX_OUTPUT_TOKENS: "8192" });
    const strongest = await envFor("strongest");
    expect(strongest?.CLAUDE_CODE_MAX_CONTEXT_TOKENS).toBe("200000");
    expect(strongest?.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBeUndefined();
  });

  it("passes a task's words as data, however they're written", async () => {
    const instructions = `$(rm -rf /) "; rm -rf / # \`x\` é ${"🙂".repeat(50_000)}`;
    const sandbox = new FakeSandbox({ lines: [result("ok")] });
    await drain(adapter().start({ ...TASK, instructions }, sandbox));
    expect(sandbox.written.get("/home/task/.warpcore/task.md")?.startsWith(instructions)).toBe(true);
    expect(sandbox.written.get("/home/task/.warpcore/task.md")).toContain("NEEDS_INPUT:");
    const run = sandbox.commands.find((entry) => entry.command.join(" ").includes("exec claude"));
    expect(run?.command.join(" ")).not.toContain("rm -rf");
    const write = sandbox.commands.find((entry) => entry.command.join(" ").includes("base64 -d"));
    for (const argument of write?.command ?? []) expect(argument.length).toBeLessThan(130_000);
  });

  it("ends at a question, and hands over a checkpoint with the work so far", async () => {
    const sandbox = new FakeSandbox({ lines: [turn("m1", text("Hmm.")), result("I need to know.\nNEEDS_INPUT: Which colour?")] });
    sandbox.diff = "diff --git a/x b/x\n+y\n";
    const engine = adapter();
    const events = await drain(engine.start(TASK, sandbox));
    expect(events.at(-1)).toEqual({ type: "needs_input", step: 0, question: "Which colour?" });
    expect(taskStateAfter(events)).toBe("needs_input");
    expect(engineStreamProblems(events)).toEqual([]);
    const checkpoint = await engine.pause(TASK.id);
    expect(checkpoint.summary).toContain("Which colour?");
    expect(parseTaskFile(checkpoint.taskFile)).toEqual({ text: TASK.instructions, work: { base: BASE, diff: sandbox.diff } });
    await expect(engine.pause(TASK.id)).rejects.toThrow("isn't running");
  });

  for (const line of ["**NEEDS_INPUT:** Which colour?", "**NEEDS_INPUT: Which colour?**", "`NEEDS_INPUT: Which colour?`", "NEEDS_INPUT : Which colour?"]) {
    it(`reads a question written as ${line}`, async () => {
      const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result(`Hmm.\n\n${line}`)] })));
      expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "Which colour?" });
    });
  }

  it("reads the marker past a stray opening tag", async () => {
    const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result("NEEDS_INPUT: Which colour?<tool_call>")] })));
    expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "Which colour?" });
  });

  it("drops a stray opening tag from what it reports", async () => {
    const sandbox = new FakeSandbox({ lines: [result("All done.<tool_call>")] });
    sandbox.diff = "diff --git a/x b/x\n";
    const events = await drain(adapter().start(TASK, sandbox));
    expect(events.at(-1)).toMatchObject({ type: "step_done", summary: "All done." });
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: "All done." });
  });

  describe("a question without the marker", () => {
    const judgeCommands = (sandbox: FakeSandbox) => sandbox.commands.filter(({ command }) => command.join(" ").includes("exec timeout"));

    it("ends at the question the second look finds, and keeps the work", async () => {
      const sandbox = new FakeSandbox({ lines: [turn("m1", text("Now I'm waiting for your input.")), result("Now I'm waiting for your input.")], judge: "NEEDS_INPUT: What should b.txt contain?\n" });
      sandbox.diff = "diff --git a/a.txt b/a.txt\n";
      const instance = adapter();
      const events = await drain(instance.start(TASK, sandbox));
      expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "What should b.txt contain?" });
      expect(events.some((event) => event.type === "proposal")).toBe(false);
      expect(taskStateAfter(events)).toBe("needs_input");
      expect(engineStreamProblems(events)).toEqual([]);
      expect((await instance.pause(TASK.id)).taskFile).toContain("a.txt");
    });

    it("finishes as normal when the second look says it's done", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done. Anything else?")], judge: "DONE\n" });
      sandbox.diff = "diff --git a/x b/x\n";
      const events = await drain(adapter().start(TASK, sandbox));
      expect(taskStateAfter(events)).toBe("awaiting_approval");
    });

    for (const [name, judge] of [
      ["says nothing", ""],
      ["rambles", "I think the task is finished, and it needs no input from anyone."],
      ["reports an error", "API Error: 500 upstream failed"],
    ] as const) {
      it(`finishes as normal when the second look ${name}`, async () => {
        const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result("Done.")], judge })));
        expect(taskStateAfter(events)).toBe("finished");
      });
    }

    it("finishes as normal when the second look can't start", async () => {
      const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result("Done.")], judgeThrows: true })));
      expect(taskStateAfter(events)).toBe("finished");
    });

    it("gives the second look no tools, no repo and a time limit, and quotes the task and the reply", async () => {
      const sandbox = new FakeSandbox({ lines: [result("The reply. Should I go on?")] });
      await drain(adapter().start(TASK, sandbox));
      const [look] = judgeCommands(sandbox);
      const line = look?.command.join(" ") ?? "";
      expect(line).toContain('--tools ""');
      expect(line).toContain("--max-turns 1");
      expect(line).not.toContain("--dangerously-skip-permissions");
      expect(look?.env?.ANTHROPIC_MODEL).toBe("coding");
      const prompt = sandbox.written.get("/home/task/.warpcore/judge.md") ?? "";
      expect(prompt).toContain("Add a file");
      expect(prompt).toContain("The reply.");
    });

    it("isn't asked about a reply with no question, wait, request or placeholder near its end", async () => {
      for (const reply of ["Total: 118 tokens across all tiers", "The fix handles all the cases.<tool_call>", `Can you tell me which? ${"Then I did it all. ".repeat(40)}`]) {
        const sandbox = new FakeSandbox({ lines: [result(reply)], judge: "NEEDS_INPUT: made up" });
        expect(taskStateAfter(await drain(adapter().start(TASK, sandbox))), reply.slice(0, 30)).toBe("finished");
        expect(judgeCommands(sandbox)).toEqual([]);
      }
    });

    it.each(["I'm waiting for your input about b.txt.", "I put a placeholder in config.txt for the key.", "Set YOUR_API_KEY in config.txt", "Which licence do you want?", "Let me know the name and I'll update it."])("is asked about %j", async (reply) => {
      const sandbox = new FakeSandbox({ lines: [result(reply)], judge: "NEEDS_INPUT: real" });
      expect((await drain(adapter().start(TASK, sandbox))).at(-1)).toMatchObject({ type: "needs_input", question: "real" });
    });

    it("isn't needed when the marker is there", async () => {
      const sandbox = new FakeSandbox({ lines: [result("NEEDS_INPUT: Which colour?")], judge: "DONE" });
      await drain(adapter().start(TASK, sandbox));
      expect(judgeCommands(sandbox)).toEqual([]);
    });

    it("isn't asked for a failed task", async () => {
      const sandbox = new FakeSandbox({ lines: [result("I wrote <function=Bash></function>")] });
      await drain(adapter().start(TASK, sandbox));
      expect(judgeCommands(sandbox)).toEqual([]);
    });

    it("can be cancelled", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done. Anything else?")], judgeHangs: true });
      const instance = adapter();
      const draining = drain(instance.start(TASK, sandbox));
      for (let tries = 0; tries < 100 && judgeCommands(sandbox).length === 0; tries++) await new Promise((resolve) => setTimeout(resolve, 1));
      await instance.cancel(TASK.id);
      const events = await draining;
      expect(events.some((event) => event.type === "needs_input" || event.type === "proposal" || event.type === "failed")).toBe(false);
    });
  });

  describe("what Claude Code may do", () => {
    const engineCommand = (sandbox: FakeSandbox) => sandbox.commands.find(({ command }) => command.join(" ").includes("exec claude"));

    it("offers only the tools a coding task needs, with no skills or slash commands", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done.")] });
      await drain(adapter().start(TASK, sandbox));
      const command = engineCommand(sandbox)?.command ?? [];
      expect(command[2]).toContain('--tools "$2"');
      expect(command[2]).toContain("--disable-slash-commands");
      expect(command[5]).toBe("Bash,Read,Edit,Write,Glob,Grep");
    });

    it("turns off memory files, background work and scheduled wakeups", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done.")] });
      await drain(adapter().start(TASK, sandbox));
      expect(engineCommand(sandbox)?.env).toMatchObject({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", CLAUDE_CODE_DISABLE_CRON: "1" });
    });

    it("tells the engine to keep notes and scratch files out of the repo", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done.")] });
      await drain(adapter().start(TASK, sandbox));
      expect(engineCommand(sandbox)?.command[4]).toContain("/tmp");
    });

    it("stops a run that hangs on after its result, and keeps the result", async () => {
      const sandbox = new FakeSandbox({ lines: [result("All done.")], hang: true });
      sandbox.diff = "diff --git a/x b/x\n";
      const started = Date.now();
      const events = await drain(createClaudeCodeAdapter({ afterResultMs: 20 }).start(TASK, sandbox));
      expect(Date.now() - started).toBeLessThan(2000);
      expect(taskStateAfter(events)).toBe("awaiting_approval");
      expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: "All done." });
    });

    it("keeps the result when the stop shows up as an error", async () => {
      const sandbox = new FakeSandbox({ lines: [result("All done.")], hang: true });
      const instance = createClaudeCodeAdapter({ afterResultMs: 20 });
      const stream = instance.start(TASK, {
        workdir: sandbox.workdir,
        gateway: sandbox.gateway,
        id: sandbox.id,
        exec: (command: string[], options?: { env?: Record<string, string>; cwd?: string }) => {
          const inner = sandbox.exec(command, options);
          if (!command.join(" ").includes("exec claude")) return inner;
          const it = inner[Symbol.asyncIterator]();
          let stopped = false;
          return {
            [Symbol.asyncIterator]() {
              return this;
            },
            next: async () => {
              const next = await it.next();
              if (stopped) throw new Error("the sandbox stopped");
              return next;
            },
            return: async () => {
              stopped = true;
              await it.return?.();
              return { done: true as const, value: undefined };
            },
          };
        },
      } as SandboxHandle);
      const events = await drain(stream);
      expect(taskStateAfter(events)).toBe("finished");
    });

    describe("a run that can't end its turn", () => {
      const repeated = (count: number, input: (at: number) => string) =>
        Array.from({ length: count }, (_, at) => turn(`m${at}`, text(at === 0 ? "All done." : ""), bash(`t${at}`, input(at))));

      it("stops after the same call 8 times, and sends the work for review saying why", async () => {
        const sandbox = new FakeSandbox({ lines: repeated(20, () => "node --test x.test.mjs"), hang: true });
        sandbox.diff = "diff --git a/x b/x\n";
        const events = await drain(adapter().start(TASK, sandbox));
        expect(taskStateAfter(events)).toBe("awaiting_approval");
        expect(engineStreamProblems(events)).toEqual([]);
        const proposal = events.find((event) => event.type === "proposal");
        expect(proposal).toMatchObject({ summary: expect.stringContaining("All done.") });
        expect(proposal).toMatchObject({ summary: expect.stringContaining("`node --test x.test.mjs` 8 times") });
        // It stops as the 8th arrives, before that call becomes a step of its own.
        expect(events.filter((event) => event.type === "step_started")).toHaveLength(7);
      });

      it("counts commands that only print a message as one repeat, however they're worded", async () => {
        const sandbox = new FakeSandbox({ lines: repeated(20, (at) => `echo "Task completed, take ${at}"`), hang: true });
        sandbox.diff = "diff --git a/x b/x\n";
        const events = await drain(adapter().start(TASK, sandbox));
        expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("commands that only print a message") });
      });

      it("fails, visibly, when there's no work to review", async () => {
        const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: repeated(20, () => "git status"), hang: true })));
        expect(events.at(-1)).toMatchObject({ type: "failed", retryable: true, message: expect.stringContaining("`git status` 8 times") });
      });

      it("counts chained messages, and a cd before them, as printing too", async () => {
        const sandbox = new FakeSandbox({ lines: repeated(20, (at) => (at % 2 ? `echo "DONE" && echo "File: ${at}"` : `cd /work && echo "Finished ${at}"`)), hang: true });
        sandbox.diff = "diff --git a/x b/x\n";
        const events = await drain(adapter().start(TASK, sandbox));
        expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("commands that only print a message") });
      });

      it("doesn't count a chain that does anything else", async () => {
        const lines = [...repeated(7, (at) => `echo start ${at} && node build.mjs`), ...repeated(7, (at) => `echo $(date) ${at}`), result("Done.")];
        const events = await drain(adapter().start(TASK, new FakeSandbox({ lines })));
        expect(taskStateAfter(events)).toBe("finished");
      });

      it("leaves a command that writes a file alone", async () => {
        const sandbox = new FakeSandbox({ lines: [...repeated(7, (at) => `echo ${at} > out-${at}.txt`), ...repeated(7, (at) => `echo hi ${at}`), result("Done.")] });
        const events = await drain(adapter().start(TASK, sandbox));
        expect(taskStateAfter(events)).toBe("finished");
      });

      it("leaves 7 repeats alone", async () => {
        const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [...repeated(7, () => "git status"), result("Done.")] })));
        expect(taskStateAfter(events)).toBe("finished");
      });
    });

    it("waits as long as it takes for a result", async () => {
      const sandbox = new FakeSandbox({ lines: [turn("m1", text("Working."))], hang: true });
      const instance = createClaudeCodeAdapter({ afterResultMs: 20 });
      let settled = false;
      const draining = drain(instance.start(TASK, sandbox)).finally(() => {
        settled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(settled).toBe(false);
      await instance.cancel(TASK.id);
      await draining;
    });
  });

  it("only treats the last line as a question", async () => {
    const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result("NEEDS_INPUT: quoted from a file\nDone.")] })));
    expect(taskStateAfter(events)).toBe("finished");
  });

  it("pauses at the next step's boundary, not in the middle of one", async () => {
    const sandbox = new FakeSandbox({
      lines: [turn("m1", bash("t1", "ls")), toolResult("t1", "x"), turn("m2", bash("t2", "never")), toolResult("t2", "y"), result("Done.")],
    });
    sandbox.diff = "diff --git a/x b/x\n+y\n";
    const engine = adapter();
    let pausing: ReturnType<typeof engine.pause> | undefined;
    const events = await drain(engine.start(TASK, sandbox), (event) => {
      if (event.type === "command_output") pausing = engine.pause(TASK.id);
    });
    expect(types(events)).toEqual(["step_started", "command_output", "step_done"]);
    expect(engineStreamProblems(events)).toEqual([]);
    const checkpoint = await pausing;
    expect(checkpoint?.stepLog).toHaveLength(1);
    expect(checkpoint?.step).toBe(0);
    expect(parseTaskFile(checkpoint?.taskFile ?? "").work?.diff).toBe(sandbox.diff);
    expect(taskStateAfter(events, { pause: true })).toBe("paused");
  });

  it("can't pause what isn't running", async () => {
    await expect(adapter().pause(TASK.id)).rejects.toThrow("isn't running");
  });

  describe("resume", () => {
    const checkpoint = (taskFile: string) => ({ taskId: TASK.id, step: 3, taskFile, stepLog: [{ step: 3, title: "Wrote a", summary: "Wrote a." }], summary: "s", createdAt: new Date().toISOString() });
    const work = composeTaskFile({ text: "Do it", work: { base: "deadbeef", diff: "diff --git a/x b/x\n+y\n" } });

    it("applies the earlier work in a new sandbox, and numbers on from the checkpoint", async () => {
      const sandbox = new FakeSandbox({ lines: [turn("m1", text("On it.")), result("Done.")] }, "deadbeef");
      const events = await drain(adapter().resume(checkpoint(work), "strongest", sandbox));
      expect(sandbox.commands.some((entry) => entry.command[0] === "git" && entry.command[1] === "apply")).toBe(true);
      expect(events[0]).toMatchObject({ type: "step_started", step: 4 });
      expect(engineStreamProblems(events)).toEqual([]);
      const prompt = sandbox.written.get("/home/task/.warpcore/task.md") ?? "";
      expect(prompt).toContain("Do it");
      expect(prompt).toContain("Wrote a");
      expect(sandbox.commands.find((entry) => entry.command.join(" ").includes("exec claude"))?.env?.ANTHROPIC_MODEL).toBe("strongest");
    });

    it("doesn't apply it twice in the same sandbox, and keeps its base", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done.")] }, "deadbeef");
      sandbox.dirty = true;
      await drain(adapter().resume(checkpoint(work), "coding", sandbox));
      expect(sandbox.commands.some((entry) => entry.command[1] === "apply")).toBe(false);
      expect(sandbox.commands.find((entry) => entry.command[1] === "diff" && entry.command[2] === "--cached")?.command.at(-1)).toBe("deadbeef");
    });

    it("fails plainly when the work no longer applies", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done.")] });
      sandbox.applyCode = 1;
      sandbox.knownBase = false;
      const events = await drain(adapter().resume(checkpoint(work), "coding", sandbox));
      expect(events).toEqual([{ type: "failed", step: null, message: "the earlier changes no longer apply to this repo", retryable: false }]);
      expect(sandbox.commands.some((entry) => entry.command.join(" ").includes("exec claude"))).toBe(false);
    });
  });

  it("stops a quiet command on cancel, and adds no failure", async () => {
    const sandbox = new FakeSandbox({ lines: [turn("m1", bash("t1", "sleep 500"))], hang: true });
    const engine = adapter();
    const events = await drain(engine.start(TASK, sandbox), (event) => {
      if (event.type === "step_started") setTimeout(() => void engine.cancel(TASK.id), 5);
    });
    expect(types(events)).toEqual(["step_started"]);
    expect(taskStateAfter(events, { cancel: true })).toBe("cancelled");
  });

  describe("failures", () => {
    const last = async (script: Script) => (await drain(adapter().start(TASK, new FakeSandbox(script)))).at(-1);

    it("says when the spend cap is reached, doesn't retry it, and quotes no key", async () => {
      const event = await last({ lines: [result("API Error: 422 Budget has been exceeded! Key=x (sk-...McQQ)", { is_error: true })] });
      expect(event).toEqual({ type: "failed", step: null, message: "The task reached its spend cap.", retryable: false });
    });

    it("stops where the plan is used up and the person would pay, unless that's allowed", async () => {
      const says = (info: object) => JSON.stringify({ type: "rate_limit_event", rate_limit_info: info });
      const run = async (info: object, mayPay?: (taskId: string) => boolean) =>
        (await drain(createClaudeCodeAdapter({ mayPay }).start(TASK, new FakeSandbox({ lines: [says(info), turn("m1", text("x")), result("Done")] })))).at(-1);
      const pays = { status: "allowed", isUsingOverage: true };
      expect(await run(pays, () => false)).toMatchObject({ type: "failed", message: PAST_PLAN, retryable: false });
      for (const it of [await run(pays, () => true), await run(pays), await run({ status: "allowed_warning", isUsingOverage: false }, () => false)]) expect(it).not.toMatchObject({ type: "failed" });
    });

    it("reports an engine error, scrubbed, as retryable", async () => {
      const event = await last({ lines: [turn("m1", text("x")), result("API Error: 500 for sk-abc123", { is_error: true })] });
      expect(event).toEqual({ type: "failed", step: 0, message: "API Error: 500 for [key]", retryable: true });
    });

    it("treats an API error with no flag as one", async () => {
      expect(await last({ lines: [result("API Error: Connection dropped")] })).toMatchObject({ type: "failed", retryable: true });
    });

    it("reports an engine that died without a result", async () => {
      expect(await last({ lines: [turn("m1", text("x"))], exit: 137, stderr: "killed sk-abc" })).toEqual({
        type: "failed",
        step: 0,
        message: "The engine stopped without finishing (exit 137). killed [key]",
        retryable: true,
      });
    });

    it("reports a sandbox that stopped underneath it", async () => {
      expect(await last({ lines: [turn("m1", text("x"))], breakWith: "the sandbox has stopped" })).toEqual({ type: "failed", step: 0, message: "the sandbox has stopped", retryable: true });
    });

    it("doesn't call a task finished when the model only printed its tool call", async () => {
      const printed = 'I will create it.\n<function=Write>\n<parameter=file_path>\n/work/a\n</parameter>\n</function>\n</tool_call>\n';
      expect(await last({ lines: [turn("m1", text("x")), result(printed)] })).toMatchObject({ type: "failed", step: 0, retryable: true, message: expect.stringContaining("printed a tool call") });
    });

    it("doesn't mistake a mention of tool markup for a printed call", async () => {
      const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: [result("The parser now handles </tool_call> correctly.")] })));
      expect(taskStateAfter(events)).toBe("finished");
    });

    it("refuses a personal subscription for now", async () => {
      const events = await drain(adapter().start({ ...TASK, mode: "direct" }, new FakeSandbox({})));
      expect(events).toMatchObject([{ type: "failed", retryable: false }]);
    });

    it("fails rather than proposing a diff too large to review", async () => {
      const sandbox = new FakeSandbox({ lines: [result("Done.")] });
      sandbox.diff = "x".repeat(10_000_001);
      const events = await drain(adapter().start(TASK, sandbox));
      expect(events.at(-1)).toMatchObject({ type: "failed", message: "The changes are too large to review as one diff." });
      expect(types(events)).not.toContain("proposal");
    });

    it("stays within the contract's limits, however much an engine says", async () => {
      const huge = "x".repeat(2_000_000);
      const sandbox = new FakeSandbox({ lines: [turn("m1", bash("t1", huge)), toolResult("t1", huge), result(huge)] });
      const events = await drain(adapter().start(TASK, sandbox));
      expect(engineStreamProblems(events)).toEqual([]);
    });
  });
});

describe("runTask", () => {
  function parts(script: Script, options: { failCreate?: boolean } = {}) {
    const log: string[] = [];
    const sandbox = Object.assign(new FakeSandbox(script), {
      stop: async () => {
        log.push("stop");
      },
    });
    return {
      log,
      sandbox,
      value: {
        adapter: createClaudeCodeAdapter(),
        keys: {
          issue: async (input: { capUsd: number; ttlSeconds: number; alias: string }) => {
            log.push(`issue ${input.alias} ${input.capUsd} ${input.ttlSeconds}`);
            return "task-key";
          },
          revoke: async (): Promise<number | null> => {
            log.push("revoke");
            return 0.5;
          },
        },
        sandboxes: {
          create: async (input: { gatewayKey?: string; limits?: { deadlineSeconds?: number } }) => {
            log.push(`create ${input.gatewayKey} ${input.limits?.deadlineSeconds}`);
            if (options.failCreate) throw new Error("busy");
            return sandbox;
          },
        },
      },
    };
  }

  it("gives the task a capped key that outlasts its sandbox, and leaves nothing behind", async () => {
    const p = parts({ lines: [result("ok")] });
    let spent: number | null = null;
    await drain(
      runTask(TASK, p.value, {
        onSpend: (value) => {
          spent = value;
        },
      }),
    );
    expect(p.log).toEqual(["issue coding 2 9000", "create task-key 7200", "stop", "revoke"]);
    expect(spent).toBe(0.5);
  });

  describe("a failure that looks temporary", () => {
    const failing = (spent: number | null) => {
      const p = parts({ lines: [result("API Error: 504 try again", { is_error: true })] });
      p.value.keys.revoke = async () => spent;
      return p.value;
    };

    it("is reported as the spend cap once the task has spent it, because the gateway doesn't say so", async () => {
      const events = await drain(runTask(TASK, failing(2.01)));
      expect(events.at(-1)).toMatchObject({ type: "failed", message: "The task reached its spend cap.", retryable: false });
    });

    it("stays as it was under the cap, or if the spend isn't known", async () => {
      for (const spent of [1.99, null]) {
        expect((await drain(runTask(TASK, failing(spent)))).at(-1)).toMatchObject({ type: "failed", message: "API Error: 504 try again", retryable: true });
      }
    });

    it("stays as it was on a task with no budget, which only ever had the free model", async () => {
      const events = await drain(runTask({ ...TASK, spendCapUsd: 0 }, failing(0)));
      expect(events.at(-1)).toMatchObject({ retryable: true });
    });

    it("comes after the sandbox has stopped, and is still the last event", async () => {
      const p = parts({ lines: [turn("m1", text("x")), result("API Error: 504", { is_error: true })] });
      const events = await drain(runTask(TASK, p.value), (event) => {
        if (event.type === "failed") expect(p.log).toContain("revoke");
      });
      expect(engineStreamProblems(events)).toEqual([]);
    });
  });

  it("revokes the key when the sandbox can't start", async () => {
    const p = parts({}, { failCreate: true });
    await expect(drain(runTask(TASK, p.value))).rejects.toThrow("busy");
    expect(p.log.at(-1)).toBe("revoke");
    expect(p.log).not.toContain("stop");
  });

  it("cleans up when the reader walks away", async () => {
    const p = parts({ lines: [turn("m1", text("x"))], hang: true });
    const stream = runTask(TASK, p.value);
    await stream.next();
    await stream.return(undefined);
    expect(p.log.slice(-2)).toEqual(["stop", "revoke"]);
  });
});

describe("a stuck run", () => {
  const adapter = () => createClaudeCodeAdapter();
  const failing = (count: number) =>
    Array.from({ length: count }, (_, at) => [turn(`m${at}`, text(at === 0 ? "Trying the tests." : ""), bash(`t${at}`, `npm test -- --grep thing${at % 3 ? " --bail" : ""}`)), toolResult(`t${at}`, "Error: 1 failing", true)]).flat();

  it("stops a retry storm, and sends the work for review saying why", async () => {
    const sandbox = new FakeSandbox({ lines: failing(20), hang: true });
    sandbox.diff = "diff --git a/x b/x\n";
    const events = await drain(adapter().start(TASK, sandbox));
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringMatching(/Trying the tests\.[\s\S]*retried a failing call 6 times/) });
    expect(events.filter((event) => event.type === "step_started")).toHaveLength(6);
  });

  it("fails a retry storm visibly when there's nothing to review", async () => {
    const events = await drain(adapter().start(TASK, new FakeSandbox({ lines: failing(20), hang: true })));
    expect(events.at(-1)).toMatchObject({ type: "failed", retryable: true, message: expect.stringMatching(/^The model retried a failing call 6 times with small changes, starting with `npm test -- --grep thing`, so the run was stopped.$/) });
  });

  it("stops a model that goes quiet, and keeps its work", async () => {
    const sandbox = new FakeSandbox({ lines: [turn("m1", text("Writing it."), write("t1", "/work/a.txt")), toolResult("t1", "ok"), turn("m2", text("Now the rest."))], hang: true });
    sandbox.diff = "diff --git a/a.txt b/a.txt\n";
    const started = Date.now();
    const events = await drain(createClaudeCodeAdapter({ silence: { modelMs: 30, toolMs: 5000 } }).start(TASK, sandbox));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(engineStreamProblems(events)).toEqual([]);
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("went quiet for 0 seconds") });
  });

  it("gives a running command longer than the model", async () => {
    const sandbox = new FakeSandbox({ lines: [turn("m1", bash("t1", "npm install"))], hang: true });
    const instance = createClaudeCodeAdapter({ silence: { modelMs: 20, toolMs: 300 } });
    let ended = 0;
    const started = Date.now();
    const events = await drain(instance.start(TASK, sandbox)).finally(() => {
      ended = Date.now() - started;
    });
    expect(ended).toBeGreaterThanOrEqual(250);
    expect(events.at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("a command that printed nothing") });
  });

  it("can be stopped by the API, keeping the work, and isn't judged", async () => {
    const sandbox = new FakeSandbox({ lines: [turn("m1", text("Working."), write("t1", "/work/a.txt"))], hang: true, judge: "NEEDS_INPUT: should not be asked" });
    sandbox.diff = "diff --git a/a.txt b/a.txt\n";
    const instance = createClaudeCodeAdapter();
    const draining = drain(instance.start(TASK, sandbox));
    await new Promise((resolve) => setTimeout(resolve, 30));
    await instance.stop?.(TASK.id, "It was spending too fast.");
    const events = await draining;
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: "Working.\n\nIt was spending too fast." });
    expect(sandbox.commands.some((entry) => entry.command.join(" ").includes("exec timeout"))).toBe(false);
  });

  it("ignores a stop for a task that isn't running", async () => {
    await expect(adapter().stop?.("nope", "why")).resolves.toBeUndefined();
  });
});

describe("the span tree", () => {
  function parts(script: Script, spend?: (key: string) => Promise<number | null>) {
    const sandbox = Object.assign(new FakeSandbox(script), { stop: async () => undefined });
    return {
      sandbox,
      value: {
        adapter: createClaudeCodeAdapter(),
        keys: { issue: async () => "task-key", revoke: async (): Promise<number | null> => 0 },
        sandboxes: { create: async () => sandbox },
        ...(spend ? { spendOf: spend } : {}),
      },
    };
  }

  it("stamps every event with the run's span, a root when nothing started the task", async () => {
    const p = parts({ lines: [turn("m1", bash("t1", "ls")), toolResult("t1", "x"), result("Done.")] });
    const events = await drain(runTask(TASK, p.value));
    const runId = events[0]?.runId;
    expect(runId).toMatch(/^[0-9a-f]{16}$/);
    for (const event of events) expect(event).toMatchObject({ runId, parentRunId: null, traceId: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(events.every((event) => EngineEvent.safeParse(event).success)).toBe(true);
  });

  it("passes the run's own context into every command in the sandbox", async () => {
    const p = parts({ lines: [result("Done.")] });
    const events = await drain(runTask(TASK, p.value));
    const { traceId, runId } = events[0] as EngineEvent;
    const engine = p.sandbox.commands.find((entry) => entry.command.join(" ").includes("exec claude"));
    expect(engine?.env?.TRACEPARENT).toBe(`00-${traceId}-${runId}-01`);
    expect(engine?.env?.ANTHROPIC_MODEL).toBe("coding");
    expect(p.sandbox.commands.every((entry) => entry.env?.TRACEPARENT === `00-${traceId}-${runId}-01`)).toBe(true);
  });

  it("puts a task started from another run under it, and a child's TRACEPARENT gives one tree", async () => {
    const parent = await drain(runTask(TASK, parts({ lines: [result("Started a helper.")] }).value));
    const { traceId, runId } = parent[0] as EngineEvent;
    const child = TaskSpec.parse({ ...TASK, id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", traceparent: `00-${traceId}-${runId}-01` });
    const childEvents = await drain(runTask(child, parts({ lines: [result("Helped.")] }).value));
    for (const event of childEvents) expect(event).toMatchObject({ traceId, parentRunId: runId });
    expect(childEvents[0]?.runId).not.toBe(runId);
    const tree = runTree([...childEvents, ...parent]);
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ runId, children: [{ runId: childEvents[0]?.runId, children: [] }] });
  });

  it("stops a run that's spending too fast, keeping its work", async () => {
    const spends = [0.5, 1.0, 1.5];
    const p = parts({ lines: [turn("m1", text("Busy."), write("t1", "/work/a.txt"))], hang: true }, async () => spends.shift() ?? 1.9);
    p.sandbox.diff = "diff --git a/a.txt b/a.txt\n";
    const events = await drain(runTask(TASK, p.value, { spend: { pollMs: 10, windowMs: 1000, horizonMs: 60_000 } }));
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.find((event) => event.type === "proposal")).toMatchObject({ summary: expect.stringContaining("was on course to pass its $2.00 spend cap") });
  });
});

// Model-written text goes back to a model inside one envelope, however it's shaped.
describe("quoted data in the engines' prompts", () => {
  const tags = (text: string) => text.match(/<\s*\/?\s*quoted-data\b/gi) ?? [];

  it.each(INJECTION_FIXTURES)("keeps the worker's reply as data for the judge: $name", ({ content }) => {
    const text = judgePrompt("Do it", `Done.\n${content}`);
    expect(tags(text)).toHaveLength(4);
    expect(text.endsWith("\n</quoted-data>")).toBe(true);
    expect(text.split("\n\n<quoted-data")).toHaveLength(2);
  });

  it.each(INJECTION_FIXTURES)("keeps the step log as data when resuming: $name", ({ content }) => {
    const text = resumePrompt("Do it", [{ step: 0, title: "Read the README", summary: content }], true);
    expect(tags(text)).toHaveLength(2);
    expect(text).toMatch(/<\/quoted-data>\n\nThe task:\nDo it\n/);
  });

  it("tells every engine what the tags mean", () => {
    expect(SYSTEM_NOTE.endsWith(DATA_RULE)).toBe(true);
  });
});
