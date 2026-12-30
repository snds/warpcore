import { Icon, type IconName, type RunMark, type RunStep } from "@unicron/ui";
import type { TaskRunState, TaskTraceEntry } from "@warpcore/contracts";
import { reviewLine } from "./expert-reviews";

/** A step as the task's events tell it, before it becomes one of RunTrace's steps. */
export type TraceStep = {
  id: string;
  /** The plan step it works on, from 0, as the engine numbers it. */
  step: number;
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

const FILE_ICON: Record<"added" | "modified" | "deleted" | "renamed", IconName> = { added: "add", modified: "edit", deleted: "subtract", renamed: "folder--move-to" };

/** inf-10: what a game did to the run. */
export const GAMING_ICON = { paused: "pause--outline", migrated: "arrows--horizontal", resumed: "game--console" } as const satisfies Record<string, IconName>;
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
  const mark = (seq: number, icon: IconName, text: string) => marks.push({ id: `m${seq}-${marks.length}`, icon, text, at, afterStep: current()?.id ?? null });
  const end = (step: TraceStep, state: TraceStep["state"]) => {
    step.state = state;
    step.endedAt ??= at;
  };

  for (const { seq, at: when, event } of entries) {
    at = Date.parse(when);
    switch (event.type) {
      case "step_started": {
        const step: TraceStep = { id: `s${event.step}-${seq}`, step: event.step, title: event.title || "Step", state: "working", startedAt: at, notes: [] };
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
        byStep.get(event.step)?.notes?.push({ icon: "compare", text: "Changes to review" });
        break;
      }
      case "failed": {
        const step = event.step === null ? null : byStep.get(event.step);
        if (step) {
          end(step, "failed");
          step.detail = event.message;
        } else mark(seq, "warning", event.message);
        break;
      }
      case "started":
        if (started++ > 0) mark(seq, "play", "Picked up again");
        break;
      case "answered":
        for (const step of steps) if (step.state === "needs_you") end(step, "done");
        mark(seq, event.how === "deny" || event.how === "timeout" ? "error" : "reply", event.how === "reply" ? `You: ${event.answer}` : ANSWERED[event.how]!);
        break;
      case "stop_asked":
        mark(seq, "stop-sign", "Stop asked");
        break;
      case "stopped":
        for (const step of steps) if (step.state === "working" || step.state === "needs_you") end(step, "stopped");
        mark(seq, "stop--outline", "Stopped");
        break;
      case "reviewed":
        for (const it of event.reviews) mark(seq, it.passes ? "checkmark" : it.passes === false ? "warning" : "information", reviewLine(it));
        break;
      case "edited":
        mark(seq, "edit", `You changed ${event.path.split("/").at(-1)}`);
        break;
      case "rejected":
        mark(seq, "close", "Changes rejected");
        break;
      case "applied":
        mark(seq, "checkmark", "Changes applied");
        break;
      case "note":
        mark(seq, "information", event.message);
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

/** The terminal keeps this many of the newest lines: enough to see what ran, never the whole of a long build. */
export const TERMINAL_LINES = 400;

/**
 * Everything the run's commands printed, oldest first, as one read-only log (pi-desktop's terminal pane, started
 * read-only: the agent's own command tool runs things, and there's nothing here to type into or secure).
 */
export function terminalOf(entries: TaskTraceEntry[]): { text: string; cut: number } {
  const lines = entries.flatMap(({ event }) => (event.type === "command_output" ? event.text.replace(/\n$/, "").split("\n") : []));
  const cut = Math.max(0, lines.length - TERMINAL_LINES);
  return { text: lines.slice(cut).join("\n"), cut };
}

/** One line of a run's activity log: when, and what happened, in a sentence. */
export type ActivityLine = { id: string; at: number; text: string };

const CHANGED: Record<"added" | "modified" | "deleted" | "renamed", string> = { added: "Added", modified: "Modified", deleted: "Deleted", renamed: "Renamed" };

/**
 * A task's events as the lines of its activity log (Warpcore U-15, as Mobile 10 draws it): what a
 * step read, wrote and ran, and what the person and the server did, oldest first. A timed-out
 * question says "No answer in time: denied" (U-13).
 */
export function activityOf(entries: TaskTraceEntry[]): ActivityLine[] {
  const lines: ActivityLine[] = [];
  for (const { seq, at: when, event } of entries) {
    const at = Date.parse(when);
    const line = (text: string) => text && lines.push({ id: `a${seq}`, at, text });
    switch (event.type) {
      case "step_started":
        line(event.title || "Step");
        break;
      case "file_changed":
        line(`${CHANGED[event.change]} ${event.path}`);
        break;
      case "command_output":
        line(lastLine(event.text));
        break;
      case "step_done":
        line(event.summary);
        break;
      case "needs_input":
        line(`Asked: ${event.question.split("\n")[0]!.slice(0, 160)}`);
        break;
      case "proposal":
        line("Changes ready to review");
        break;
      case "failed":
        line(event.message);
        break;
      case "started":
        break;
      case "answered":
        line(event.how === "reply" ? `You: ${event.answer}` : ANSWERED[event.how]!);
        break;
      case "stop_asked":
        line("Stop asked");
        break;
      case "stopped":
        line("Stopped");
        break;
      case "reviewed":
        line(event.reviews.map(reviewLine).join("\n"));
        break;
      case "edited":
        line(`You changed ${event.path}`);
        break;
      case "rejected":
        line("Changes rejected");
        break;
      case "applied":
        line("Changes applied");
        break;
      case "note":
        line(event.message);
        break;
      case "gaming":
        line(event.how === "migrated" ? `${GAMING_COPY.migrated} ${event.alias ?? ""}`.trim() : GAMING_COPY[event.how]);
        break;
    }
  }
  return lines;
}

const RUN_STATE: Record<TraceStep["state"], RunStep["state"]> = { working: "running", needs_you: "needs-you", done: "done", failed: "failed", stopped: "stopped" };

function Notes({ step }: { step: TraceStep }) {
  return (
    <div className="flex flex-col gap-1 type-ui">
      {step.detail && <p className="whitespace-pre-wrap wrap-anywhere">{step.detail}</p>}
      {step.notes?.map((line, n) => (
        <span key={n} className="flex items-start gap-1 text-muted-foreground">
          <Icon name={line.icon} />
          <span className="min-w-0 wrap-anywhere">{line.text}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The run as Unicron's RunTrace draws it: steps, with a step's summary, files and last command line in
 * its detail, and marks (answers, stops, games) between the steps, in plain sight.
 */
export function runOf(steps: TraceStep[], marks: TraceMark[]): { steps: RunStep[]; marks: RunMark[] } {
  return {
    steps: steps.map((step) => ({
      id: step.id,
      label: step.title,
      state: RUN_STATE[step.state],
      startedAt: step.startedAt,
      endedAt: step.endedAt,
      detail: step.detail || step.notes?.length ? <Notes step={step} /> : undefined,
    })),
    marks: marks.map((mark) => ({ id: mark.id, after: mark.afterStep ?? undefined, label: mark.text, icon: mark.icon, at: mark.at })),
  };
}
