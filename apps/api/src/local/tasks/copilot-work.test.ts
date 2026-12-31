import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskSpec, engineStreamProblems, taskStateAfter, type EngineEvent } from "@warpcore/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCodexAdapter } from "../../engines/codex";
import { copilotReader } from "../../engines/copilot";
import { runTask } from "../../engines/run-task";
import { copilotStandIn } from "../models/copilot-stand-in";
import { createWorkers } from "./agents";
import { createComputer, noCodex } from "./computer";

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});
type Heard = { made: { workingDirectory: string; model: string; systemMessage: { mode: string; content: string }; tools: { availableTools: string[] }; permissions: { sandbox: Record<string, unknown> } }; prompt: string; env: Record<string, string> };

function setUp(env: Record<string, string> = {}, { platform = "linux" as NodeJS.Platform, signedIn = true, withApps = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "copilot-work-"));
  const folder = join(dir, "own");
  mkdirSync(join(folder, "home"), { recursive: true });
  if (signedIn) writeFileSync(join(folder, "home", "config.json"), "{}");
  const seen = join(dir, "seen");
  const computer = createComputer(join(dir, "tasks"), { claude: () => null, copilot: async () => ({ file: copilotStandIn(dir), folder }), find: async (name) => (name === "git" ? "git" : null), platform, withApps, env: { SEEN: seen, ...env } });
  stops.push(computer.stop);
  const onUsed = vi.fn();
  const adapter = createWorkers({ copilot: { adapter: createCodexAdapter({ place: computer.copilot.place, reader: copilotReader, onUsed }), blocked: computer.copilot.blocked } }, () => ["copilot"]);
  const run = async () => {
    const events: EngineEvent[] = [];
    const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "coding", instructions: "Say hi", repo: null });
    for await (const event of runTask(task, { adapter, sandboxes: computer.sandboxes, keys: { issue: async () => "", revoke: async () => null } })) events.push(event);
    return events;
  };
  return { dir, folder, run, onUsed, computer, heard: () => readFileSync(seen, "utf8").trim().split("\n").map((it) => JSON.parse(it) as Heard) };
}

describe.runIf(process.platform !== "win32")("GitHub Copilot working in a repo on this computer", () => {
  it("tries its limits first, then hands back a diff, and leaves only the work", async () => {
    const t = setUp({ DO: "echo new > new.txt; echo made" });
    const events = await t.run();
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.find((it) => it.type === "proposal")?.diff).toContain("b/new.txt");
    expect(events.find((it) => it.type === "command_output")).toMatchObject({ stream: "stdout", text: "made" });
    expect(t.onUsed).toHaveBeenCalledExactlyOnceWith([{ model: "gpt-test", inputTokens: 100, outputTokens: 7, costUsd: null }]);
    expect(readdirSync(join(t.dir, "tasks", readdirSync(join(t.dir, "tasks"))[0]!)).sort()).toEqual(["review.git", "whole.json", "work"]);
    await vi.waitFor(() => expect(readdirSync(join(t.folder, "home", "session-state"))).toEqual([]));

    const [tried, work] = t.heard();
    expect(tried!.made.model).toBe("warpcore/try");
    expect(work!.made).toMatchObject({ model: "auto", systemMessage: { mode: "append" } });
    expect(work!.made.permissions.sandbox).toEqual(tried!.made.permissions.sandbox);
    expect(work!.made.permissions.sandbox).toMatchObject({
      enabled: true,
      allowBypass: false,
      allowDevToolAccess: false,
      auth: { git: false, gh: false },
      userPolicy: { filesystem: { readwritePaths: [work!.made.workingDirectory, expect.stringMatching(/scratch$/)], deniedPaths: [t.folder] }, network: { allowLocalNetwork: false, allowedHosts: ["registry.npmjs.org"] }, seatbelt: { keychainAccess: false } },
    });
    expect(work!.prompt).toContain("Say hi");
    expect(work!.env.TMPDIR).toMatch(/scratch$/);
  });

  it("reaches the person's apps, and says when it used one", async () => {
    const t = setUp({}, { withApps: true });
    t.computer.equip(async () => ({ note: "Apps are here.", tools: [{ name: "find_tools", description: "Finds.", inputSchema: {}, use: async () => ({ text: "" }) }] }));
    await t.run();
    const { made } = t.heard().at(-1)! as unknown as { made: { mcp: { servers: Record<string, object> }; tools: { availableTools: string[] }; systemMessage: { content: string } } };
    expect(made.mcp.servers).toEqual({ warpcore: { type: "http", url: expect.stringContaining("http://127.0.0.1:"), headers: { Authorization: expect.stringMatching(/^Bearer ./) }, tools: ["find_tools"] } });
    expect(made.tools.availableTools).toContain("warpcore-find_tools");
    expect(made.systemMessage.content).toContain("Apps are here.");

    const read = copilotReader();
    const line = (type: string, data: object) => read(JSON.stringify({ type, data }));
    expect(line("tool.execution_start", { toolCallId: "1", toolName: "warpcore-use_tool", arguments: { name: "notion_search" } })).toMatchObject({ type: "item.started", item: { type: "mcp_tool_call", tool: "use_tool" } });
    expect(line("tool.execution_complete", { toolCallId: "1", success: true })).toMatchObject({ type: "item.completed", item: { type: "mcp_tool_call", status: "completed" } });
  });

  it("doesn't start when a command isn't held in, or on Windows", async () => {
    for (const t of [setUp({ WAY: "loose" }), setUp({ WAY: "open" }), setUp({}, { platform: "win32" })]) {
      expect(await t.run()).toMatchObject([{ type: "failed", message: noCodex("GitHub Copilot"), retryable: false }]);
    }
  });

  it("stops when a command runs outside the sandbox after all, at the plan's limit, and when it's signed out", async () => {
    expect((await setUp({ WAY: "loosens" }).run()).at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("limits stopped holding") });
    expect((await setUp({ WAY: "limit" }).run()).at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("You've used your plan.") });
    expect((await setUp({}, { signedIn: false }).run()).at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("signed out") });
  });

  it("looks again at a reply that may be a question, with nothing it can run", async () => {
    const t = setUp({ SAY: "Let me know which name you want." });
    expect((await t.run()).at(-1)).toMatchObject({ type: "needs_input", question: "Which name?" });
    expect(t.heard().at(-1)!.made.tools.availableTools).toEqual([]);
  });
});

describe("what Copilot says while it works", () => {
  it("reads a file it changed, and skips what it doesn't know", () => {
    const read = copilotReader();
    const line = (type: string, data: object) => read(JSON.stringify({ type, data }));
    expect(line("tool.execution_complete", { toolCallId: "1", success: true, fileEdits: [{ path: "/w/a.txt", kind: "edit" }] })).toMatchObject({ type: "item.completed", item: { type: "file_change", changes: [{ path: "/w/a.txt", kind: "edit" }] } });
    expect(line("tool.execution_complete", { toolCallId: "2", success: true, result: { content: "read" } })).toBeNull();
    expect(line("something.new", {})).toBeNull();
    expect(read("not json")).toBeNull();
  });

  it("leaves out what Copilot adds under a command for its model", () => {
    const read = copilotReader();
    read(JSON.stringify({ type: "tool.execution_start", data: { toolCallId: "1", toolName: "bash", arguments: { command: "x" } } }));
    const content = "no\n<shellId: 1 completed with exit code 1>\n<this failure may be caused by the active sandbox policy. Do not attempt workarounds.>";
    expect(read(JSON.stringify({ type: "tool.execution_complete", data: { toolCallId: "1", success: true, result: { content }, shellExecution: { exitCode: 1 } } }))).toMatchObject({ item: { aggregated_output: "no", exit_code: 1 } });
  });
});
