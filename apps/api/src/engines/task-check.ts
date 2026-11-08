import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { type EngineEvent, type SandboxHandle, type SandboxOutput, TaskSpec, taskStateAfter } from "@warpcore/contracts";
import { createClaudeCodeAdapter } from "./claude-code";
import { createCodexAdapter, parseCodexLine } from "./codex";
import { type NanocoderReport, createNanocoderAdapter } from "./nanocoder";
import { createOpenHandsAdapter, parseOpenHandsLine } from "./openhands";
import { CallGuard } from "./run-guard";
import { checkEngine, installTrialEngine, trialBin } from "./check-engine";
import { createSandboxClient } from "./sandbox-client";
import { CASES, CHECK_PRELUDE, REPOS, type TaskCase } from "./task-check-cases";
import { readRun } from "./task-record";

/**
 * Real tasks in a real design system, each checked against its own output, with the raw stream recorded so a
 * stall can be explained afterwards. A real VM and the real gateway: run by hand on the server.
 *
 *   CHECK_KEY, CHECK_ALIAS: a gateway key and the model it's for. Never printed.
 *   CHECK_ROUNDS: how many times to run the set. 1 if not given.
 *   CHECK_ONLY: case ids, comma-separated, to run just those.
 *   CHECK_RECORD_DIR: where to keep the raw streams.
 *   CHECK_ENGINE: claude-code, nanocoder or codex. claude-code if not given.
 *   CHECK_PROVE=1: no model. Shows each check fails on the untouched repo and passes on the known-good solution.
 */
const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const sandboxes = createSandboxClient({ url: required("SANDBOX_URL"), token: required("SANDBOX_TOKEN") });
// A proof or a probe uses no model, so it needs no key.
const prove = process.env.CHECK_PROVE === "1" || Boolean(process.env.CHECK_PROBE);
const key = prove ? "unused" : required("CHECK_KEY");
const alias = prove ? "coding" : required("CHECK_ALIAS");
const rounds = Number(process.env.CHECK_ROUNDS ?? 1);
const only = process.env.CHECK_ONLY ? process.env.CHECK_ONLY.split(",") : null;
const recordDir = process.env.CHECK_RECORD_DIR ?? "/tmp/wc-task-check";
const cases = CASES.filter((entry) => !only || only.includes(entry.id));
const seconds = (ms: number) => `${Math.round(ms / 1000)}s`;
const flat = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);

async function runIn(sandbox: SandboxHandle, command: string[], env?: Record<string, string>): Promise<{ code: number; out: string; err: string }> {
  let code = -1;
  let out = "";
  let err = "";
  for await (const part of sandbox.exec(command, { cwd: sandbox.workdir, ...(env ? { env } : {}) })) {
    if (part.type === "exit") code = part.code;
    else if (part.type === "stdout") out += part.text;
    else err += part.text;
  }
  return { code, out, err };
}

const openBox = (entry: TaskCase) =>
  sandboxes.create({
    repo: REPOS[entry.repo ?? "unicron"],
    gatewayKey: key,
    limits: { memoryMb: entry.memoryMb ?? 2048, cpus: 2, workDiskGb: 2, deadlineSeconds: entry.deadlineSeconds ?? 300 },
    ...(entry.sources ? { sources: entry.sources } : {}),
  });

async function setUp(sandbox: SandboxHandle, entry: TaskCase): Promise<void> {
  if (!entry.setup) return;
  const done = await runIn(sandbox, ["sh", "-c", `${entry.setup}\ngit add -A && git -c user.name=setup -c user.email=setup@example.invalid commit -qm setup`]);
  if (done.code !== 0) throw new Error(`setup failed: ${flat(done.err, 300)}`);
}

const runCheck = (sandbox: SandboxHandle, entry: TaskCase, reply: string, base: string) =>
  runIn(sandbox, ["node", "-e", `${CHECK_PRELUDE}\n(async () => {${entry.check}\n})().catch((error) => { console.error(String(error.message || error).slice(-400)); process.exit(1); });`], { REPLY: reply, BASE: base });

/** Where the task starts from, after any setup. */
async function baseOf(sandbox: SandboxHandle): Promise<string> {
  const head = (await runIn(sandbox, ["git", "rev-parse", "HEAD"])).out.trim();
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error("no commit to start from");
  return head;
}

/** Tees the engine's stream to a file, leaving everything else about the sandbox as it was. */
function recording(sandbox: SandboxHandle, onLine: (text: string) => void): SandboxHandle {
  return new Proxy(sandbox, {
    get(target, name) {
      if (name !== "exec") {
        const value = Reflect.get(target, name) as unknown;
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      }
      return (command: string[], options?: { env?: Record<string, string>; cwd?: string }): AsyncIterable<SandboxOutput> => {
        const inner = target.exec(command, options)[Symbol.asyncIterator]();
        const isEngine = /exec claude -p --output-format|" exec --json|openhands_run\.py/.test(command.join(" "));
        let buffered = "";
        const iterator: AsyncIterableIterator<SandboxOutput> = {
          [Symbol.asyncIterator]() {
            return this;
          },
          next: async () => {
            const next = await inner.next();
            if (isEngine && !next.done && next.value.type === "stdout") {
              buffered += next.value.text;
              for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
                onLine(buffered.slice(0, at));
                buffered = buffered.slice(at + 1);
              }
            }
            return next;
          },
          return: async () => inner.return?.() ?? { done: true, value: undefined },
        };
        return iterator;
      };
    },
  });
}

/** What the run's own record says about loops: the most repeats of one call, and whether a retry storm was in it. */
function reportStory(report: NanocoderReport | null): string {
  if (!report) return "report=none";
  const guard = new CallGuard({ loop: 1_000, retry: 6 });
  const times = new Map<string, number>();
  let storm = false;
  report.toolCalls.forEach((call, at) => {
    const input = (call.arguments && typeof call.arguments === "object" ? call.arguments : {}) as Record<string, unknown>;
    const key = `${call.name} ${JSON.stringify(input)}`;
    times.set(key, (times.get(key) ?? 0) + 1);
    guard.call({ id: `c${at}`, name: call.name, input });
    if (guard.result(`c${at}`, Boolean(call.error))) storm = true;
  });
  const steps = report.steps ?? 0;
  // A reply with more than one call: the single-tool rule is only a line in the prompt in run mode.
  const parallel = Math.max(0, report.toolCalls.length - Math.max(steps - 1, 0));
  return `tools=${report.toolCalls.length} turns=${steps} extra-calls=${parallel} repeat=${Math.max(0, ...times.values())}${storm ? " STORM" : ""} out=${report.usage?.outputTokens ?? "?"}`;
}

/** Codex's own stream, read the same way: its commands, the most repeats of one, and the longest quiet spell. */
function codexStory(lines: { text: string }[], longestSilence: number): string {
  const times = new Map<string, number>();
  let calls = 0;
  for (const { text } of lines) {
    const line = parseCodexLine(text);
    if (line?.type === "item.started" && line.item.type === "command_execution") {
      calls++;
      times.set(line.item.command ?? "", (times.get(line.item.command ?? "") ?? 0) + 1);
    }
  }
  return `tools=${calls} repeat=${Math.max(0, ...times.values())} silence=${seconds(longestSilence)}`;
}

/** OpenHands' events, read the same way: its tool calls, the most repeats of one, and the longest quiet spell. */
function openHandsStory(lines: { text: string }[], longestSilence: number): string {
  const times = new Map<string, number>();
  let calls = 0;
  let stuck = false;
  for (const { text } of lines) {
    const line = parseOpenHandsLine(text.trim());
    if (line?.kind === "ActionEvent" && line.action && line.tool_name !== "finish" && line.tool_name !== "think") {
      calls++;
      const key = JSON.stringify(line.action);
      times.set(key, (times.get(key) ?? 0) + 1);
    }
    if (line?.kind === "WarpcoreEnd" && line.status === "stuck") stuck = true;
  }
  return `tools=${calls} repeat=${Math.max(0, ...times.values())} silence=${seconds(longestSilence)}${stuck ? " STUCK" : ""}`;
}

async function runCase(entry: TaskCase, round: number): Promise<boolean> {
  let lastReport: NanocoderReport | null = null;
  const adapter = checkEngine === "nanocoder" ? createNanocoderAdapter({ bin: trialBin, onReport: (report) => (lastReport = report) }) : checkEngine === "codex" ? createCodexAdapter({ bin: trialBin }) : checkEngine === "openhands" ? createOpenHandsAdapter() : createClaudeCodeAdapter();
  const spec = TaskSpec.parse({ id: randomUUID(), sessionId: randomUUID(), engine: checkEngine, alias, spendCapUsd: 0.25, instructions: entry.instructions, repo: REPOS[entry.repo ?? "unicron"] });
  const sandbox = await openBox(entry);
  const lines: { at: number; text: string }[] = [];
  const file = join(recordDir, `${entry.id}-r${round}.jsonl`);
  let started = Date.now();
  try {
    await setUp(sandbox, entry);
    await installTrialEngine(sandbox);
    const base = await baseOf(sandbox);
    started = Date.now();
    const taped = recording(sandbox, (text) => {
      const at = Date.now();
      lines.push({ at, text });
      appendFileSync(file, `${JSON.stringify({ t: at - started, line: text })}\n`);
    });
    const events: EngineEvent[] = [];
    for await (const event of adapter.start(spec, taped)) events.push(event);
    const ended = Date.now();
    const state = taskStateAfter(events);
    const last = events.at(-1);
    const reply = last?.type === "step_done" ? last.summary : last?.type === "needs_input" ? last.question : last?.type === "failed" ? last.message : "";
    const wanted = entry.ends === "change" ? "awaiting_approval" : "finished";

    let valid = false;
    let why = "";
    if (state === wanted) {
      const checked = await runCheck(sandbox, entry, reply, base);
      valid = checked.code === 0;
      why = valid ? "" : flat(checked.err, 240);
    } else {
      why = `wanted ${wanted}: ${flat(reply, 200)}`;
    }

    const story = readRun(lines, ended);
    const took = story.slowest ? (story.slowest.finishedAt ?? ended) - story.slowest.startedAt : 0;
    const stats = checkEngine === "nanocoder" ? reportStory(lastReport) : checkEngine === "codex" ? codexStory(lines, story.longestSilence) : checkEngine === "openhands" ? openHandsStory(lines, story.longestSilence) : `tools=${story.tools.length} repeat=${story.mostRepeated} silence=${seconds(story.longestSilence)}`;
    console.log(`${valid ? "ok  " : "MISS"} ${entry.id} r${round}: ${state} ${seconds(ended - started)} ${stats}${why ? ` | ${why}` : ""}`);
    if (took > 30_000 && story.slowest) console.log(`     slowest ${seconds(took)} ${story.slowest.name} ${flat(story.slowest.input, 200)}`);
    if (story.unfinished) console.log(`     UNFINISHED ${story.unfinished.name} ${flat(story.unfinished.input, 240)}`);
    return valid;
  } finally {
    await sandbox.stop();
  }
}

async function proveCase(entry: TaskCase): Promise<boolean> {
  const sandbox = await openBox(entry);
  try {
    await setUp(sandbox, entry);
    const base = await baseOf(sandbox);
    const before = await runCheck(sandbox, entry, "", base);
    // A known-good solution that commits its work, as a model may, has to pass too.
    const solved = await runIn(sandbox, ["sh", "-c", `${entry.solution}\ngit add -A >/dev/null && git -c user.name=t -c user.email=t@example.invalid commit -qm solved >/dev/null 2>&1; true`]);
    const after = await runCheck(sandbox, entry, solved.out, base);
    const right = before.code !== 0 && after.code === 0;
    console.log(`${right ? "ok  " : "MISS"} ${entry.id}: untouched ${before.code === 0 ? "PASSED" : "failed"}, solved ${after.code === 0 ? "passed" : `FAILED ${flat(after.err, 300)} | solution said: ${flat(solved.out + solved.err, 500)}`}`);
    return right;
  } finally {
    await sandbox.stop();
  }
}

/** CHECK_PROBE: a shell command to run in a fresh VM of the first case's repo, for looking into the environment itself. */
async function probe(command: string): Promise<number> {
  const entry = cases[0] as TaskCase;
  const sandbox = await openBox({ ...entry, deadlineSeconds: 900, memoryMb: 4096 });
  try {
    const done = await runIn(sandbox, ["sh", "-c", command]);
    console.log(`exit ${done.code}\n--- stdout\n${done.out.slice(-6000)}\n--- stderr\n${done.err.slice(-4000)}`);
    return done.code === 0 ? 0 : 1;
  } finally {
    await sandbox.stop();
  }
}

async function main(): Promise<number> {
  if (cases.length === 0) throw new Error("no cases to run");
  if (process.env.CHECK_PROBE) return probe(process.env.CHECK_PROBE);
  mkdirSync(recordDir, { recursive: true });
  const groups = new Map<string, { right: number; all: number }>();
  let failed = 0;
  for (let round = 1; round <= (prove ? 1 : rounds); round++) {
    for (const entry of cases) {
      const attempt = prove ? proveCase(entry) : runCase(entry, round);
      const right = await attempt.catch((error: unknown) => {
        console.log(`MISS ${entry.id} r${round}: stopped: ${flat(error instanceof Error ? error.message : String(error), 300)}`);
        return false;
      });
      const group = groups.get(entry.group) ?? { right: 0, all: 0 };
      group.all++;
      if (right) group.right++;
      else failed++;
      groups.set(entry.group, group);
    }
  }
  for (const [name, group] of groups) console.log(`${name}: ${group.right} of ${group.all}`);
  return failed ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.log(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
