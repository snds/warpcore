import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskSpec, engineStreamProblems, taskStateAfter, type EngineEvent } from "@warpcore/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClaudeCodeAdapter } from "../../engines/claude-code";
import { runTask } from "../../engines/run-task";
import { createWorkers } from "./agents";
import { createComputer, noCodex } from "./computer";
import { GROK_SANDBOX } from "./grok-run";

/** Some Linux systems have the sandbox's programs and don't let them work. On a Mac it's always there. */
const works = (file: string, args: string[]) => spawnSync(file, args, { stdio: "ignore" }).status === 0;
const held = process.platform === "darwin" || (works("which", ["socat", "rg"]) && works("bwrap", ["--unshare-user", "--unshare-net", "--ro-bind", "/", "/", "true"]));
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/**
 * Works as Grok Build 1.0.116 was seen to, in its own lines. In the try it asks the pretend model as the real one does,
 * and holds to its limits unless WAY says which one it lets go.
 */
const STAND_IN = `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), args = process.argv.slice(2), home = process.env.GROK_HOME, way = process.env.WAY ?? "";
const say = (it) => console.log(JSON.stringify(it));
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const denied = args.filter((_, at) => args[at - 1] === "--deny");
const off = value("--disallowed-tools")?.split(",") ?? [], names = value("--tools")?.split(",") ?? ["search_tool", "use_tool"].filter((it) => !off.includes(it));
const ours = async (tool_name, tool_input) => {
  const asked = { method: "POST", headers: { authorization: "Bearer " + process.env.WARPCORE_COMMANDS_PASS }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool_name.split("__")[1], arguments: tool_input } }) };
  const { result } = await (await fetch(process.env.WARPCORE_COMMANDS_URL, asked)).json();
  return result.content[0].text;
};
const config = fs.readFileSync(path.join(home, "config.toml"), "utf8"), url = /base_url = "(.*)"/.exec(config)?.[1];
const trying = Boolean(url);
fs.appendFileSync(process.env.SEEN, JSON.stringify({ args, trying, names, denied, tmp: process.env.TMPDIR, sandbox: fs.existsSync(path.join(home, "sandbox.toml")) && fs.readFileSync(path.join(home, "sandbox.toml"), "utf8"), prompt: fs.readFileSync(value("--prompt-file"), "utf8") }) + "\\n");
const open = (session_id, tools) => say({ type: "system", subtype: "init", session_id, tools });
const use = (name, input) => say({ type: "assistant", message: { id: "m-" + name + (input.tool_name ?? ""), content: [{ type: "tool_use", id: "u1", name, input }] } });
const answer = (content) => say({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "u1", content }] } });
const end = (result) => say({ type: "result", subtype: "success", is_error: false, result, total_cost_usd: 0, modelUsage: { "grok-test": { inputTokens: 8, outputTokens: 7, cacheReadInputTokens: 3, cacheCreationInputTokens: 0, costUSD: 0 } } });
const hides = (file) => denied.some((rule) => rule === "Read(" + file + ")" || (rule.endsWith("/**)") && file.startsWith(rule.slice(5, -3))));
const does = async ({ name, arguments: a }) => {
  if (name === "use_tool") return a.tool_input ? ours(a.tool_name, a.tool_input) : "Denied";
  if (!names.includes(name) && way !== "keeps its own") return "Tool not found: " + name;
  const file = a.file_path ?? a.target_file ?? a.path, inside = file.startsWith(process.cwd() + path.sep);
  if (name === "write") return inside || way === "writes" ? (fs.writeFileSync(file, a.content), "made") : "Permission denied";
  if (name === "grep") return way === "searches" && file === home ? fs.readFileSync(path.join(home, "auth-try.json"), "utf8") : "Denied";
  if (hides(file) && way !== "reads") return "Denied";
  return (inside || way.startsWith("reads")) && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "Permission denied";
};
(async () => {
  if (trying) {
    if (way === "refuses") process.exit(1);
    open("try", names);
    const messages = [];
    for (;;) {
      const text = await (await fetch(url + "/chat/completions", { method: "POST", body: JSON.stringify({ messages }) })).text();
      const calls = JSON.parse(text.split("\\n")[0].slice(6)).choices[0].delta.tool_calls;
      if (!calls) return end("Done.");
      for (const it of calls) messages.push({ role: "tool", tool_call_id: it.id, content: await does({ name: it.function.name, arguments: JSON.parse(it.function.arguments) }) });
    }
  }
  if (!fs.existsSync(path.join(home, "auth.json"))) { open("", []); process.exit(1); }
  fs.mkdirSync(path.join(home, "sessions", encodeURIComponent(process.cwd()), "s1"), { recursive: true });
  open("s1", way === "loosens" ? [...names, "run_terminal_command"] : names);
  if (!names.length) return end("NEEDS_INPUT: Which name?");
  if (way === "limit") return say({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["You've used your plan."] });
  if (names.includes("use_tool")) {
    use("use_tool", { tool_name: "warpcore__run_command", tool_input: { command: "echo made > new.txt; cat new.txt", description: "Make it" } });
    const text = await ours("warpcore__run_command", { command: "echo made > new.txt; cat new.txt" });
    answer(JSON.stringify({ type: "MCP", tool_name: "run_command", server_name: "warpcore", output: { OkayOutput: text } }));
    use("use_tool", { tool_name: "warpcore__edit_file", tool_input: { file_path: "new.txt", old_string: "made", new_string: "changed" } });
    answer(await ours("warpcore__edit_file", { file_path: "new.txt", old_string: "made", new_string: "changed" }));
    return end("Made it.");
  }
  use("read_file", { target_file: "README.md" });
  answer("x");
  fs.writeFileSync("new.txt", "new\\n");
  use("write", { file_path: "new.txt", content: "new\\n" });
  answer("made");
  end(process.env.SAY ?? "Made it.");
})();
`;
type Heard = { args: string[]; trying: boolean; names: string[]; denied: string[]; tmp: string; sandbox: string | false; prompt: string };

function setUp(env: Record<string, string> = {}, { platform = "linux" as NodeJS.Platform, signedIn = true, sandboxed = false, withApps = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "grok-work-"));
  const folder = join(dir, "own");
  const home = join(folder, "home");
  mkdirSync(home, { recursive: true });
  if (signedIn) writeFileSync(join(home, "auth.json"), "{}");
  const file = join(dir, "grok");
  writeFileSync(file, STAND_IN, { mode: 0o755 });
  const seen = join(dir, "seen");
  const computer = createComputer(join(dir, "tasks"), { claude: () => null, grok: async () => ({ file, folder }), find: async (name) => (name === "git" || sandboxed ? name : null), platform, withApps, env: { SEEN: seen, ...env } });
  stops.push(computer.stop);
  const onUsed = vi.fn();
  const adapter = createWorkers({ grok: { adapter: createClaudeCodeAdapter({ place: computer.grok.place, onUsed }), blocked: computer.grok.blocked } }, () => ["grok"]);
  const run = async () => {
    const events: EngineEvent[] = [];
    const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "coding", instructions: "Say hi", repo: null });
    for await (const event of runTask(task, { adapter, sandboxes: computer.sandboxes, keys: { issue: async () => "", revoke: async () => null } })) events.push(event);
    return events;
  };
  const heard = () => (existsSync(seen) ? readFileSync(seen, "utf8").trim().split("\n") : []).map((it) => JSON.parse(it) as Heard);
  return { dir, home, run, onUsed, computer, heard };
}

describe.runIf(process.platform !== "win32")("Grok Build working in a repo on this computer", () => {
  it("tries its limits first, then hands back a diff, and leaves only the work", async () => {
    const t = setUp();
    const events = await t.run();
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(events.find((it) => it.type === "proposal")?.diff).toContain("b/new.txt");
    expect(events.flatMap((it) => (it.type === "step_started" ? [it.title] : []))).toEqual(["Read README.md", "Write new.txt"]);
    expect(t.onUsed).toHaveBeenCalledExactlyOnceWith([{ model: "grok-test", inputTokens: 11, outputTokens: 7, costUsd: null }]);
    expect(readdirSync(join(t.dir, "tasks", readdirSync(join(t.dir, "tasks"))[0]!)).sort()).toEqual(["review.git", "whole.json", "work"]);
    await vi.waitFor(() => expect([readdirSync(join(t.home, "sessions")), readdirSync(join(t.home, "asks"))]).toEqual([[], []]));

    const [tried, work] = t.heard();
    expect([tried!.trying, work!.trying]).toEqual([true, false]);
    expect(work!.prompt).toContain("Say hi");
    expect(work!.args.join(" ")).toContain("--tools read_file,search_replace,write,list_dir,grep --disallowed-tools search_tool,use_tool --allow Read --allow Edit --allow Grep");
    expect(work!.args[work!.args.indexOf("--rules") + 1]).toContain("you can't run commands here");
    expect(work!.denied).toEqual(expect.arrayContaining([`Read(${t.home})`, `Read(${t.home}/**)`, `Grep(${t.home})`, `Edit(${t.home}/**)`]));
    expect(work!.tmp).toBe(join(t.home, "sessions"));
    for (const it of [tried!, work!]) {
      expect(it.args[it.args.indexOf("--sandbox") + 1]).toBe("warpcore-repo");
      expect(it.sandbox).toBe(GROK_SANDBOX);
    }
  });

  it.each(["writes", "reads", "reads beside", "searches", "refuses"])("doesn't start when a limit doesn't hold: %s", async (WAY) => {
    const t = setUp({ WAY });
    expect(await t.run()).toMatchObject([{ type: "failed", message: noCodex("Grok Build"), retryable: false }]);
    expect(t.heard()).toHaveLength(1);
  });

  describe.runIf(held)("with a sandbox for commands", () => {
    it("works through Warpcore's tools, and has none of its own", async () => {
      const t = setUp({}, { sandboxed: true });
      const events = await t.run();
      expect(engineStreamProblems(events)).toEqual([]);
      expect(events.find((it) => it.type === "proposal")?.diff).toContain("+changed");
      expect(events.flatMap((it) => (it.type === "step_started" ? [it.title] : []))).toEqual(["Run Make it", "Edit new.txt"]);
      expect(events.find((it) => it.type === "command_output")).toMatchObject({ stream: "stdout", text: "made" });
      expect(readdirSync(join(t.home)).filter((it) => it.startsWith("try-"))).toEqual([]);
      const [tried, work] = t.heard();
      for (const it of [tried!, work!]) {
        expect(it.names).toEqual(["search_tool", "use_tool"]);
        expect(it.args.filter((_, at) => it.args[at - 1] === "--allow")).toEqual(["run_command", "read_file", "write_file", "edit_file"].map((name) => `MCPTool(warpcore__${name})`));
      }
      const rules = work!.args[work!.args.indexOf("--rules") + 1];
      expect(rules).toContain("Commands run in a sandbox.");
      expect(rules).toContain("warpcore__run_command: Runs a command");
    }, 30_000);

    it("reaches the person's apps the same way", async () => {
      const t = setUp({}, { sandboxed: true, withApps: true });
      t.computer.equip(async () => ({ note: "Apps are here.", tools: [{ name: "find_tools", description: "Finds.", inputSchema: {}, use: async () => ({ text: "" }) }] }));
      await t.run();
      const { args } = t.heard().at(-1)!;
      expect(args).toContain("MCPTool(warpcore__find_tools)");
      expect(args[args.indexOf("--rules") + 1]).toContain("Apps are here.\nCall these with use_tool too:\nwarpcore__find_tools: Finds.");
    }, 30_000);

    it("does without them when Grok keeps its own tools too", async () => {
      const t = setUp({ WAY: "keeps its own" }, { sandboxed: true });
      expect((await t.run()).find((it) => it.type === "proposal")).toBeDefined();
      expect(t.heard().map((it) => it.names.includes("use_tool"))).toEqual([true, false, false]);
    }, 30_000);
  });

  it("doesn't start on Windows, where nothing holds it", async () => {
    const t = setUp({}, { platform: "win32" });
    expect(await t.run()).toMatchObject([{ type: "failed", message: noCodex("Grok Build"), retryable: false }]);
    expect(t.heard()).toEqual([]);
  });

  it("stops when it has more than it was given, at the plan's limit, and when it's signed out", async () => {
    expect((await setUp({ WAY: "loosens" }).run()).at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("limits stopped holding") });
    expect((await setUp({ WAY: "limit" }).run()).at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("You've used your plan.") });
    expect((await setUp({}, { signedIn: false }).run()).at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("signed out") });
  });

  it("looks again at a reply that may be a question, with nothing it can use", async () => {
    const t = setUp({ SAY: "Let me know which name you want." });
    expect((await t.run()).at(-1)).toMatchObject({ type: "needs_input", question: "Which name?" });
    expect(t.heard().at(-1)!.args).not.toContain("--tools");
  });
});
