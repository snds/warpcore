import { Icon, type IconName, type RunStep } from "@unicron/ui";
import type { TaskRunState, TaskTraceEntry } from "@warpcore/contracts";

/** A step as the task's events tell it, before it becomes one of RunTrace's steps. */
export type TraceStep = {
  id: string;
  title: string;
  state: "working" | "done" | "failed" | "stopped" | "needs_you";
  startedAt: number;
  endedAt?: number;
  /** One line under the title, such as the step's summary. */
  detail?: string;
  /** Small facts: files changed, a command's last line. */
  notes?: { icon: IconName; text: string }[];
};

/** Something the person or the server did between steps: an answer, a stop. */
export type TraceMark = { id: string; icon: IconName; text: string; at: number; afterStep: string | null };

const FILE_ICON: Record<"added" | "modified" | "deleted" | "renamed", IconName> = { added: "add", modified: "edit", deleted: "remove", renamed: "drive_file_move" };

/** inf-10: what a game did to the run. */
export const GAMING_ICON = { paused: "pause_circle", migrated: "swap_horiz", resumed: "sports_esports" } as const satisfies Record<string, IconName>;
export const GAMING_COPY = { paused: "Paused for a game", migrated: "Moved for a game to", resumed: "Game over: going on" } as const;

const ANSWERED: Record<string, string> = {
  once: "Allowed once",
  always: "Allowed for this project",
  deny: "Denied",
  timeout: "No answer in time: denied",
};

const lastLine = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1)
    ?.slice(0, 160) ?? "";

/** A task's events as the steps and marks the run trace draws. */
export function traceOf(entries: TaskTraceEntry[], state: TaskRunState): { steps: TraceStep[]; marks: TraceMark[] } {
  const steps: TraceStep[] = [];
  const marks: TraceMark[] = [];
  const byStep = new Map<number, TraceStep>();
  let started = 0;
  const current = () => steps.at(-1) ?? null;
  let at = 0;
  const mark = (seq: number, icon: IconName, text: string) => marks.push({ id: `m${seq}`, icon, text, at, afterStep: current()?.id ?? null });
  const end = (step: TraceStep, state: TraceStep["state"]) => {
    step.state = state;
    step.endedAt ??= at;
  };

  for (const { seq, at: when, event } of entries) {
    at = Date.parse(when);
    switch (event.type) {
      case "step_started": {
        const step: TraceStep = { id: `s${event.step}-${seq}`, title: event.title || "Step", state: "working", startedAt: at, notes: [] };
        steps.push(step);
        byStep.set(event.step, step);
        break;
      }
      case "file_changed": {
        const step = byStep.get(event.step);
        if (step && !step.notes?.some((note) => note.text === event.path)) step.notes?.push({ icon: FILE_ICON[event.change], text: event.path });
        break;
      }
      case "command_output": {
        const step = byStep.get(event.step);
        const line = lastLine(event.text);
        if (!step || !line) break;
        const notes = (step.notes ?? []).filter((note) => note.icon !== "terminal");
        step.notes = [...notes, { icon: "terminal", text: line }];
        break;
      }
      case "step_done": {
        const step = byStep.get(event.step);
        if (step) {
          end(step, "done");
          if (event.summary && event.summary !== step.title) step.detail = event.summary;
        }
        break;
      }
      case "needs_input": {
        const step = byStep.get(event.step);
        if (step) {
          step.state = "needs_you";
          step.detail = event.question;
        }
        break;
      }
      case "proposal": {
        byStep.get(event.step)?.notes?.push({ icon: "difference", text: "Changes to review" });
        break;
      }
      case "failed": {
        const step = event.step === null ? null : byStep.get(event.step);
        if (step) {
          end(step, "failed");
          step.detail = event.message;
        } else mark(seq, "error", event.message);
        break;
      }
      case "started":
        if (started++ > 0) mark(seq, "play_arrow", "Picked up again");
        break;
      case "answered":
        for (const step of steps) if (step.state === "needs_you") end(step, "done");
        mark(seq, event.how === "deny" || event.how === "timeout" ? "block" : "reply", event.how === "reply" ? `You: ${event.answer}` : ANSWERED[event.how]!);
        break;
      case "stop_asked":
        mark(seq, "pan_tool", "Stop asked");
        break;
      case "stopped":
        for (const step of steps) if (step.state === "working" || step.state === "needs_you") end(step, "stopped");
        mark(seq, "stop_circle", "Stopped");
        break;
      case "rejected":
        mark(seq, "close", "Changes rejected");
        break;
      case "applied":
        mark(seq, "check", "Changes applied");
        break;
      case "note":
        mark(seq, "info", event.message);
        break;
      case "gaming":
        mark(seq, GAMING_ICON[event.how], event.how === "migrated" ? `${GAMING_COPY.migrated} ${event.alias ?? ""}`.trim() : GAMING_COPY[event.how]);
        break;
    }
  }

  // A run that has ended has no step still under way, whatever its last event was.
  if (state === "failed" || state === "stopped" || state === "done") {
    for (const step of steps) if (step.state === "working") end(step, state === "done" ? "done" : state);
  }
  return { steps, marks };
}

const RUN_STATE: Record<TraceStep["state"], RunStep["state"]> = { working: "running", needs_you: "running", done: "done", failed: "failed", stopped: "stopped" };

function Notes({ step, marks }: { step: TraceStep | null; marks: TraceMark[] }) {
  const lines = [...(step?.notes ?? []), ...marks.map((mark) => ({ icon: mark.icon, text: mark.text }))];
  return (
    <div className="flex flex-col gap-1 text-sm">
      {step?.detail && <p className="whitespace-pre-wrap wrap-anywhere">{step.detail}</p>}
      {lines.map((line, n) => (
        <span key={n} className="flex items-start gap-1 text-muted-foreground">
          <Icon name={line.icon} />
          <span className="min-w-0 wrap-anywhere">{line.text}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The steps as Unicron's RunTrace draws them. A step's summary, files, last command line and whatever
 * happened after it (an answer, a stop) go in its detail; something before the first step is a line of its own.
 */
export function runSteps(steps: TraceStep[], marks: TraceMark[]): RunStep[] {
  const before: RunStep[] = marks
    .filter((mark) => mark.afterStep === null)
    .map((mark) => ({ id: mark.id, label: mark.text, state: mark.icon === "error" ? "failed" : "done", startedAt: mark.at, endedAt: mark.at }));
  return [
    ...before,
    ...steps.map((step) => {
      const after = marks.filter((mark) => mark.afterStep === step.id);
      const detail = step.detail || step.notes?.length || after.length ? <Notes step={step} marks={after} /> : undefined;
      return { id: step.id, label: step.title, state: RUN_STATE[step.state], startedAt: step.startedAt, endedAt: step.endedAt, detail };
    }),
  ];
}
