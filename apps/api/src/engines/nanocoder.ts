import { Checkpoint, EngineEvent, type EngineAdapter, type SandboxHandle, type TaskSpec } from "@warpcore/contracts";
import { z } from "zod";
import {
  CONTEXT_TOKENS,
  DEFAULT_CONTEXT_TOKENS,
  OUTPUT_TOKENS,
  PRINTED_TOOL_CALL,
  QUESTION,
  STRAY_TOOL_TAG,
  SYSTEM_NOTE,
  TASK_PATH,
  type StepLog,
  captureDiff,
  changedFiles,
  clip,
  collect,
  judgedQuestion,
  restoreWork,
  resumePrompt,
  scrub,
  writeFile,
} from "./claude-code";
import { type Halt, TOOL_SILENCE_MS, haltFor, watchSilence } from "./run-guard";
import { composeTaskFile, parseTaskFile } from "./task-file";

/**
 * Nanocoder (https://github.com/Nano-Collective/nanocoder), on trial as a harness built for small local models.
 * Read at v1.32.0 before it went in the guest image. What shaped this adapter:
 *
 * - `nanocoder run --json` is quiet until it ends, then prints one report: the final text, every tool call with its
 *   result, the number of model round trips, and usage. So steps come all at once at the end, and nothing can be
 *   checked while it runs except that it's still running. Its own caps end a stuck run: the same call 3 times in a
 *   row, empty or cut-off replies, and a turn limit.
 * - The `minimal` tool profile has 8 tools; `agent`, a subagent, is turned off here, leaving 7. Single-tool mode
 *   comes with that profile, but in `run` it's only a line in the prompt: a reply with several calls runs them all.
 *   The report shows when that happened, as more calls than round trips.
 * - It reads a config from the repo's root as well as its own, and the repo's wins. A repo is untrusted, as it is
 *   for Claude Code's `.claude/`; the VM is the boundary, and the gateway route only takes model calls.
 */
export const NANOCODER_VERSION = "1.32.0";
const CONFIG_DIR = "/home/task/.config/nanocoder";
const MODELS_CACHE = "/home/task/.cache/nanocoder/models.json";
const TOOL_PROFILE = "minimal";
/** A healthy run on `coding` took under 40 round trips on the task checks; this leaves room without letting one spin. */
const MAX_TURNS = "60";
const MAX_REPORT = 64 * 1024 * 1024;

const ToolCall = z.object({ name: z.string(), arguments: z.unknown().optional(), result: z.string().nullable().optional(), error: z.string().nullable().optional() }).passthrough();
const Report = z
  .object({
    kind: z.string(),
    exitCode: z.number().optional(),
    finalText: z.string().nullable().optional(),
    message: z.string().nullable().optional(),
    toolCalls: z.array(ToolCall).default([]),
    steps: z.number().optional(),
    usage: z.object({ inputTokens: z.number().optional(), outputTokens: z.number().optional() }).passthrough().optional(),
  })
  .passthrough();
export type NanocoderReport = z.infer<typeof Report>;

/** The report is the last JSON object on stdout. Anything before it, from a hook or a plugin, is dropped. */
export function parseReport(stdout: string): NanocoderReport | null {
  for (let at = stdout.lastIndexOf("\n{"); ; at = stdout.lastIndexOf("\n{", at - 1)) {
    const from = at < 0 ? stdout.indexOf("{") : at + 1;
    if (from < 0) return null;
    try {
      const parsed = Report.safeParse(JSON.parse(stdout.slice(from)));
      if (parsed.success) return parsed.data;
    } catch {
      // Not the start of the report; look further back.
    }
    if (at < 0) return null;
  }
}

/** Given in its own config, outside the repo, with the key as a variable it substitutes, so the file never holds one. */
export function nanocoderConfig(baseUrl: string, alias: string): string {
  return JSON.stringify({
    nanocoder: {
      providers: [
        {
          name: "warpcore",
          baseUrl: `${baseUrl.replace(/\/$/, "")}/v1`,
          apiKey: "${WARPCORE_GATEWAY_KEY}",
          models: [alias],
          contextWindow: Number(CONTEXT_TOKENS[alias] ?? DEFAULT_CONTEXT_TOKENS),
          maxOutputTokens: Number(OUTPUT_TOKENS[alias] ?? "16384"),
          maxRetries: 2,
        },
      ],
      tune: { enabled: true, toolProfile: TOOL_PROFILE, toolMode: "native" },
      disabledTools: ["agent"],
      headless: { maxTurns: Number(MAX_TURNS) },
      systemPrompt: { mode: "append", content: SYSTEM_NOTE },
    },
  });
}

/** A step's name, from the call it made. */
function callTitle(call: z.infer<typeof ToolCall>): string {
  const args = (call.arguments && typeof call.arguments === "object" ? call.arguments : {}) as Record<string, unknown>;
  const field = (name: string) => (typeof args[name] === "string" ? (args[name] as string) : "");
  if (call.name === "execute_bash") return `Run ${field("command")}`.trim();
  const path = field("path") || field("file_path");
  return `${call.name}${path ? ` ${path}` : ""}`;
}

type Run = {
  cancelAsked: boolean;
  pauseAsked: boolean;
  halted: Halt | null;
  halt: (why: Halt) => void;
  stop: () => Promise<void>;
  checkpoint: Checkpoint | null;
  pending: { resolve: (checkpoint: Checkpoint) => void; reject: (error: Error) => void }[];
};

type RunInput = { taskId: string; alias: string; text: string; work: { base: string; diff: string } | null; stepLog: StepLog; firstStep: number };

export type NanocoderOptions = {
  /** Where the binary is. The guest image puts it on the path. */
  bin?: string;
  /** Nothing is heard until the run ends, so this is how long a run may take at all. */
  quietMs?: number;
  /** Sees each run's report, for the checks. */
  onReport?: (report: NanocoderReport | null) => void;
};

export function createNanocoderAdapter(options: NanocoderOptions = {}): EngineAdapter {
  const bin = options.bin ?? "nanocoder";
  const runs = new Map<string, Run>();

  async function* execute(input: RunInput, sandbox: SandboxHandle): AsyncGenerator<EngineEvent> {
    const run: Run = {
      cancelAsked: false,
      pauseAsked: false,
      halted: null,
      halt(why) {
        run.halted ??= why;
      },
      stop: async () => undefined,
      checkpoint: null,
      pending: [],
    };
    runs.set(input.taskId, run);
    const stepLog: StepLog = [...input.stepLog];
    let step = input.firstStep - 1;
    let base = "";

    const checkpointNow = async (summary: string): Promise<Checkpoint> => {
      const { diff, overLimit } = base ? await captureDiff(sandbox, base) : { diff: "", overLimit: false };
      return Checkpoint.parse({
        taskId: input.taskId,
        step: Math.max(step, 0),
        taskFile: composeTaskFile({ text: input.text, work: base ? { base, diff: overLimit ? "x".repeat(800_001) : diff } : null }),
        stepLog,
        summary: clip(summary, 10_000),
        createdAt: new Date().toISOString(),
      });
    };

    try {
      try {
        base = await restoreWork(sandbox, input.work);
        await writeFile(sandbox, TASK_PATH, resumePrompt(input.text, input.stepLog, input.work !== null));
        await writeFile(sandbox, `${CONFIG_DIR}/agents.config.json`, nanocoderConfig(sandbox.gateway.baseUrl, input.alias));
        // Its model catalogue comes from the internet, which the VM doesn't have. An empty one that never expires.
        await writeFile(sandbox, MODELS_CACHE, JSON.stringify({ data: {}, fetchedAt: 0, expiresAt: 9_999_999_999_999 }));
      } catch (error) {
        yield { type: "failed", step: null, message: clip(error instanceof Error ? error.message : "the sandbox failed", 10_000), retryable: false };
        return;
      }

      const command = ["sh", "-c", 'p="$0"; exec "$1" --provider warpcore --model "$2" --mode yolo --trust-directory --json run --prompt-file "$p"', TASK_PATH, bin, input.alias];
      const env = {
        WARPCORE_GATEWAY_KEY: sandbox.gateway.apiKey,
        NANOCODER_CONFIG_DIR: CONFIG_DIR,
        NANOCODER_NO_UPDATE_CHECK: "1",
        NANOCODER_LOG_DISABLE_FILE: "true",
        NANOCODER_MAX_TURNS: MAX_TURNS,
        NO_COLOR: "1",
      };
      const output = sandbox.exec(command, { env, cwd: sandbox.workdir })[Symbol.asyncIterator]();
      run.stop = async () => {
        await output.return?.();
      };
      run.halt = (why) => {
        if (run.halted) return;
        run.halted = why;
        void output.return?.();
      };
      const silence = watchSilence((trip) => run.halt(haltFor(trip)), { modelMs: options.quietMs ?? TOOL_SILENCE_MS, toolMs: options.quietMs ?? TOOL_SILENCE_MS });
      let stdout = "";
      let stderrTail = "";
      let exitCode: number | null = null;
      let tooLong = false;
      try {
        for (let next = await output.next(); !next.done; next = await output.next()) {
          silence.heard(false);
          if (next.value.type === "exit") exitCode = next.value.code;
          else if (next.value.type === "stderr") stderrTail = (stderrTail + next.value.text).slice(-2000);
          else {
            stdout += next.value.text;
            if (stdout.length > MAX_REPORT) {
              tooLong = true;
              await output.return?.();
              break;
            }
          }
        }
      } catch (error) {
        if (!run.halted) {
          if (!run.cancelAsked) yield { type: "failed", step: null, message: clip(scrub(error instanceof Error ? error.message : "the sandbox stopped"), 10_000), retryable: true };
          return;
        }
      } finally {
        silence.stop();
      }
      if (run.cancelAsked) return;
      if (tooLong) {
        yield { type: "failed", step: null, message: "The engine sent more than the adapter can read.", retryable: false };
        return;
      }

      const report = run.halted ? null : parseReport(stdout);
      options.onReport?.(report);

      // Each tool call is a step of its own, as Claude Code's turns are, with a command's output under it.
      for (const call of report?.toolCalls ?? []) {
        step += 1;
        const title = clip(callTitle(call), 500);
        yield { type: "step_started", step, title };
        const shown = call.error ?? call.result ?? "";
        if (call.name === "execute_bash" && shown) yield { type: "command_output", step, stream: call.error ? "stderr" : "stdout", text: clip(shown, 1_000_000) };
        const summary = clip(call.error ? `Failed: ${call.error}` : title, 10_000);
        stepLog.push({ step, title, summary });
        yield { type: "step_done", step, summary };
      }

      if (run.pauseAsked && !run.halted) {
        run.checkpoint = await checkpointNow(stepLog.at(-1)?.summary ?? "");
        return;
      }

      const halted = run.halted as Halt | null;
      let said: string;
      if (halted) said = halted.note;
      else if (!report) {
        const detail = scrub(stderrTail.trim());
        yield { type: "failed", step: null, message: clip(`The engine stopped without a report (exit ${exitCode ?? "unknown"}).${detail ? ` ${detail}` : ""}`, 10_000), retryable: true };
        return;
      } else if (report.kind !== "success") {
        const text = scrub(report.message ?? report.finalText ?? "") || "The engine reported an error.";
        const capped = /budget has been exceeded/i.test(text);
        yield { type: "failed", step: null, message: clip(capped ? "The task reached its spend cap." : text, 10_000), retryable: !capped && report.kind !== "tool-approval-required" };
        return;
      } else said = (report.finalText ?? "").replace(STRAY_TOOL_TAG, "");

      if (!halted && PRINTED_TOOL_CALL.test(said)) {
        yield { type: "failed", step: null, message: "The model printed a tool call as text instead of making it, so the work stopped early.", retryable: true };
        return;
      }

      step += 1;
      const finalStep = step;
      yield { type: "step_started", step: finalStep, title: "Finish" };
      const fileEvents = async function* (): AsyncGenerator<EngineEvent> {
        for (const [path, entry] of await changedFiles(sandbox, base)) {
          const event = EngineEvent.safeParse({ type: "file_changed", step: finalStep, path, change: entry.change, ...(entry.fromPath ? { fromPath: entry.fromPath } : {}) });
          if (event.success) yield event.data;
        }
      };

      const lastLine = said.trim().split("\n").at(-1) ?? "";
      const question = QUESTION.exec(lastLine)?.[1] ?? (run.pauseAsked || halted ? null : await judgedQuestion(sandbox, input.alias, input.text, said, run));
      if (run.cancelAsked) return;
      if (question) {
        yield* fileEvents();
        stepLog.push({ step: finalStep, title: "Asked a question", summary: clip(question, 10_000) });
        run.checkpoint = await checkpointNow(`Waiting for an answer: ${question}`);
        yield { type: "needs_input", step: finalStep, question: clip(question, 10_000) };
        return;
      }

      const { diff, overLimit } = await captureDiff(sandbox, base);
      yield* fileEvents();
      if (overLimit) {
        yield { type: "failed", step: finalStep, message: "The changes are too large to review as one diff.", retryable: false };
        return;
      }
      if (halted && !diff) {
        yield { type: "failed", step: finalStep, message: clip(halted.failure, 10_000), retryable: true };
        return;
      }
      if (diff) yield { type: "proposal", step: finalStep, proposalId: `${input.taskId}:${finalStep}`, summary: clip(said, 10_000), diff };
      const summary = clip(said.trim() || "Finished", 10_000);
      stepLog.push({ step: finalStep, title: "Finish", summary });
      yield { type: "step_done", step: finalStep, summary };
      if (run.pauseAsked) run.checkpoint = await checkpointNow(said);
    } finally {
      for (const waiting of run.pending.splice(0)) {
        if (run.checkpoint) waiting.resolve(run.checkpoint);
        else waiting.reject(new Error("the task ended before it could pause"));
      }
      if (!run.checkpoint || run.pauseAsked) runs.delete(input.taskId);
      await run.stop();
    }
  }

  return {
    id: "nanocoder",

    start(task: TaskSpec, sandbox: SandboxHandle): AsyncIterable<EngineEvent> {
      if (task.mode === "direct") return refuse("Nanocoder runs only through the gateway.");
      return execute({ taskId: task.id, alias: task.alias, text: task.instructions, work: null, stepLog: [], firstStep: 0 }, sandbox);
    },

    /** Nothing can be stopped between its steps, so a pause waits for the run to end and keeps where it got to. */
    pause(taskId: string): Promise<Checkpoint> {
      const run = runs.get(taskId);
      if (!run) return Promise.reject(new Error("that task isn't running"));
      if (run.checkpoint) {
        runs.delete(taskId);
        return Promise.resolve(run.checkpoint);
      }
      run.pauseAsked = true;
      return new Promise((resolve, reject) => run.pending.push({ resolve, reject }));
    },

    resume(checkpoint: Checkpoint, alias: string, sandbox: SandboxHandle): AsyncIterable<EngineEvent> {
      const parsed = Checkpoint.parse(checkpoint);
      const { text, work } = parseTaskFile(parsed.taskFile);
      return execute({ taskId: parsed.taskId, alias, text, work, stepLog: parsed.stepLog, firstStep: parsed.step + 1 }, sandbox);
    },

    async stop(taskId: string, reason: string): Promise<void> {
      runs.get(taskId)?.halt({ note: reason, failure: reason });
    },

    async cancel(taskId: string): Promise<void> {
      const run = runs.get(taskId);
      if (!run) return;
      run.cancelAsked = true;
      runs.delete(taskId);
      await run.stop();
    },
  };
}

async function* refuse(message: string): AsyncGenerator<EngineEvent> {
  yield { type: "failed", step: null, message, retryable: false };
}
