import { Checkpoint, EngineEvent, type EngineAdapter, type SandboxHandle, type TaskSpec } from "@warpcore/contracts";
import { z } from "zod";
import {
  CONTEXT_TOKENS,
  DEFAULT_CONTEXT_TOKENS,
  PRINTED_TOOL_CALL,
  QUESTION,
  STRAY_TOOL_TAG,
  SYSTEM_NOTE,
  TASK_PATH,
  type EnginePlace,
  type Launch,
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
import { type ModelUse, ourStep } from "./claude-code-stream";
import { CallGuard, type Halt, haltFor, watchSilence } from "./run-guard";
import { composeTaskFile, parseTaskFile } from "./task-file";

/**
 * OpenAI's Codex CLI (https://github.com/openai/codex), dec-05's second engine. Read at rust-v0.167.0 before it was
 * pinned. What shaped this adapter:
 *
 * - It speaks only the Responses API: `wire_api = "chat"` is refused. So it needs the gateway's `/v1/responses`,
 *   bridged by LiteLLM to the alias's chat models, and the sandbox's route has to allow that path.
 * - `codex exec --json` streams JSON lines: items start and complete (commands, file changes, messages), and the
 *   turn completes or fails. So the stuck-run checks see each call as it happens, as they do for Claude Code.
 * - A custom provider with `env_key` needs no login, and never fetches a model list. exec mode never waits for a
 *   person: approvals are off, and its own sandbox is off too, since the VM is the boundary.
 * - Off: hosted web search (full access would turn it on), subagents, image tools, analytics, history and session
 *   files. A repo's own `.codex/config.toml` isn't trusted in a fresh home, and `-c` wins over it anyway.
 */
export const CODEX_VERSION = "0.167.0";
const CODEX_HOME = "/home/task/.codex";
const MAX_LINE = 16 * 1024 * 1024;

/** As `-c key=value`, each value TOML. Strings are quoted, so a value can't be read as anything else. */
export function codexOverrides(baseUrl: string, alias: string): string[] {
  const text = (value: string) => JSON.stringify(value);
  const settings: [string, string][] = [
    ["model", text(alias)],
    ["model_provider", text("warpcore")],
    ["model_providers.warpcore.name", text("Warpcore gateway")],
    ["model_providers.warpcore.base_url", text(`${baseUrl.replace(/\/$/, "")}/v1`)],
    ["model_providers.warpcore.env_key", text("WARPCORE_GATEWAY_KEY")],
    ["model_providers.warpcore.wire_api", text("responses")],
    ["model_providers.warpcore.request_max_retries", "2"],
    ["model_providers.warpcore.stream_idle_timeout_ms", "600000"],
    ["model_context_window", CONTEXT_TOKENS[alias] ?? DEFAULT_CONTEXT_TOKENS],
    ["model_auto_compact_token_limit", String(Math.floor(Number(CONTEXT_TOKENS[alias] ?? DEFAULT_CONTEXT_TOKENS) * 0.8))],
    ["model_reasoning_summary", text("none")],
    ["web_search", text("disabled")],
    // The task carries the repo's guide (repo-guide.ts), the same for every engine.
    ["project_doc_max_bytes", "0"],
    ["history.persistence", text("none")],
    ["analytics.enabled", "false"],
    ["feedback.enabled", "false"],
    ["otel.metrics_exporter", text("none")],
    ["tools.experimental_request_user_input.enabled", "false"],
    ["features.multi_agent", "false"],
    ["features.apps", "false"],
    ["features.plugins", "false"],
    ["features.tool_suggest", "false"],
    ["features.image_generation", "false"],
    ["features.view_image", "false"],
    ["features.sleep_tool", "false"],
    ["features.browser_use", "false"],
    ["features.computer_use", "false"],
    ["features.shell_snapshot", "false"],
  ];
  return settings.flatMap(([key, value]) => ["-c", `${key}=${value}`]);
}

const Item = z
  .object({
    id: z.string(),
    type: z.string(),
    text: z.string().optional(),
    command: z.string().optional(),
    aggregated_output: z.string().optional(),
    exit_code: z.number().nullable().optional(),
    status: z.string().optional(),
    changes: z.array(z.object({ path: z.string(), kind: z.string() }).passthrough()).optional(),
    message: z.string().optional(),
    /** One of Warpcore's tools (mcp_tool_call). */
    tool: z.string().optional(),
    arguments: z.unknown().optional(),
  })
  .passthrough();
const Line = z.discriminatedUnion("type", [
  z.object({ type: z.literal("item.started"), item: Item }).passthrough(),
  z.object({ type: z.literal("item.updated"), item: Item }).passthrough(),
  z.object({ type: z.literal("item.completed"), item: Item }).passthrough(),
  z.object({ type: z.literal("turn.completed"), usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }).passthrough().optional() }).passthrough(),
  z.object({ type: z.literal("turn.failed"), error: z.object({ message: z.string() }).passthrough().optional() }).passthrough(),
  z.object({ type: z.literal("error"), message: z.string().optional() }).passthrough(),
]);
export type CodexLine = z.infer<typeof Line>;
/** What this adapter reads: Codex's own lines, and tokens as they're used, from an engine that says so. */
export type EngineLine = CodexLine | { type: "used"; used: ModelUse[] };

/** A line of `codex exec --json`, or null for one it doesn't need, or doesn't recognize. */
export function parseCodexLine(raw: string): CodexLine | null {
  try {
    const parsed = Line.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

type Run = {
  pauseAsked: boolean;
  cancelAsked: boolean;
  halted: Halt | null;
  halt: (why: Halt) => void;
  stop: () => Promise<void>;
  checkpoint: Checkpoint | null;
  pending: { resolve: (checkpoint: Checkpoint) => void; reject: (error: Error) => void }[];
};

type RunInput = { taskId: string; alias: string; text: string; work: { base: string; diff: string } | null; stepLog: StepLog; firstStep: number };

export type CodexOptions = {
  bin?: string;
  silence?: { modelMs?: number; toolMs?: number };
  guard?: { loop?: number; retry?: number };
  /** Where it runs. A VM, unless said. */
  place?: EnginePlace;
  /** For another engine that works the same way: turns what it says into these lines. One for each run. */
  reader?: () => (raw: string) => EngineLine | null;
  /** Told what a run used, once its turn completes. Codex doesn't say which model answered. */
  onUsed?: (used: ModelUse[]) => void;
};

export function createCodexAdapter(options: CodexOptions = {}): EngineAdapter {
  const bin = options.bin ?? "codex";
  const inVm: Pick<EnginePlace, "work"> = {
    async work(sandbox, alias, prompt) {
      // Codex has no flag for extra system instructions, so they lead the prompt, as the task's own note does.
      await writeFile(sandbox, TASK_PATH, `${SYSTEM_NOTE}\n\n${prompt}`);
      await collect(sandbox, ["mkdir", "-p", CODEX_HOME]);
      // The prompt on stdin, with `-`: a prompt argument as well would make it read stdin too, and append it.
      const command = [
        "sh",
        "-c",
        'p="$0"; b="$1"; shift; exec "$b" exec --json --ephemeral --dangerously-bypass-approvals-and-sandbox --skip-git-repo-check "$@" - < "$p"',
        TASK_PATH,
        bin,
        ...codexOverrides(sandbox.gateway.baseUrl, alias),
      ];
      return { command, options: { env: { CODEX_HOME, WARPCORE_GATEWAY_KEY: sandbox.gateway.apiKey, NO_COLOR: "1" }, cwd: sandbox.workdir } };
    },
  };
  const place = options.place;
  const runs = new Map<string, Run>();

  async function* execute(input: RunInput, sandbox: SandboxHandle): AsyncGenerator<EngineEvent> {
    const run: Run = {
      pauseAsked: false,
      cancelAsked: false,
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
    /** Codex can give a change's path from the root; git gives it from the repo. */
    const inRepo = (path: string) => (path.startsWith(`${sandbox.workdir}/`) ? path.slice(sandbox.workdir.length + 1) : path);
    let step = input.firstStep - 1;
    let open: { step: number; title: string; text: string } | null = null;
    let reported = new Map<string, string>();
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

    /** `later` are paths that belong to the next step: an edit is reported only once it's made. */
    async function* fileEvents(at: number, later: ReadonlySet<string> = new Set()): AsyncGenerator<EngineEvent> {
      const now = await changedFiles(sandbox, base);
      const seen = new Map<string, string>();
      for (const [path, entry] of now) {
        if (later.has(path)) {
          const before = reported.get(path);
          if (before !== undefined) seen.set(path, before);
          continue;
        }
        const stamp = `${entry.change}:${entry.fromPath ?? ""}`;
        seen.set(path, stamp);
        if (reported.get(path) === stamp) continue;
        const event = EngineEvent.safeParse({ type: "file_changed", step: at, path, change: entry.change, ...(entry.fromPath ? { fromPath: entry.fromPath } : {}) });
        if (event.success) yield event.data;
      }
      reported = seen;
    }

    async function* closeStep(later?: ReadonlySet<string>): AsyncGenerator<EngineEvent> {
      if (!open) return;
      const closing = open;
      open = null;
      yield* fileEvents(closing.step, later);
      const summary = clip(closing.text.trim() || closing.title, 10_000);
      stepLog.push({ step: closing.step, title: clip(closing.title, 500), summary });
      yield { type: "step_done", step: closing.step, summary };
    }

    try {
      let launch: Launch;
      try {
        base = await restoreWork(sandbox, input.work, place?.patch);
        launch = await (place ?? inVm).work(sandbox, input.alias, resumePrompt(input.text, input.stepLog, input.work !== null));
      } catch (error) {
        yield { type: "failed", step: null, message: clip(error instanceof Error ? error.message : "the sandbox failed", 10_000), retryable: false };
        return;
      }

      const output = sandbox.exec(launch.command, launch.options)[Symbol.asyncIterator]();
      run.stop = async () => {
        await output.return?.();
      };
      run.halt = (why) => {
        if (run.halted) return;
        run.halted = why;
        void output.return?.();
      };

      const read = options.reader?.() ?? parseCodexLine;
      const guard = new CallGuard(options.guard);
      const running = new Set<string>();
      const silence = watchSilence((trip) => run.halt(haltFor(trip)), options.silence);
      let completed = false;
      let turnFailed: string | null = null;
      let lastMessage = "";
      let stderrTail = "";
      let exitCode: number | null = null;
      let buffered = "";
      let broken: string | null = null;
      let stoppedAtBoundary = false;

      /** A new step, unless a pause is waiting for this boundary. */
      async function* begin(title: string, later?: ReadonlySet<string>): AsyncGenerator<EngineEvent, boolean> {
        yield* closeStep(later);
        if (run.pauseAsked) {
          stoppedAtBoundary = true;
          return false;
        }
        step += 1;
        open = { step, title, text: "" };
        yield { type: "step_started", step, title: clip(title, 500) };
        return true;
      }

      try {
        reading: for (let next = await output.next(); !next.done; next = await output.next()) {
          const part = next.value;
          silence.heard(running.size > 0);
          if (part.type === "exit") {
            exitCode = part.code;
            continue;
          }
          if (part.type === "stderr") {
            stderrTail = (stderrTail + part.text).slice(-2000);
            continue;
          }
          buffered += part.text;
          if (buffered.length > MAX_LINE) {
            broken = "The engine sent more than the adapter can read in one line.";
            break;
          }
          for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
            const line = read(buffered.slice(0, at));
            buffered = buffered.slice(at + 1);
            if (!line) continue;
            if (line.type === "used") options.onUsed?.(line.used);
            else if (line.type === "turn.completed") {
              if (!completed && line.usage) options.onUsed?.([{ model: "auto", inputTokens: line.usage.input_tokens, outputTokens: line.usage.output_tokens, costUsd: null }]);
              completed = true;
              silence.stop();
            } else if (line.type === "turn.failed") {
              turnFailed = line.error?.message ?? "The turn failed.";
            } else if (line.type === "item.started" && line.item.type === "command_execution") {
              const item = line.item;
              running.add(item.id);
              const trip = guard.call({ id: item.id, name: "Bash", input: { command: item.command ?? "" } });
              if (trip) run.halt(haltFor(trip));
              if (run.halted) break reading;
              if (!(yield* begin(`Run ${item.command ?? ""}`.trim()))) break reading;
            } else if (line.type === "item.started" && line.item.type === "mcp_tool_call") {
              const { id, tool = "", arguments: given } = line.item;
              const input = given && typeof given === "object" ? (given as Record<string, unknown>) : {};
              running.add(id);
              const trip = guard.call({ id, name: tool, input });
              if (trip) run.halt(haltFor(trip));
              if (run.halted) break reading;
              if (!(yield* begin(ourStep(tool, input) ?? tool))) break reading;
            } else if (line.type === "item.completed") {
              const item = line.item;
              if (item.type === "mcp_tool_call") {
                running.delete(item.id);
                const trip = guard.result(item.id, item.status === "failed");
                if (trip) {
                  run.halt(haltFor(trip));
                  break reading;
                }
                continue;
              }
              if (item.type === "command_execution") {
                running.delete(item.id);
                const failed = item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0);
                if (open && item.aggregated_output) yield { type: "command_output", step: (open as { step: number }).step, stream: failed ? "stderr" : "stdout", text: clip(item.aggregated_output, 1_000_000) };
                const trip = guard.result(item.id, failed);
                if (trip) {
                  run.halt(haltFor(trip));
                  break reading;
                }
              } else if (item.type === "file_change") {
                const paths = (item.changes ?? []).map((change) => inRepo(change.path)).join(", ");
                const trip = guard.call({ id: item.id, name: "Edit", input: { changes: item.changes ?? [] } }) ?? guard.result(item.id, item.status === "failed");
                if (trip) {
                  run.halt(haltFor(trip));
                  break reading;
                }
                if (!(yield* begin(`Edit ${paths}`.trim(), new Set((item.changes ?? []).map((change) => inRepo(change.path)))))) break reading;
              } else if (item.type === "agent_message" && item.text) {
                lastMessage = item.text;
                if (open) (open as { text: string }).text += item.text;
              }
            }
          }
          silence.heard(running.size > 0);
        }
      } catch (error) {
        if (!run.halted && !stoppedAtBoundary) {
          if (!run.cancelAsked) yield { type: "failed", step: open ? (open as { step: number }).step : null, message: clip(scrub(error instanceof Error ? error.message : "the sandbox stopped"), 10_000), retryable: true };
          return;
        }
      } finally {
        silence.stop();
        await output.return?.();
      }

      if (run.cancelAsked) return;
      if (stoppedAtBoundary) {
        run.checkpoint = await checkpointNow(stepLog.at(-1)?.summary ?? "");
        return;
      }
      const failedStep = open ? (open as { step: number }).step : null;
      if (broken) {
        yield { type: "failed", step: failedStep, message: broken, retryable: false };
        return;
      }
      const halted = run.halted as Halt | null;
      let said: string;
      if (halted) said = `${lastMessage.trim()}\n\n${halted.note}`.trim();
      else if (turnFailed !== null || !completed) {
        const detail = scrub(turnFailed ?? stderrTail.trim());
        const capped = /budget has been exceeded/i.test(detail);
        yield {
          type: "failed",
          step: failedStep,
          message: clip(capped ? "It reached its spend cap." : `The engine stopped without finishing (exit ${exitCode ?? "unknown"}).${detail ? ` ${detail}` : ""}`, 10_000),
          retryable: !capped,
        };
        return;
      } else said = lastMessage.replace(STRAY_TOOL_TAG, "");

      if (!halted && PRINTED_TOOL_CALL.test(said)) {
        yield { type: "failed", step: failedStep, message: "The model printed a tool call as text instead of making it, so the work stopped early.", retryable: true };
        return;
      }

      if (!open) {
        step += 1;
        open = { step, title: "Finish", text: said };
        yield { type: "step_started", step, title: "Finish" };
      }
      const finalStep = (open as { step: number }).step;
      const lastLine = said.trim().split("\n").at(-1) ?? "";
      const question = QUESTION.exec(lastLine)?.[1] ?? (run.pauseAsked || halted ? null : await judgedQuestion(sandbox, input.alias, input.text, said, run, place));
      if (run.cancelAsked) return;
      if (question) {
        yield* fileEvents(finalStep);
        stepLog.push({ step: finalStep, title: "Asked a question", summary: clip(question, 10_000) });
        run.checkpoint = await checkpointNow(`Waiting for an answer: ${question}`);
        yield { type: "needs_input", step: finalStep, question: clip(question, 10_000) };
        return;
      }
      const { diff, overLimit } = await captureDiff(sandbox, base);
      yield* fileEvents(finalStep);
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
      stepLog.push({ step: finalStep, title: clip((open as { title: string }).title, 500), summary });
      open = null;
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
    id: "codex",
    start(task: TaskSpec, sandbox: SandboxHandle): AsyncIterable<EngineEvent> {
      if (task.mode === "direct") return refuse("Codex with a personal login isn't available in a sandbox.");
      return execute({ taskId: task.id, alias: task.alias, text: task.instructions, work: null, stepLog: [], firstStep: 0 }, sandbox);
    },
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
