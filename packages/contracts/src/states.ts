import { z } from "zod";
import type { TaskView } from "./tasks";

/**
 * One fixed state set (T1.4; teardown D.1). Every surface shows these and only these: the web app, the phone,
 * the Board, and the Linear mirror. Each has an icon and a tone, so colour is never the only signal; the words
 * are the glossary's. Unread is kept apart: it never replaces a state.
 */
export const WorkState = z.enum(["draft", "queued", "working", "waiting_on_you", "failed", "waiting", "ready_to_check", "finishing", "quiet", "done"]);
export type WorkState = z.infer<typeof WorkState>;

/** The attention group each state carries (D.1). Home and the Board draw four, by `workGroupOf` in the web app. */
export const AttentionGroup = z.enum(["waiting_on_you", "working", "waiting", "ready", "quiet", "done"]);
export type AttentionGroup = z.infer<typeof AttentionGroup>;

export const ATTENTION_ORDER: readonly AttentionGroup[] = AttentionGroup.options;

type StateLook = {
  /** The glossary's word. */
  label: string;
  group: AttentionGroup;
  /** A Unicron (Carbon) icon name. No two states share a shape, so colour is never the only signal. */
  icon: string;
  /** A semantic tone, mapped to Unicron tokens by the app. */
  tone: "neutral" | "info" | "attention" | "danger" | "muted" | "accent" | "success";
};

export const STATE_LOOK: Record<WorkState, StateLook> = {
  draft: { label: "Draft", group: "quiet", icon: "edit", tone: "neutral" },
  queued: { label: "Queued", group: "working", icon: "time", tone: "neutral" },
  working: { label: "Working", group: "working", icon: "renew", tone: "info" },
  waiting_on_you: { label: "Needs you", group: "waiting_on_you", icon: "warning--filled", tone: "attention" },
  failed: { label: "Failed", group: "waiting_on_you", icon: "warning--alt", tone: "danger" },
  waiting: { label: "Waiting", group: "waiting", icon: "hourglass", tone: "muted" },
  ready_to_check: { label: "To review", group: "ready", icon: "view", tone: "accent" },
  finishing: { label: "Finishing", group: "ready", icon: "send--alt", tone: "success" },
  quiet: { label: "Quiet", group: "quiet", icon: "pending", tone: "neutral" },
  done: { label: "Done", group: "done", icon: "checkmark--filled", tone: "success" },
};

export const GROUP_LABEL: Record<AttentionGroup, string> = {
  waiting_on_you: "Needs you",
  working: "Working",
  waiting: "Waiting",
  ready: "To review",
  quiet: "Quiet",
  done: "Done",
};

/** The recap line after each turn (E.2): a headline, what happened, and the one thing it needs, if any. */
export const Recap = z.object({
  state: WorkState,
  /** At most 60 characters; it's also the push text. */
  headline: z.string().max(60),
  /** At most 100 characters. */
  happened: z.string().max(100).nullable(),
  /** One verb and one object, at most 100 characters. Null when it needs nothing. */
  needsYou: z.string().max(100).nullable(),
});
export type Recap = z.infer<typeof Recap>;

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
};

type TaskFacts = Pick<TaskView, "state" | "waiting" | "resolution" | "stopping" | "outcome" | "title" | "progress" | "plan" | "gaming">;

/**
 * A task's state in the fixed set, in D.2's order: resolved, then waiting on you, failed, working, waiting,
 * ready to check, quiet. Draft and Queued come first, since nothing has happened yet.
 */
export function workStateOf(task: Pick<TaskFacts, "state" | "waiting" | "resolution">): WorkState {
  switch (task.state) {
    case "planned":
      return "draft";
    case "queued":
      return "queued";
    case "thinking":
    case "working":
      return "working";
    case "paused":
      return "waiting";
    case "failed":
      return "failed";
    case "stopped":
      return "done";
    case "needs_you":
      // Changes to look at are a result to check; a question or the monitor's hold needs an answer.
      return task.waiting?.kind === "proposal" ? "ready_to_check" : "waiting_on_you";
    case "done":
      return task.resolution ? "done" : "quiet";
  }
}

/** The recap line for a task (E.2), from what the server knows. A permission wait needs no model call. */
export function recapOf(task: TaskFacts): Recap {
  const state = workStateOf(task);
  const title = clip(task.title, 60);
  const waiting = task.waiting;
  switch (state) {
    case "draft":
      return { state, headline: title, happened: `Planned in ${task.plan.length} step${task.plan.length === 1 ? "" : "s"}`, needsYou: "Start it when it looks right" };
    case "queued":
      return { state, headline: title, happened: "Waiting for a turn to start", needsYou: null };
    case "working": {
      const step = task.progress ? task.plan[task.progress.step - 1] : null;
      return {
        state,
        headline: task.stopping ? clip(`Stopping: ${task.title}`, 60) : title,
        happened: task.progress ? clip(`Step ${task.progress.step} of ${task.progress.of}${step ? `: ${step}` : ""}`, 100) : "Thinking",
        needsYou: null,
      };
    }
    case "waiting":
      return { state, headline: title, happened: task.gaming ? "Held while the desktop is gaming" : "Paused", needsYou: null };
    case "waiting_on_you":
      if (waiting?.kind === "question") {
        return {
          state,
          headline: title,
          happened: "Asked a question",
          // A permission question already reads as the ask ("Allow registry.npmjs.org?").
          needsYou: waiting.permission ? clip(waiting.question, 100) : clip(`Answer: ${waiting.question}`, 100),
        };
      }
      if (waiting?.kind === "monitor") return { state, headline: title, happened: clip(`Held: ${waiting.title}`, 100), needsYou: waiting.resumable ? "Look, then Go on" : "Look at what it found" };
      if (waiting?.kind === "result") return { state, headline: title, happened: clip(waiting.summary || "It stopped without saying what it did", 100), needsYou: "Check the result, then mark it done" };
      return { state, headline: title, happened: null, needsYou: "Take a look" };
    case "failed":
      return { state, headline: title, happened: task.outcome ? clip(task.outcome, 100) : "It stopped on an error", needsYou: "Look at what failed" };
    case "ready_to_check": {
      const files = waiting?.kind === "proposal" ? waiting.files.length : 0;
      return { state, headline: title, happened: files ? `Changed ${files} file${files === 1 ? "" : "s"}` : "Changes are ready", needsYou: "Check the changes" };
    }
    case "finishing":
      return { state, headline: title, happened: "Approved; merging", needsYou: null };
    case "quiet":
      return { state, headline: title, happened: task.outcome ? clip(task.outcome, 100) : "Finished", needsYou: null };
    case "done":
      return { state, headline: title, happened: task.outcome ? clip(task.outcome, 100) : task.resolution === "rejected" ? "Changes rejected" : "Finished", needsYou: null };
  }
}

/** Orders work for the Board: by group (most urgent first), then the newest change first within a group. */
export function byAttention<T extends { group: AttentionGroup; updatedAt: string }>(a: T, b: T): number {
  const g = ATTENTION_ORDER.indexOf(a.group) - ATTENTION_ORDER.indexOf(b.group);
  return g !== 0 ? g : b.updatedAt.localeCompare(a.updatedAt);
}
