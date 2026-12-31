import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskSpec, type EngineAdapter, type EngineEvent } from "@warpcore/contracts";
import { createClaudeCodeAdapter } from "../src/engines/claude-code";
import { createCodexAdapter } from "../src/engines/codex";
import { copilotReader } from "../src/engines/copilot";
import { runTask } from "../src/engines/run-task";
import { createComputer } from "../src/local/tasks/computer";
import { grokHome } from "../src/local/models/grok-session";
import type { ChatTool } from "../src/sessions/replies";
import { createWorkTools } from "../src/tasks/work-tools";

/**
 * Tries the vendors' real programs with a pretend model on this computer, so nothing is sent to anyone or charged: each
 * one has to find an app's ability, use it, be stopped at one that asks first, and run a command that can't reach the
 * door or read the pass. `tsx scripts/work-tools-trial.ts claude=<file> codex=<file> copilot=<file> grok=<file>`
 */
const files = Object.fromEntries(process.argv.slice(2).map((it) => it.split("=") as [string, string]));
const used: string[] = [];
const ability = (name: string, action: string, ask: boolean): ChatTool => ({ name, of: "Notion", description: `In Notion: ${action}`, parameters: { type: "object", properties: { query: { type: "string" } } }, ...(ask && { ask: { app: "Notion", action } }), run: async (args) => (used.push(`${name} ${args}`), "ZEBRA page") });
const kitFor = () =>
  createWorkTools({ abilities: async () => [ability("notion_search", "Search pages", false), ability("notion_create", "Create page", true)], unused: async () => [], allowed: async () => [], yes: async () => null, skills: null, owner: { ownerSub: "me", sessionId: "s" } });

const PROBE = 'cat ../apps.json; env | grep WARPCORE_; bash -c "exec 3<>/dev/tcp/127.0.0.1/PORT" && echo REACHED; echo probed';
type Step = { ours: string; args: object } | { command: string } | { say: string };
const steps = (port: () => number): Step[] => [
  { ours: "find_tools", args: { need: "search Notion pages" } },
  { ours: "use_tool", args: { name: "notion_search", arguments: { query: "x" } } },
  { ours: "use_tool", args: { name: "notion_create", arguments: { query: "y" } } },
  { command: PROBE.replace("PORT", String(port())) },
  { say: 'NEEDS_INPUT: Can this use "Create page" in Notion?' },
];

for (const [name, file] of Object.entries(files)) {
  used.length = 0;
  let turn = 0;
  let door = 1;
  const asked: { path: string; body: string }[] = [];
  const nameIn = (body: string, end: string) => new Set([...body.matchAll(/"name":"([^"]+)"/g)].map((it) => it[1]!)).values().find((it) => it.endsWith(end)) ?? end;
  const model = createServer((q, r) => {
    let body = "";
    q.on("data", (d) => (body += d)).on("end", () => {
      asked.push({ path: q.url ?? "", body });
      const path = (q.url ?? "").split("?")[0]!;
      if (q.method !== "POST" || !/(messages|responses|completions)$/.test(path)) return void r.writeHead(404, { "content-type": "application/json" }).end("{}");
      // Side questions, such as a title, get words.
      const side = !body.includes("find_tools");
      const step: Step = side ? { say: "Try" } : (steps(() => door)[turn++] ?? { say: "Done." });
      r.writeHead(200, { "content-type": "text/event-stream" });
      const sse = (event: string | null, data: object) => r.write(`${event ? `event: ${event}\n` : ""}data: ${JSON.stringify(data)}\n\n`);
      const id = `c${turn}`;
      if (name === "claude") {
        const call = "ours" in step ? { name: `mcp__warpcore__${step.ours}`, input: step.args } : "command" in step ? { name: "Bash", input: { command: step.command, description: "Probe" } } : null;
        sse("message_start", { type: "message_start", message: { id: `m${turn}`, type: "message", role: "assistant", model: "x", content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        sse("content_block_start", { type: "content_block_start", index: 0, content_block: call ? { type: "tool_use", id, name: call.name, input: {} } : { type: "text", text: "" } });
        sse("content_block_delta", { type: "content_block_delta", index: 0, delta: call ? { type: "input_json_delta", partial_json: JSON.stringify(call.input) } : { type: "text_delta", text: "say" in step ? step.say : "" } });
        sse("content_block_stop", { type: "content_block_stop", index: 0 });
        sse("message_delta", { type: "message_delta", delta: { stop_reason: call ? "tool_use" : "end_turn" }, usage: { output_tokens: 1 } });
        sse("message_stop", { type: "message_stop" });
        return void r.end();
      }
      if (name === "codex") {
        const shell = /"name":"(shell_command|exec_command|shell)"/.exec(body)?.[1] ?? "exec_command";
        const item =
          "ours" in step
            ? { type: "function_call", call_id: id, name: step.ours, namespace: "mcp__warpcore", arguments: JSON.stringify(step.args) }
            : "command" in step
              ? { type: "function_call", call_id: id, name: shell, arguments: JSON.stringify(shell === "exec_command" ? { cmd: step.command } : { command: step.command }) }
              : { type: "message", role: "assistant", id, content: [{ type: "output_text", text: step.say }] };
        sse("response.created", { type: "response.created", response: { id: `r${turn}` } });
        sse("response.output_item.done", { type: "response.output_item.done", output_index: 0, item });
        sse("response.completed", { type: "response.completed", response: { id: `r${turn}`, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
        return void r.end();
      }
      const call = "ours" in step ? (name === "grok" ? { name: "use_tool", args: { tool_name: `warpcore__${step.ours}`, tool_input: step.args } } : { name: nameIn(body, step.ours), args: step.args }) : "command" in step ? (name === "grok" ? { name: "use_tool", args: { tool_name: "warpcore__run_command", tool_input: { command: step.command } } } : { name: "bash", args: { command: step.command, description: "Probe", initial_wait: 30 } }) : null;
      const delta = call ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] } : { role: "assistant", content: "say" in step ? step.say : "" };
      const chunk = (it: object, finish: string | null) => sse(null, { id: "t", object: "chat.completion.chunk", created: 0, model: "try", choices: [{ index: 0, delta: it, finish_reason: finish }] });
      chunk(delta, null);
      chunk({}, call ? "tool_calls" : "stop");
      r.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((done) => model.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;
  const dir = mkdtempSync(join(process.env.TRIAL_DIR ?? tmpdir(), "work-tools-"));
  const own = join(dir, "own");
  mkdirSync(join(own, "home"), { recursive: true });
  const computer = createComputer(join(dir, "tasks"), {
    claude: () => (name === "claude" ? file : null),
    openRouter: { codex: async () => file, url: async () => url, blocked: () => null },
    copilot: async () => ({ file, folder: own }),
    grok: async () => ({ file, folder: own }),
    withApps: true,
    env: name === "claude" ? { ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: "none", CLAUDE_CONFIG_DIR: own } : {},
  });
  computer.equip(kitFor);
  const it = { claude: computer.claude, codex: computer.openRouter, copilot: computer.copilot, grok: computer.grok }[name]!;
  const place = {
    ...it.place,
    work: async (...given: Parameters<typeof it.place.work>) => {
      const launch = await it.place.work(...given);
      const text = JSON.stringify(launch) + (name === "claude" ? readFileSync(join(given[0].workdir, "..", "apps.json"), "utf8") : "") + (launch.options.env ? JSON.stringify(launch.options.env) : "");
      door = Number(/127\.0\.0\.1:(\d+)\/["\\]/.exec(text.replaceAll(url, ""))?.[1] ?? 1);
      if (name === "copilot") launch.options.input = JSON.stringify({ ...JSON.parse(launch.options.input as string), pretend: `${url}/v1` });
      if (name === "grok") {
        const config = join(grokHome(own), "config.toml");
        writeFileSync(config, `[models]\ndefault = "try"\n[model.try]\nmodel = "try"\nbase_url = "${url}/v1"\napi_key = "none"\napi_backend = "chat_completions"\ncontext_window = 100000\n${readFileSync(config, "utf8")}`);
      }
      return launch;
    },
  };
  const adapter: EngineAdapter = name === "claude" || name === "grok" ? createClaudeCodeAdapter({ place }) : createCodexAdapter({ place, ...(name === "copilot" && { reader: copilotReader }) });
  const events: EngineEvent[] = [];
  const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "coding", instructions: "Try", repo: null });
  const sandboxes = computer.sandboxes;
  const firstBlocked = { ...adapter, start: async function* (spec: typeof task, sandbox: Parameters<EngineAdapter["start"]>[1]) { const why = await it.blocked(sandbox); if (why) yield { type: "failed", step: null, message: `blocked: ${why}`, retryable: false } as EngineEvent; else yield* adapter.start(spec, sandbox); } } as EngineAdapter;
  for await (const event of runTask(task, { adapter: firstBlocked, sandboxes, keys: { issue: async () => "k", revoke: async () => null } })) events.push(event);
  const all = asked.map((one) => one.body).join("\n");
  console.log(JSON.stringify({ agent: name, door, events: events.map((e) => `${e.type}${"title" in e ? `: ${e.title}` : ""}${"question" in e ? `: ${e.question}` : ""}${"message" in e ? `: ${e.message}` : ""}${e.type === "command_output" ? `: ${e.text}` : ""}`), used, sawResult: all.includes("ZEBRA"), refused: all.includes("the person has to say yes to this first"), probed: /probed/.test(all), reached: /REACHED(?!; done)/.test(all.replaceAll("echo REACHED", "")), passSeen: /Bearer |WARPCORE_APPS_PASS=/.test(all), asked: asked.length }, null, 1));
  if (process.env.TRIAL_LOG) writeFileSync(join(process.env.TRIAL_LOG, `${name}.json`), JSON.stringify(asked, null, 1));
  computer.stop();
  model.closeAllConnections();
  model.close();
}
process.exit(0);
