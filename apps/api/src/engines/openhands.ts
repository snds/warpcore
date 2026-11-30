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
  judgedQuestion,
  restoreWork,
  resumePrompt,
  scrub,
  writeFile,
} from "./claude-code";
import { CallGuard, type Halt, haltFor, watchSilence } from "./run-guard";
import { composeTaskFile, parseTaskFile } from "./task-file";

/**
 * OpenHands (https://github.com/OpenHands), dec-05's third engine. Read at CLI 1.16.0 and SDK 1.21.0 (again at SDK 1.65.0) before it was
 * pinned. What shaped this adapter:
 *
 * - The CLI can't be held to a few tools (its runtime config always adds task tracking and sub-agents), always asks
 *   PyPI for a newer version, and prints its JSON among plain lines. So the adapter drives the SDK itself, with a
 *   short runner script: the terminal and the file editor only, no skills, no condenser, no visualizer.
 * - The runner prints each event as one JSON line as it happens, so the stuck-run checks see each call live.
 * - LiteLLM inside it talks to the gateway as an OpenAI-compatible endpoint, with the task's key. Nothing logs in.
 * - Its own stuck detector stays on, and ends a run as `stuck`; that ends here as a loop, keeping the work.
 */
export const OPENHANDS_SDK_VERSION = "1.65.0";
/** Where the guest build puts the SDK's own Python. */
export const OPENHANDS_PYTHON = "/opt/openhands/bin/python";
const RUNNER_PATH = "/home/task/.warpcore/openhands_run.py";
const SYSTEM_PATH = "/home/task/.warpcore/system.md";
const MAX_STEPS = "100";
const MAX_LINE = 16 * 1024 * 1024;

/**
 * Runs one conversation and prints its events, one JSON object a line. Everything it needs comes from the
 * environment and two files, so nothing from the task is ever part of the code.
 */
export const OPENHANDS_RUNNER = `import json, os, sys

# No network but the gateway: keep LiteLLM's cost map and every library's telemetry local.
os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "True"
os.environ["ANONYMIZED_TELEMETRY"] = "false"
os.environ["POSTHOG_DISABLED"] = "1"

from pydantic import SecretStr
from openhands.sdk import LLM, Agent, AgentContext, Conversation, Tool
from openhands.tools.file_editor import FileEditorTool
from openhands.tools.terminal import TerminalTool

env = os.environ
out = sys.stdout


def emit(record):
    out.write(json.dumps(record, default=str) + "\\n")
    out.flush()


def on_event(event):
    kind = type(event).__name__
    if kind == "SystemPromptEvent":
        return
    record = event.model_dump(mode="json")
    record["kind"] = kind
    emit(record)


def read(path):
    with open(path, encoding="utf-8") as file:
        return file.read()


llm = LLM(
    usage_id="agent",
    model="openai/" + env["WC_ALIAS"],
    base_url=env["WC_BASE_URL"],
    api_key=SecretStr(env["WARPCORE_GATEWAY_KEY"]),
    num_retries=2,
    timeout=600,
    max_input_tokens=int(env["WC_CONTEXT_TOKENS"]),
    max_output_tokens=int(env["WC_OUTPUT_TOKENS"]),
    caching_prompt=False,
    log_completions=False,
)
agent = Agent(
    llm=llm,
    tools=[Tool(name=TerminalTool.name), Tool(name=FileEditorTool.name)],
    agent_context=AgentContext(system_message_suffix=read(env["WC_SYSTEM_PATH"])),
)
conversation = Conversation(agent=agent, workspace=os.getcwd(), callbacks=[on_event], visualizer=None, max_iteration_per_run=int(env["WC_MAX_STEPS"]))
conversation.send_message(read(env["WC_TASK_PATH"]))
try:
    conversation.run()
finally:
    status = conversation.state.execution_status
    emit({"kind": "WarpcoreEnd", "status": str(getattr(status, "value", status))})
`;

const Content = z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()).optional();
const Action = z
  .object({
    kind: z.string().optional(),
    command: z.string().optional(),
    path: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();
const Line = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ActionEvent"), id: z.string(), tool_name: z.string().optional(), tool_call_id: z.string().optional(), action: Action.nullable().optional(), thought: z.array(z.object({ text: z.string().optional() }).passthrough()).optional() }).passthrough(),
  z
    .object({
      kind: z.literal("ObservationEvent"),
      action_id: z.string().optional(),
      tool_call_id: z.string().optional(),
      observation: z.object({ content: Content, is_error: z.boolean().optional(), exit_code: z.number().nullable().optional() }).passthrough(),
    })
    .passthrough(),
  z.object({ kind: z.literal("AgentErrorEvent"), tool_call_id: z.string().optional(), error: z.string().optional() }).passthrough(),
  z.object({ kind: z.literal("ConversationErrorEvent"), code: z.string().optional(), detail: z.string().optional() }).passthrough(),
  z.object({ kind: z.literal("MessageEvent"), source: z.string().optional(), llm_message: z.object({ content: Content }).passthrough().optional() }).passthrough(),
  z.object({ kind: z.literal("WarpcoreEnd"), status: z.string() }).passthrough(),
]);
export type OpenHandsLine = z.infer<typeof Line>;

/** A line from the runner, or null for one it doesn't need, or doesn't recognize. */
export function parseOpenHandsLine(raw: string): OpenHandsLine | null {
  if (!raw.startsWith("{")) return null;
  try {
    const parsed = Line.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const textOf = (content: z.infer<typeof Content>) => (content ?? []).map((part) => part.text ?? "").join("");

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

export type OpenHandsOptions = {
  python?: string;
  silence?: { modelMs?: number; toolMs?: number };
  guard?: { loop?: number; retry?: number };
};

export function createOpenHandsAdapter(options: OpenHandsOptions = {}): EngineAdapter {
  const python = options.python ?? OPENHANDS_PYTHON;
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

    async function* fileEvents(at: number): AsyncGenerator<EngineEvent> {
      const now = await changedFiles(sandbox, base);
      const seen = new Map<string, string>();
      for (const [path, entry] of now) {
        const stamp = `${entry.change}:${entry.fromPath ?? ""}`;
        seen.set(path, stamp);
        if (reported.get(path) === stamp) continue;
        const event = EngineEvent.safeParse({ type: "file_changed", step: at, path, change: entry.change, ...(entry.fromPath ? { fromPath: entry.fromPath } : {}) });
        if (event.success) yield event.data;
      }
      reported = seen;
    }

    async function* closeStep(): AsyncGenerator<EngineEvent> {
      if (!open) return;
      const closing = open;
      open = null;
      yield* fileEvents(closing.step);
      const summary = clip(closing.text.trim() || closing.title, 10_000);
      stepLog.push({ step: closing.step, title: clip(closing.title, 500), summary });
      yield { type: "step_done", step: closing.step, summary };
    }

    try {
      try {
        base = await restoreWork(sandbox, input.work);
        await writeFile(sandbox, TASK_PATH, resumePrompt(input.text, input.stepLog, input.work !== null));
        await writeFile(sandbox, SYSTEM_PATH, SYSTEM_NOTE);
        await writeFile(sandbox, RUNNER_PATH, OPENHANDS_RUNNER);
      } catch (error) {
        yield { type: "failed", step: null, message: clip(error instanceof Error ? error.message : "the sandbox failed", 10_000), retryable: false };
        return;
      }

      const env = {
        WARPCORE_GATEWAY_KEY: sandbox.gateway.apiKey,
        WC_ALIAS: input.alias,
        WC_BASE_URL: `${sandbox.gateway.baseUrl.replace(/\/$/, "")}/v1`,
        WC_CONTEXT_TOKENS: CONTEXT_TOKENS[input.alias] ?? DEFAULT_CONTEXT_TOKENS,
        WC_OUTPUT_TOKENS: OUTPUT_TOKENS[input.alias] ?? "16384",
        WC_MAX_STEPS: MAX_STEPS,
        WC_SYSTEM_PATH: SYSTEM_PATH,
        WC_TASK_PATH: TASK_PATH,
        NO_COLOR: "1",
        PYTHONUNBUFFERED: "1",
        PYTHONDONTWRITEBYTECODE: "1",
      };
      // -I: the repo is the working directory, and nothing in it gets to be imported as part of the runner.
      const output = sandbox.exec([python, "-I", RUNNER_PATH], { env, cwd: sandbox.workdir })[Symbol.asyncIterator]();
      run.stop = async () => {
        await output.return?.();
      };
      run.halt = (why) => {
        if (run.halted) return;
        run.halted = why;
        void output.return?.();
      };

      const guard = new CallGuard(options.guard);
      const running = new Set<string>();
      const silence = watchSilence((trip) => run.halt(haltFor(trip)), options.silence);
      let endStatus: string | null = null;
      let conversationError: string | null = null;
      let lastMessage = "";
      let stderrTail = "";
      let exitCode: number | null = null;
      let buffered = "";
      let broken: string | null = null;
      let stoppedAtBoundary = false;

      async function* begin(title: string): AsyncGenerator<EngineEvent, boolean> {
        yield* closeStep();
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
            const line = parseOpenHandsLine(buffered.slice(0, at).trim());
            buffered = buffered.slice(at + 1);
            if (!line) continue;
            if (line.kind === "WarpcoreEnd") {
              endStatus = line.status;
              silence.stop();
            } else if (line.kind === "ConversationErrorEvent") {
              conversationError = line.code === "MaxIterationsReached" ? "max_steps" : scrub(`${line.code ?? "error"}: ${line.detail ?? ""}`);
            } else if (line.kind === "MessageEvent") {
              if (line.source === "agent") {
                const text = textOf(line.llm_message?.content);
                if (text) lastMessage = text;
              }
            } else if (line.kind === "ActionEvent") {
              const action = line.action ?? {};
              const id = line.tool_call_id ?? line.id;
              const thought = (line.thought ?? []).map((part) => part.text ?? "").join("");
              if (thought && open) (open as { text: string }).text += thought;
              if (action.kind === "FinishAction" || line.tool_name === "finish") {
                lastMessage = action.message ?? lastMessage;
                continue;
              }
              if (action.kind === "ThinkAction" || line.tool_name === "think") continue;
              const editor = action.kind === "FileEditorAction" || action.path !== undefined;
              const title = editor ? `${action.command === "view" ? "Read" : "Edit"} ${inRepo(action.path ?? "")}` : `Run ${action.command ?? ""}`;
              running.add(id);
              const trip = guard.call({ id, name: editor ? "Edit" : "Bash", input: action });
              if (trip) run.halt(haltFor(trip));
              if (run.halted) break reading;
              if (!(yield* begin(title.trim()))) break reading;
            } else if (line.kind === "ObservationEvent") {
              const id = line.tool_call_id ?? line.action_id ?? "";
              running.delete(id);
              const observation = line.observation;
              const failed = observation.is_error === true || (typeof observation.exit_code === "number" && observation.exit_code !== 0);
              const text = textOf(observation.content);
              if (open && text) yield { type: "command_output", step: (open as { step: number }).step, stream: failed ? "stderr" : "stdout", text: clip(text, 1_000_000) };
              const trip = guard.result(id, failed);
              if (trip) {
                run.halt(haltFor(trip));
                break reading;
              }
            } else if (line.kind === "AgentErrorEvent") {
              const id = line.tool_call_id ?? "";
              running.delete(id);
              if (open && line.error) yield { type: "command_output", step: (open as { step: number }).step, stream: "stderr", text: clip(line.error, 1_000_000) };
              const trip = guard.result(id, true);
              if (trip) {
                run.halt(haltFor(trip));
                break reading;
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
      // Its own stuck detector, and its step limit, end a run the way the guards do: the work is kept.
      if (!run.halted && endStatus === "stuck") run.halt(haltFor({ kind: "loop", reason: "kept repeating itself, by OpenHands' own check" }));
      if (!run.halted && conversationError === "max_steps") run.halt(haltFor({ kind: "loop", reason: `used all ${MAX_STEPS} of its steps without finishing` }));
      const halted = run.halted as Halt | null;
      let said: string;
      if (halted) said = `${lastMessage.trim()}\n\n${halted.note}`.trim();
      else if (endStatus !== "finished") {
        const detail = scrub(conversationError ?? stderrTail.trim());
        const capped = /budget has been exceeded/i.test(detail);
        yield {
          type: "failed",
          step: failedStep,
          message: clip(capped ? "The task reached its spend cap." : `The engine stopped without finishing (${endStatus ?? `exit ${exitCode ?? "unknown"}`}).${detail ? ` ${detail}` : ""}`, 10_000),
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
      const question = QUESTION.exec(lastLine)?.[1] ?? (run.pauseAsked || halted ? null : await judgedQuestion(sandbox, input.alias, input.text, said, run));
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
    id: "openhands",
    start(task: TaskSpec, sandbox: SandboxHandle): AsyncIterable<EngineEvent> {
      if (task.mode === "direct") return refuse("OpenHands with a personal login isn't available in a sandbox.");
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
