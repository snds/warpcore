import type { IconName } from "@unicron/ui";
import type { TaskRunState, TaskTraceEntry } from "@warpcore/contracts";
import type { TraceMark, TraceStep } from "../ext/run-trace";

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
  const mark = (seq: number, icon: IconName, text: string) => marks.push({ id: `m${seq}`, icon, text, afterStep: current()?.id ?? null });

  for (const { seq, event } of entries) {
    switch (event.type) {
      case "step_started": {
        const step: TraceStep = { id: `s${event.step}-${seq}`, title: event.title || "Step", state: "working", notes: [] };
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
          step.state = "done";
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
          step.state = "failed";
          step.detail = event.message;
        } else mark(seq, "error", event.message);
        break;
      }
      case "started":
        if (started++ > 0) mark(seq, "play_arrow", "Picked up again");
        break;
      case "answered":
        for (const step of steps) if (step.state === "needs_you") step.state = "done";
        mark(seq, event.how === "deny" || event.how === "timeout" ? "block" : "reply", event.how === "reply" ? `You: ${event.answer}` : ANSWERED[event.how]!);
        break;
      case "stop_asked":
        mark(seq, "pan_tool", "Stop asked");
        break;
      case "stopped":
        for (const step of steps) if (step.state === "working" || step.state === "needs_you") step.state = "stopped";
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
    for (const step of steps) if (step.state === "working") step.state = state === "done" ? "done" : state;
  }
  return { steps, marks };
}

export const failedSteps = (steps: TraceStep[]) => steps.filter((step) => step.state === "failed").length;
