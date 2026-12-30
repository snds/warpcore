import { formatRunDuration, Item, ItemContent, ItemDescription, ItemMain, ItemMedia, ItemTitle, Progress, runTraceCopy, StatusOrb, type StatusOrbSize, type StatusOrbState } from "@unicron/ui";
import type { TaskRunState, TaskView } from "@warpcore/contracts";

/**
 * Where a task is, drawn with Unicron's StatusOrb, Progress and RunTrace words. Warpcore only maps its
 * run lifecycle onto them, with the task's own words as the name.
 */
export const ORB_COPY: Record<TaskRunState, string> = {
  planned: "Planned",
  queued: "Queued",
  thinking: "Thinking",
  working: "Working",
  paused: "Paused",
  needs_you: "Needs you",
  done: "Done",
  stopped: "Stopped",
  failed: "Failed",
};

/** Only planned has no orb of its own: a plan not yet started is idle. */
const ORB: Record<TaskRunState, StatusOrbState> = {
  planned: "idle",
  queued: "queued",
  thinking: "thinking",
  working: "working",
  paused: "paused",
  needs_you: "needs-you",
  done: "done",
  stopped: "stopped",
  failed: "failed",
};

export type TaskProgress = TaskView["progress"];

/** "Working 2/5", "Stopping", "Needs you". */
export function orbLabel(state: TaskRunState, progress: TaskProgress = null, stopping = false): string {
  if (stopping) return "Stopping";
  if (state === "working" && progress) return `${ORB_COPY.working} ${progress.step}/${progress.of}`;
  return ORB_COPY[state];
}

/** A stop is asked but the run hasn't ended: it still moves, quieter. */
export const orbStateOf = (state: TaskRunState, stopping = false): StatusOrbState => (stopping && ORB[state] === "working" ? "thinking" : ORB[state]);

export function TaskOrb({ state, progress = null, stopping = false, size }: { state: TaskRunState; progress?: TaskProgress; stopping?: boolean; size?: StatusOrbSize }) {
  return <StatusOrb state={orbStateOf(state, stopping)} label={orbLabel(state, progress, stopping)} size={size} />;
}

/** Past this many steps a plan's cells get too small to count, so it's a bar. */
const MAX_SEGMENTS = 12;

/** How far through its plan, for Unicron's Progress: a cell per step done, a bar past a dozen. */
export function stepsDone(progress: NonNullable<TaskProgress>) {
  return {
    value: Math.max(0, progress.step - 1),
    max: progress.of,
    variant: progress.of <= MAX_SEGMENTS ? ("segmented" as const) : ("bar" as const),
    text: () => `Step ${progress.step} of ${progress.of}`,
  };
}

export const usd = (n: number) => `$${n.toFixed(2)}`;

/** Spend against the cap in words: `$0.42 of $2.00`. */
export const spendWords = (spent: number, cap: number) => `${usd(spent)} of ${usd(cap)}`;

/** Spend against the cap: a 4 px segmented bar that warns past 70% and turns critical past 90% (Warpcore U-15). */
export function SpendBar({ spent, cap }: { spent: number; cap: number }) {
  const words = spendWords(spent, cap);
  return <Progress aria-label="Spend" tone="budget" value={Math.min(spent, cap)} max={cap} title={words} getAriaValueText={() => words} />;
}

/**
 * A finished run, folded to one line: how it ended, its name, how long, how many steps, and how many
 * failed, in RunTrace's words. It opens the trace.
 */
export function FoldedRun({ state, title, elapsedMs, steps, failedSteps = 0, onOpen }: { state: "done" | "stopped" | "failed"; title: string; elapsedMs: number | null; steps: number; failedSteps?: number; onOpen: () => void }) {
  const facts = [elapsedMs !== null ? formatRunDuration(elapsedMs) : null, runTraceCopy.steps(steps), failedSteps ? runTraceCopy.failed(failedSteps) : null].filter(Boolean).join(" · ");
  return (
    <div data-run={state}>
      <Item size="xs">
        <ItemMain onClick={onOpen}>
          <ItemMedia>
            <TaskOrb state={state} />
          </ItemMedia>
          <div className="min-w-0 flex-1">
            <ItemContent>
              <ItemTitle>
                <span className="line-clamp-1 wrap-anywhere">{title}</span>
              </ItemTitle>
              <ItemDescription>{facts}</ItemDescription>
            </ItemContent>
          </div>
        </ItemMain>
      </Item>
    </div>
  );
}
