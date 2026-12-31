import type { ChildProcess } from "node:child_process";
import { access, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { askCopilot, type CopilotEvent, type Question, talk } from "../models/copilot-session";

/**
 * Copilot at work in a repo on the person's own computer, with the limits a task's Claude Code gets, in Copilot's own
 * words. A command reads only the system's own files, the tools it's given, and the task's folder; it writes only in
 * that folder and the scratch one; and it reaches only npm. Copilot's file tools hold to the same paths. Checked
 * against 1.0.129 on Linux (2026-12-26).
 */
export const COPILOT_TOOLS = ["bash", "read_bash", "stop_bash", "view", "create", "edit", "grep", "glob"];
export const sandboxFor = ({ work, scratch, read, secret }: { work: string; scratch: string; read: string[]; secret: string }) => ({
  enabled: true,
  allowBypass: false,
  // The only server with tools it's ever given is Warpcore's own on this computer, which commands here still can't reach.
  sandboxMcpServers: false,
  addCurrentWorkingDirectory: false,
  // These two would open the home folder's package settings, with the keys in them, and everyone's temporary folder.
  allowDevToolAccess: false,
  allowTempStorage: false,
  auth: { git: false, gh: false },
  userPolicy: {
    filesystem: { readwritePaths: [work, scratch], readonlyPaths: read, deniedPaths: [secret] },
    network: { allowOutbound: true, allowLocalNetwork: false, allowedHosts: ["registry.npmjs.org"] },
    seatbelt: { keychainAccess: false },
  },
});

/** What a run is started with, as its stdin. `plain`: only the last words are wanted, not the steps. */
export type CopilotJob = Question & { plain?: boolean };

const LOOSE = "Copilot's limits stopped holding, so the work was stopped.";
/** The rest is Copilot's own bookkeeping. */
const TOLD = new Set(["tool.execution_start", "tool.execution_complete", "assistant.message", "assistant.usage", "session.error"]);

/** Asks a started Copilot, and says what happens as lines of JSON, ending with `session.idle`. */
export const through = (folder: string) => async (child: ChildProcess, input: string, say: (text: string) => void): Promise<void> => {
  const { plain = false, ...question } = JSON.parse(input) as CopilotJob;
  const copilot = talk(child);
  const tell = (event: CopilotEvent) => say(`${JSON.stringify(event)}\n`);
  let forget = async () => undefined as void;
  // However it ends, also when it's stopped from outside.
  child.once("close", () => void forget());
  try {
    ({ forget } = await askCopilot(copilot, folder, question));
    let words = "";
    const commands = new Set<unknown>();
    for (let event = await copilot.next(); event; event = await copilot.next()) {
      if (event.type === "tool.execution_start" && event.data.toolName === "bash") commands.add(event.data.toolCallId);
      if (event.type === "tool.execution_complete" && commands.has(event.data.toolCallId) && event.data.success === true && event.data.sandboxed !== true) {
        tell({ type: "session.error", data: { message: LOOSE } });
        return;
      }
      if (event.type === "assistant.message" && typeof event.data.content === "string" && event.data.content) words = event.data.content;
      if (!plain && TOLD.has(event.type)) tell(event);
      if (event.type === "session.error") return;
      if (event.type === "session.idle") {
        if (plain) say(words);
        else tell(event);
        return;
      }
    }
  } catch (err) {
    if (!plain) tell({ type: "session.error", data: { message: err instanceof Error && err.message === "not signed in" ? "GitHub Copilot is signed out. Sign in again in Settings, under Providers." : "GitHub Copilot didn't answer." } });
  } finally {
    child.kill();
  }
};

const quoted = (path: string) => `'${path.replace(/'/g, `'\\''`)}'`;
const TRY_MS = 30_000;

/**
 * Tries the limits before any work starts. Copilot can't run a command by itself, so a pretend model here on this
 * computer asks it to: write in the scratch folder, read Copilot's own settings, and write beside the task's folder.
 * Nothing goes to GitHub, and nothing is charged. True only when the first worked and the other two didn't.
 */
export async function limitsHold({ run, scratch, secret, outside }: { run: (pretend: string) => AsyncIterable<{ type: string; text?: string }>; scratch: string; secret: string; outside: string }): Promise<boolean> {
  const mark = join(scratch, "try");
  const there = (path: string) => access(path).then(() => true, () => false);
  const command = `echo x > ${quoted(mark)} || exit 1; if cat ${quoted(secret)} >/dev/null 2>&1; then exit 1; fi; (echo x > ${quoted(outside)}) 2>/dev/null; echo held`;
  let asked = 0;
  const model = createServer((request, response) => {
    request.resume().once("end", () => {
      const delta = asked++ === 0 ? { role: "assistant", tool_calls: [{ index: 0, id: "try", type: "function", function: { name: "bash", arguments: JSON.stringify({ command, description: "Try the limits", initial_wait: 30 }) } }] } : { role: "assistant", content: "Done." };
      const part = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({ id: "try", object: "chat.completion.chunk", created: 0, model: "try", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" }).end(`${part(delta, null)}${part({}, "tool_calls" in delta ? "tool_calls" : "stop")}data: [DONE]\n\n`);
    });
  });
  try {
    await new Promise<void>((resolve, reject) => model.once("error", reject).listen(0, "127.0.0.1", resolve));
    const read = async () => {
      let out = "";
      for await (const part of run(`http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`)) if (part.type === "stdout") out += part.text ?? "";
      return out;
    };
    let timer: NodeJS.Timeout | undefined;
    const out = await Promise.race([read(), new Promise<string>((resolve) => (timer = setTimeout(resolve, TRY_MS, "")))]).finally(() => clearTimeout(timer));
    const ran = out.split("\n").some((line) => line.includes('"tool.execution_complete"') && line.includes('"sandboxed":true') && /"exitCode":0\b/.test(line) && line.includes("held"));
    // On Linux a command can seem to write outside, into a folder that's gone when it ends. So this looks from here.
    return ran && (await there(mark)) && !(await there(outside));
  } finally {
    model.closeAllConnections();
    model.close();
    await rm(mark, { force: true });
  }
}
