import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskSpec, engineStreamProblems, taskStateAfter, type EngineAdapter, type EngineEvent } from "@warpcore/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCodexAdapter } from "../../engines/codex";
import { runTask } from "../../engines/run-task";
import { createWorkers, NO_AGENT } from "./agents";
import { createComputer, NO_CODEX } from "./computer";

/** Stands in for Codex: says whether its limits held, does what DO says in the folder it's in, and prints what the real one prints. */
const CODEX = `#!${process.execPath}
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const args = process.argv.slice(2);
const note = (kind) => fs.appendFileSync(process.env.SEEN, JSON.stringify({ kind, args, prompt: fs.readFileSync(0, "utf8"), cwd: process.cwd(), env: process.env }) + "\\n");
if (args[0] === "sandbox") { note("try"); console.log(process.env.TRY || "held"); process.exit(0); }
if (!args.includes("--json")) { note("judge"); console.log("NEEDS_INPUT: Which name?"); process.exit(0); }
note("work");
const say = (it) => console.log(JSON.stringify(it));
say({ type: "item.started", item: { id: "1", type: "command_execution", command: "do" } });
execSync(process.env.DO || "true", { stdio: "ignore" });
say({ type: "item.completed", item: { id: "1", type: "command_execution", command: "do", aggregated_output: "ok", exit_code: 0, status: "completed" } });
say({ type: "item.completed", item: { id: "2", type: "agent_message", text: process.env.SAY || "Done." } });
say({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 } });
`;
type Heard = { kind: string; args: string[]; prompt: string; cwd: string; env: Record<string, string> };

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function setUp(env: Record<string, string> = {}, { signedIn = true, platform = "linux" as NodeJS.Platform } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "codex-work-"));
  const file = join(dir, "codex");
  writeFileSync(file, CODEX);
  chmodSync(file, 0o755);
  const seen = join(dir, "seen");
  const root = join(dir, "tasks");
  const computer = createComputer(root, {
    claude: () => null,
    chatGpt: async () => (signedIn ? { file, home: join(dir, "home") } : null),
    find: async (name) => (name === "git" ? "git" : null),
    platform,
    env: { SEEN: seen, ...env },
  });
  stops.push(computer.stop);
  const onUsed = vi.fn();
  const adapter = createWorkers({ chatgpt: { adapter: createCodexAdapter({ place: computer.chatGpt.place, onUsed }), blocked: computer.chatGpt.blocked } }, () => ["claude-code", "chatgpt"]);
  const run = async () => {
    const events: EngineEvent[] = [];
    const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "strongest", instructions: "Say hi", repo: null });
    for await (const event of runTask(task, { adapter, sandboxes: computer.sandboxes, keys: { issue: async () => "", revoke: async () => null } })) events.push(event);
    return events;
  };
  return { dir, root, run, onUsed, heard: () => readFileSync(seen, "utf8").trim().split("\n").map((it) => JSON.parse(it) as Heard) };
}

describe.runIf(process.platform !== "win32")("ChatGPT working in a repo on this computer", () => {
  it("hands back a diff, counts what it used, and leaves nothing behind", async () => {
    const t = setUp({ DO: "echo new > new.txt" });
    const events = await t.run();
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.find((it) => it.type === "proposal")?.diff).toContain("b/new.txt");
    expect(t.onUsed).toHaveBeenCalledExactlyOnceWith([{ model: "auto", inputTokens: 100, outputTokens: 7, costUsd: null }]);
    expect(readdirSync(t.root)).toEqual([]);
  });

  it("tries its limits first, then works held in by the same ones", async () => {
    vi.stubEnv("MY_API_TOKEN", "x");
    const t = setUp();
    await t.run();
    vi.unstubAllEnvs();
    const [tried, work] = t.heard();
    expect(tried!.kind).toBe("try");
    // The sign-in it must not be able to read.
    expect(tried!.args).toContain(join(t.dir, "home", "auth.json"));
    const said = work!.args.join("\n");
    expect(work!.args).toEqual(expect.arrayContaining(["exec", "--ignore-user-config", "--ignore-rules", "--ephemeral", 'approval_policy="never"', 'default_permissions="warpcore"', "features.network_proxy=true", 'model_reasoning_effort="high"']));
    const limits = (it: Heard) => it.args.filter((arg) => /^(permissions|default_permissions)/.test(arg));
    expect(limits(work!)).toEqual(limits(tried!));
    expect(limits(work!).join()).toContain('{"registry.npmjs.org"="allow"}');
    expect(limits(work!).join()).not.toContain(join(t.dir, "home"));
    expect(said).not.toMatch(/bypass|danger|--trust/);
    // What current models run commands through has to stay on.
    expect(said).not.toMatch(/features\.(code_mode_host|shell_tool|unified_exec)=false/);
    expect(work!.prompt).toContain("Say hi");
    expect(work!.cwd).toContain("/tasks/task-");
    expect(work!.env).not.toHaveProperty("MY_API_TOKEN");
    expect(work!.env.CODEX_HOME).toBe(join(t.dir, "home"));
  });

  it("doesn't start when its limits don't hold, or on Windows", async () => {
    for (const t of [setUp({ TRY: "no" }), setUp({}, { platform: "win32" })]) {
      expect(await t.run()).toMatchObject([{ type: "failed", message: NO_CODEX, retryable: false }]);
    }
  });

  it("says who to sign in to when nobody can work", async () => {
    expect(await setUp({}, { signedIn: false }).run()).toMatchObject([{ type: "failed", message: NO_AGENT }]);
  });

  it("looks again at a reply that may be a question, with nothing it can run", async () => {
    const t = setUp({ SAY: "Let me know which name you want." });
    expect((await t.run()).at(-1)).toMatchObject({ type: "needs_input", question: "Which name?" });
    const judge = t.heard().at(-1)!;
    expect(judge.kind).toBe("judge");
    expect(judge.args).toEqual(expect.arrayContaining(["features.shell_tool=false", "features.unified_exec=false", "features.code_mode_host=false"]));
  });
});

describe("who works", () => {
  const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "coding", instructions: "Go", repo: null });
  const sandbox = {} as Parameters<EngineAdapter["start"]>[1];
  const worker = (name: string, blocked: string | null) => ({
    blocked: async () => blocked,
    adapter: {
      start: async function* () {
        yield { type: "step_started", step: 0, title: name } as EngineEvent;
      },
      pause: vi.fn(async () => ({ by: name })),
      cancel: vi.fn(async () => undefined),
    } as unknown as EngineAdapter,
  });
  const first = async (it: EngineAdapter) => {
    for await (const event of it.start(task, sandbox)) return event;
  };

  it("is the first in the person's order that can, and is the one asked to pause or stop", async () => {
    const a = worker("a", "a can't");
    const b = worker("b", null);
    const it = createWorkers({ a, b }, () => ["ollama", "a", "b"]);
    await expect(it.pause(task.id)).rejects.toThrow();
    expect(await first(it)).toMatchObject({ title: "b" });
    expect(await it.pause(task.id)).toEqual({ by: "b" });
    await it.cancel(task.id);
    expect(b.adapter.cancel).toHaveBeenCalled();
    expect(a.adapter.cancel).not.toHaveBeenCalled();
    expect(await first(createWorkers({ a }, () => ["a"]))).toMatchObject({ type: "failed", message: "a can't" });
  });
});
