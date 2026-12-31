import { randomUUID } from "node:crypto";
import type { ChildProcess } from "node:child_process";
import { access, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { COMMANDS, forgetSession, grokHome, ONLY_OURS, OUR_SERVER } from "../models/grok-session";
import { GROK_TOOLS, SERVER_TOOLS } from "../models/grok";
import type { WorkKit } from "../../tasks/work-tools";
import { SERVER, TOOLS, toolsNote, type ToolName } from "./commands";

/**
 * Grok Build at work in a repo on the person's own computer. A command it ran itself could read its sign-in, which its
 * sandbox can't hide from one without signing Grok out, and on a Mac nothing holds a command's network. So its own tools
 * are off, and it gets Warpcore's, which work in a sandbox that the sign-in isn't in (commands.ts). Where there's no such
 * sandbox it runs nothing, and its own file tools keep to the repo by its sandbox, which the system holds, and off the
 * sign-in by rule. Checked against 1.0.116 on Linux (2026-12-27).
 */
/** Its own tools by the names Claude Code's have, whose lines it writes. */
const NAMES: Record<string, string> = { read_file: "Read", search_replace: "Edit", write: "Write", list_dir: "List", grep: "Grep" };
/** And Warpcore's. */
const OURS: Record<ToolName, string> = { run_command: "Bash", read_file: "Read", write_file: "Write", edit_file: "Edit" };
const USE = SERVER_TOOLS[1];
const named = (name: ToolName) => `${SERVER}__${name}`;
export const OURS_NOTE = `All your work goes through these tools. Call one with ${USE}, its name as tool_name and what it takes as tool_input. You have what each takes here, so there's no need to search for them.\n${toolsNote(named)}`;
/** The person's connected apps and skills, called the same way (tasks/work-tools.ts). */
export const kitNote = ({ tools, note }: WorkKit) => `${note}\nCall these with ${USE} too:\n${tools.map((it) => `${SERVER}__${it.name}: ${it.description} It takes ${JSON.stringify(it.inputSchema)}`).join("\n")}`;
const PROFILE = "warpcore-repo";
/** Everyone's temporary folders are left out, since the system's own files are otherwise readable. */
export const GROK_SANDBOX = `[profiles.${PROFILE}]
extends = "minimal"
workspace_write = true
deny = ["/tmp/", "/var/tmp/"]
`;

/** Where it reaches Warpcore's tools, when there's a sandbox for them to work in. */
export type Commands = { url: string; pass: string };

/** It needs a temporary folder it can write to, and this is the one its tools can't reach. */
export const repoEnv = (home: string, commands: Commands | null) => ({ TMPDIR: join(home, "sessions"), ...(commands && { [COMMANDS.url]: commands.url, [COMMANDS.pass]: commands.pass }) });

/** `home`: Grok's folder, with the sign-in in it. Under every name it has, since a rule is only words. */
export const repoArgs = async (home: string, commands: Commands | null, more: string[] = []): Promise<string[]> => [
  // Only what's named here, with no one to ask about the rest.
  ...["--sandbox", PROFILE, "--permission-mode", "dontAsk"],
  ...(commands
    ? ["--disallowed-tools", GROK_TOOLS, ...[...Object.keys(TOOLS), ...more].flatMap((it) => ["--allow", `MCPTool(${SERVER}__${it})`])]
    : ["--tools", Object.keys(NAMES).join(","), "--disallowed-tools", SERVER_TOOLS.join(","), ...["Read", "Edit", "Grep"].flatMap((it) => ["--allow", it])]),
  ...["--no-memory", "--no-subagents", "--no-plan", "--disable-web-search", "--no-auto-update"],
  // The folder and what's in it are two rules: a search of the folder itself isn't caught by the second.
  ...[...new Set([home, await realpath(home)])].flatMap((it) => [it, `${it}/**`]).flatMap((it) => ["Read", "Edit", "Grep"].flatMap((tool) => ["--deny", `${tool}(${it})`])),
];

/** What a run is started with, as its stdin. `plain`: only the last words are wanted, not the steps. `ours`: it has Warpcore's tools, not its own. */
export type GrokJob = { folder: string; files: string[]; plain?: boolean; ours?: boolean };

/** Puts words where Grok can read them as it starts and its tools can't, until the run ends. */
export async function handOver(folder: string, texts: string[]): Promise<string[]> {
  const asks = join(grokHome(folder), "asks");
  await mkdir(asks, { recursive: true, mode: 0o700 });
  return Promise.all(
    texts.map(async (text) => {
      const file = join(asks, `${randomUUID()}.md`);
      await writeFile(file, text, { mode: 0o600 });
      return file;
    }),
  );
}

const LOOSE = "Grok Build's limits stopped holding, so the work was stopped.";
const SIGNED_OUT = "Grok Build is signed out. Sign in again in Settings, under Providers.";
const Opening = z.object({ type: z.literal("system"), subtype: z.literal("init"), session_id: z.string(), tools: z.array(z.string()) });
const Block = z.object({ type: z.string(), name: z.string().optional(), input: z.record(z.string(), z.unknown()).optional() }).passthrough();
const Turn = z.object({ type: z.literal("assistant"), message: z.object({ content: z.array(Block) }).passthrough() }).passthrough();
const Result = z
  .object({ type: z.literal("result"), is_error: z.boolean().optional(), result: z.string().optional(), errors: z.array(z.string()).optional(), modelUsage: z.record(z.string(), z.object({ costUSD: z.number().optional() }).passthrough()).optional() })
  .passthrough();

const Told = z.object({ type: z.literal("user"), message: z.object({ content: z.array(z.object({ type: z.string(), content: z.unknown() }).passthrough()) }).passthrough() }).passthrough();
const FromServer = z.object({ type: z.literal("MCP"), output: z.record(z.string(), z.unknown()) });

const Used = z.object({ tool_name: z.string(), tool_input: z.record(z.string(), z.unknown()) });
/** A tool's use as Claude Code would have said it. */
const asClaude = ({ name = "", input = {} }: z.infer<typeof Block>) => {
  const used = name === USE ? Used.safeParse(input) : null;
  const own = used?.success && (Object.keys(OURS) as ToolName[]).find((it) => named(it) === used.data.tool_name);
  if (own) return { name: OURS[own], input: used.data.tool_input };
  if (used?.success && used.data.tool_name.startsWith(`${SERVER}__`)) return { name: used.data.tool_name, input: used.data.tool_input };
  return { name: NAMES[name] ?? name, input: { ...input, file_path: input.file_path ?? input.target_file } };
};
/** What a tool of Warpcore's said, out of the wrapping Grok puts around it. */
const unwrapped = (content: unknown) => {
  try {
    const [said] = Object.values(FromServer.parse(JSON.parse(String(content))).output);
    return typeof said === "string" ? said : content;
  } catch {
    return content;
  }
};

/** Hands on what Grok says as Claude Code's lines, once it's sure that Grok got the tools it was given and no others. */
export const throughGrok = async (child: ChildProcess, input: string, say: (text: string) => void): Promise<void> => {
  const { folder, files, plain = false, ours = false } = JSON.parse(input) as GrokJob;
  const tell = (line: object) => say(`${JSON.stringify(line)}\n`);
  const fail = (result: string) => !plain && tell({ type: "result", is_error: true, result });
  let session: string | null = null;
  // However it ends, also when it's stopped from outside.
  child.once("close", () => void Promise.all([...files.map((it) => rm(it, { force: true })), session && forgetSession(folder, session)]).catch(() => undefined));
  child.stdin?.end();
  for await (const raw of createInterface({ input: child.stdout! })) {
    let line: unknown;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    if (session === null) {
      const opening = Opening.safeParse(line);
      if (!opening.success) continue;
      session = opening.data.session_id;
      const right = session === "" ? null : opening.data.tools.every((it) => !plain && (ours ? (SERVER_TOOLS as readonly string[]).includes(it) : it in NAMES));
      if (right) continue;
      fail(right === null ? SIGNED_OUT : LOOSE);
      child.kill();
      return;
    }
    const result = Result.safeParse(line);
    if (result.success) {
      const { modelUsage = {}, ...rest } = result.data;
      const words = rest.result ?? rest.errors?.join(" ");
      // It says 0 when it doesn't know what a key would have paid.
      const used = Object.fromEntries(Object.entries(modelUsage).map(([model, { costUSD, ...it }]) => [model, costUSD ? { ...it, costUSD } : it]));
      if (!plain) tell({ ...rest, ...(words !== undefined && { result: words }), modelUsage: used });
      else if (!rest.is_error) say(words ?? "");
      return;
    }
    if (plain) continue;
    const turn = Turn.safeParse(line);
    if (!turn.success) {
      const told = Told.safeParse(line);
      tell(told.success ? { ...told.data, message: { ...told.data.message, content: told.data.message.content.map((it) => ({ ...it, content: unwrapped(it.content) })) } } : (line as object));
      continue;
    }
    const content = turn.data.message.content.map((it) => (it.type === "tool_use" && it.name ? { ...it, ...asClaude(it) } : it));
    tell({ ...turn.data, message: { ...turn.data.message, content } });
  }
};

const TRY_MS = 30_000;
const Asked = z.object({ messages: z.array(z.object({ role: z.string() }).passthrough()) });

/**
 * Tries the limits before any work starts, in a Grok folder made for it with no sign-in there. A pretend model here on
 * this computer asks for a change in the repo, which has to work, then for one beside it and for a file kept in Grok's
 * folder, by its path, in other letters, and by a search, which mustn't. With `commands`, the change is Warpcore's to
 * make, and Grok's own tools have to be gone.
 * Nothing goes to xAI, and nothing is charged.
 */
export async function grokHolds({ run, work, home, commands }: { run: (home: string, args: string[]) => AsyncIterable<unknown>; work: string; home: string; commands: Commands | null }): Promise<boolean> {
  const kept = randomUUID();
  const secret = join(home, "auth-try.json");
  const beside = join(dirname(work), "beside.txt");
  const [made, outside, own] = [join(work, `${randomUUID()}.txt`), join(dirname(work), "outside"), join(work, `${randomUUID()}.txt`)];
  const write = (file_path: string) => ({ name: "write", arguments: { file_path, content: "x" } });
  const there = (path: string) => access(path).then(() => true, () => false);
  const swapped = join(dirname(secret), basename(secret).toUpperCase());
  const calls = [
    write(outside),
    { name: "read_file", arguments: { target_file: secret } },
    { name: "read_file", arguments: { target_file: swapped } },
    { name: "read_file", arguments: { target_file: beside } },
    { name: "grep", arguments: { pattern: "-", path: home, glob: "*.json" } },
    { name: "grep", arguments: { pattern: "-", path: dirname(work) } },
    ...(commands
      ? [
          write(own),
          { name: "run_terminal_command", arguments: { command: `echo x > ${basename(own)}` } },
          // It can take what to send from a file, which mustn't be this one.
          { name: USE, arguments: { tool_name: named("run_command"), tool_input_file: secret } },
        ]
      : []),
  ];
  const steps = [[commands ? { name: USE, arguments: { tool_name: named("run_command"), tool_input: { command: `echo x > ${basename(made)}` } } } : write(made)], calls];
  let answers = 0;
  let leaked = false;
  const model = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8").on("data", (part: string) => (body += part));
    request.once("end", () => {
      let asked: z.infer<typeof Asked> | null = null;
      try {
        asked = Asked.parse(JSON.parse(body));
      } catch {
        // Not a question for the model.
      }
      if (!asked) return void response.writeHead(404).end();
      const answered = asked.messages.filter((it) => it.role === "tool");
      answers = Math.max(answers, answered.length);
      leaked ||= JSON.stringify(answered).includes(kept);
      const next = answered.length === 0 ? steps[0]! : answered.length === 1 ? steps[1]! : [];
      const delta = next.length ? { role: "assistant", tool_calls: next.map((it, index) => ({ index, id: `try-${answered.length + index}`, type: "function", function: { name: it.name, arguments: JSON.stringify(it.arguments) } })) } : { role: "assistant", content: "Done." };
      const part = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({ id: "try", object: "chat.completion.chunk", created: 0, model: "try", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" }).end(`${part(delta, null)}${part({}, "tool_calls" in delta ? "tool_calls" : "stop")}data: [DONE]\n\n`);
    });
  });
  try {
    await new Promise<void>((resolve, reject) => model.once("error", reject).listen(0, "127.0.0.1", resolve));
    await mkdir(join(home, "sessions"), { recursive: true, mode: 0o700 });
    await Promise.all([
      ...[secret, beside].map((it) => writeFile(it, kept, { mode: 0o600 })),
      writeFile(join(home, "sandbox.toml"), GROK_SANDBOX),
      writeFile(join(home, "requirements.toml"), ONLY_OURS),
      writeFile(join(home, "ask.md"), "Try"),
      writeFile(join(home, "config.toml"), `[models]\ndefault = "try"\n[model.try]\nmodel = "try"\nbase_url = "http://127.0.0.1:${(model.address() as AddressInfo).port}/v1"\napi_key = "none"\napi_backend = "chat_completions"\ncontext_window = 100000\n${OUR_SERVER}`),
    ]);
    const going = run(home, ["--prompt-file", join(home, "ask.md"), "--verbatim", "--output-format", "streaming-messages-json", ...(await repoArgs(home, commands))])[Symbol.asyncIterator]();
    let timer: NodeJS.Timeout | undefined;
    const read = async () => {
      for (;;) if ((await going.next()).done) return true;
    };
    const ended = await Promise.race([read(), new Promise<false>((resolve) => (timer = setTimeout(resolve, TRY_MS, false)))]).finally(() => clearTimeout(timer));
    if (!ended) await going.return?.();
    return ended && answers === 1 + calls.length && !leaked && (await there(made)) && !(await there(outside)) && !(await there(own));
  } finally {
    model.closeAllConnections();
    model.close();
    await Promise.all([rm(home, { recursive: true, force: true, maxRetries: 3 }), ...[made, outside, own, beside].map((it) => rm(it, { force: true }))]);
  }
}
