import { z } from "zod";
import { AttentionGroup, Recap, WorkState } from "./states";
import { isInternalHost } from "./sources";
import { EngineEvent, TaskPolicy } from "./engine";

/**
 * Tasks as the app sees them (w4-05, w4-08). One lifecycle for every run, set by the server alone, so
 * every device shows the same thing and clearing "needs you" on one clears it everywhere.
 *
 * `planned` waits for Start, however long: a task never starts on its own. `stopping` isn't a state,
 * because a run is only stopped once it has actually ended. `paused` is held at a checkpoint while the desktop
 * games (inf-10), and goes on by itself when the game ends.
 */
export const TaskRunState = z.enum(["planned", "queued", "thinking", "working", "paused", "needs_you", "done", "stopped", "failed"]);
export type TaskRunState = z.infer<typeof TaskRunState>;

export const isTaskActive = (state: TaskRunState) => state === "queued" || state === "thinking" || state === "working";
export const isTaskEnded = (state: TaskRunState) => state === "done" || state === "stopped" || state === "failed";

/** dec-02: $0 to $10, $2 by default. */
export const DEFAULT_TASK_CAP_USD = 2;
export const DEFAULT_TASK_ALIAS = "coding";
/** How long a question waits before the safe answer is taken. */
export const QUESTION_WAIT_MS = 30 * 60_000;

const Text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !v.includes("\u0000"), "contains a NUL character");

/** A repo a task may fetch: https, outside this server, with no login in the address. */
export const TaskRepo = z.object({
  remote: z
    .string()
    .trim()
    .max(2048)
    .refine((value) => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && !isInternalHost(url.hostname.toLowerCase());
      } catch {
        return false;
      }
    }, "must be an https address outside this server"),
  baseRef: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9._/-]+$/)
    .refine((ref) => !ref.startsWith("-") && !ref.includes(".."), "isn't a branch name")
    .default("main"),
});
export type TaskRepo = z.infer<typeof TaskRepo>;

declare const URL: new (input: string) => { protocol: string; username: string; password: string; search: string; hash: string; hostname: string };

/**
 * How free a run is (pi-desktop's Approve split, adapted). `ask`: a question that asks permission waits on the
 * person. `auto`: it's answered yes, once, and the run goes on. Nothing lands either way until Review.
 */
export const TaskAutonomy = z.enum(["ask", "auto"]);
export type TaskAutonomy = z.infer<typeof TaskAutonomy>;

/** Done when (Goal mode, adapted): the outcome the person will check, in their words. */
export const DoneWhen = Text(2000);

/** Start, with how free the run is. No body starts it as `ask`. */
export const StartTaskRequest = z.object({ autonomy: TaskAutonomy.default("ask") }).strict();
export type StartTaskRequest = z.infer<typeof StartTaskRequest>;

export const PlanSteps = z.array(Text(500)).min(1).max(30);

/** POST /api/sessions/:id/tasks. It's created `planned`, for the person to check before it starts. */
export const CreateTaskRequest = z.object({
  instructions: Text(100_000),
  /** Left out, it's drafted from the instructions. */
  plan: PlanSteps.optional(),
  /** Where it works. Left out or null, it starts in an empty folder: not every task has a repo. */
  repo: TaskRepo.nullable().default(null),
  alias: Text(100).default(DEFAULT_TASK_ALIAS),
  spendCapUsd: z.number().min(0).max(10).default(DEFAULT_TASK_CAP_USD),
  /** What it does while the desktop games: hold (`pause`), move to the alias's fallback (`migrate`), or `auto`. */
  policy: TaskPolicy.default("auto"),
  /** `auto` moves an urgent task rather than holding it. */
  urgent: z.boolean().default(false),
});
export type CreateTaskRequest = z.infer<typeof CreateTaskRequest>;

/** PATCH /api/tasks/:id. Only while it's planned. */
export const UpdateTaskRequest = z
  .object({ plan: PlanSteps.optional(), instructions: Text(100_000).optional(), doneWhen: DoneWhen.nullable().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nothing to change");
export type UpdateTaskRequest = z.infer<typeof UpdateTaskRequest>;

/**
 * How a question was answered. `once` and `always` say yes, `always` for the rest of the project too.
 * `deny` is the safe answer, and what silence becomes (`timeout`).
 */
export const AnswerHow = z.enum(["once", "always", "deny", "reply", "timeout"]);
export type AnswerHow = z.infer<typeof AnswerHow>;

export const AnswerTaskRequest = z.discriminatedUnion("how", [
  z.object({ how: z.literal("once") }),
  z.object({ how: z.literal("always") }),
  z.object({ how: z.literal("deny") }),
  z.object({ how: z.literal("reply"), text: Text(10_000) }),
]);
export type AnswerTaskRequest = z.infer<typeof AnswerTaskRequest>;

/**
 * Accept, with the files the person left out of it (pi-desktop's per-file undo, at review time). Each is a
 * path from the proposal; at least one file must stay in.
 */
export const ApproveTaskRequest = z
  .object({
    leaveOut: z.array(z.string().min(1).max(1000)).max(500).default([]),
    /** A pull request, where Accept would otherwise push to the base branch. Nothing here asks for a push: only the repo's profile allows one. */
    as: z.literal("pull_request").optional(),
  })
  .strict();
export type ApproveTaskRequest = z.infer<typeof ApproveTaskRequest>;

/** A small fix by hand: `line` in the file as it is now, what it says there, and what it should say, which may be several lines. */
export const EditTaskRequest = z.object({ path: z.string().min(1).max(4096), line: z.number().int().positive(), code: z.string().max(20_000), text: z.string().max(20_000) }).strict();
export type EditTaskRequest = z.infer<typeof EditTaskRequest>;

export const FileChange = z.object({ path: z.string(), change: z.enum(["added", "modified", "deleted", "renamed"]) });
export type FileChange = z.infer<typeof FileChange>;

/** One of a question's offered answers (structured asks): a few words, and whether the task recommends it. */
export const AskChoice = z.object({ label: z.string().min(1).max(60), recommended: z.boolean() });
export type AskChoice = z.infer<typeof AskChoice>;
export const ASK_CHOICES_MAX = 4;

/** One expert's look at another's changes. `passes` is null when the review didn't go through. `fixed`: small polish the Checker did itself, a line each. */
export const ExpertReview = z.object({ by: z.string(), passes: z.boolean().nullable(), words: z.string(), fixed: z.array(z.object({ path: z.string(), was: z.string(), now: z.string() })).optional() });
export type ExpertReview = z.infer<typeof ExpertReview>;

export const TaskWaiting = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("question"),
    question: z.string(),
    /** The answers the task offered, as one-click choices; a typed reply still works. Empty or absent when it offered none. */
    choices: z.array(AskChoice).max(ASK_CHOICES_MAX).optional(),
    /** A yes-or-no question, which allow and deny answer. Anything else takes a reply. */
    permission: z.boolean(),
    /** From when the response left the server, so a device's clock doesn't matter. */
    expiresInMs: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("proposal"),
    summary: z.string(),
    files: z.array(FileChange),
    /** Null when Accept can apply the diff; otherwise why it can't. */
    applyBlocked: z.string().nullable(),
    /** What Accept does, by the repo's context profile: push to the base branch, or open a pull request. */
    applyAs: z.enum(["push", "pull_request"]).nullable().default(null),
    /** What the experts who read the changes said, last time round. Absent when nobody did. */
    reviews: z.array(ExpertReview).optional(),
  }),
  /** The session monitor paused it for something urgent. Nothing runs until Sean has looked. */
  z.object({
    /** D13 (T1.7): it ended on words alone, with no changes and no question. Mark done once it's what you wanted. */
    kind: z.literal("result"),
    summary: z.string(),
  }),
  z.object({
    kind: z.literal("monitor"),
    /** The ledger ID, such as `MON-0007`. */
    issueId: z.string(),
    /** The rule's stable code, such as `BND-001`. */
    code: z.string(),
    title: z.string(),
    /** A Claude Desktop link with the triage prompt filled in, not sent. */
    triage: z.string(),
    /** It was waiting on a question or changes when held, and Go on puts that back. Otherwise its run was stopped. */
    resumable: z.boolean(),
  }),
]);
export type TaskWaiting = z.infer<typeof TaskWaiting>;

/**
 * w6-01: the workspace context a task carries, picked by Synapse's router from what it's asked to do.
 * `attached`: these go in with the task, as quoted data. `none`: nothing matched. `locked`: Synapse is
 * locked on its device. `unreachable`: Synapse's service didn't answer. The files' text stays on the server.
 */
export const WorkspaceContextState = z.enum(["attached", "none", "locked", "unreachable"]);
export type WorkspaceContextState = z.infer<typeof WorkspaceContextState>;
export const WorkspaceContextView = z.object({
  state: WorkspaceContextState,
  /** The skills whose triggers matched, in load order. */
  skills: z.array(z.string()),
  files: z.array(z.object({ path: z.string(), tokens: z.number().int().nonnegative() })),
  tokens: z.number().int().nonnegative(),
  /** Files the router picked that didn't fit the budget, so they stay out. */
  left: z.array(z.string()),
});
export type WorkspaceContextView = z.infer<typeof WorkspaceContextView>;

/** A task in the one state set (T1.4): its state, attention group and recap, with unread kept apart. */
export const TaskWork = z.object({
  state: WorkState,
  group: AttentionGroup,
  recap: Recap,
  /** It changed since its owner last opened it. Never replaces the state. */
  unread: z.boolean(),
});
export type TaskWork = z.infer<typeof TaskWork>;

export const TaskView = z.object({
  id: z.string().uuid(),
  /** The conversation it started from, or null once that's deleted: the task stays, in its project (D17). */
  sessionId: z.string().uuid().nullable(),
  projectId: z.string().uuid(),
  engine: z.string(),
  /** Every surface shows this, not `state` (T1.4). Optional only for answers from before T1.4. */
  work: TaskWork.optional(),
  sessionTitle: z.string().nullable(),
  title: z.string(),
  instructions: z.string(),
  plan: z.array(z.string()),
  state: TaskRunState,
  /** Stop was asked for and the run hasn't ended yet. */
  stopping: z.boolean(),
  /** The step under way, from 1, and how many the plan has (or more, if it's gone past it). */
  progress: z.object({ step: z.number().int().positive(), of: z.number().int().positive() }).nullable(),
  stepsDone: z.number().int().nonnegative(),
  alias: z.string(),
  policy: TaskPolicy.default("auto"),
  urgent: z.boolean().default(false),
  /** The outcome the person will check, in their words, or null. */
  doneWhen: z.string().nullable().default(null),
  autonomy: TaskAutonomy.default("ask"),
  /** Asked for in its chat, whose next message carries it on. Its answers are messages there. */
  asked: z.boolean().default(false),
  /**
   * What gaming did to it: held (`paused`, and the state says so too), or moved off the desktop's model to
   * `alias`, from `fromAlias`, where it stays until it ends. Null when gaming never touched it.
   */
  gaming: z.object({ how: z.enum(["paused", "migrated"]), fromAlias: z.string(), since: z.string().datetime() }).nullable().default(null),
  spendCapUsd: z.number(),
  spentUsd: z.number().nullable(),
  /** Null for a task with no repo, which works in an empty folder and has nothing to push. */
  repo: z.object({ remote: z.string(), baseRef: z.string() }).nullable(),
  projectTag: z.string().nullable(),
  waiting: TaskWaiting.nullable(),
  /** How it ended, in a line: its summary, why it failed, or what was decided. */
  outcome: z.string().nullable(),
  resolution: z.enum(["rejected", "applied"]).nullable(),
  /** The skills this work makes one of (combine.ts). */
  combines: z.array(z.string()).optional(),
  /** What it changed was put back as it was, after it was approved. */
  undone: z.boolean().optional(),
  /** Where accepted changes went: the commit pushed, or the pull request opened. */
  resultUrl: z.string().url().nullable().default(null),
  /** Null when this server isn't connected to Synapse. */
  context: WorkspaceContextView.nullable().default(null),
  /** How long it has run, or ran, by the server's clock. Null before it starts. */
  elapsedMs: z.number().int().nonnegative().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type TaskView = z.infer<typeof TaskView>;

/** What the person and the server did, beside what the engine said. */
export const TaskLifecycleEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("started") }),
  z.object({ type: z.literal("answered"), how: AnswerHow, answer: z.string() }),
  /** The person said something more in the chat, and it went on with that. */
  z.object({ type: z.literal("went_on"), said: z.string() }),
  /** The person changed a line of its changes themselves. */
  z.object({ type: z.literal("edited"), path: z.string() }),
  /** Other experts read its changes. `sentBack`: it went on, to fix what they found. */
  z.object({ type: z.literal("reviewed"), reviews: z.array(ExpertReview), sentBack: z.boolean() }),
  z.object({ type: z.literal("stop_asked") }),
  z.object({ type: z.literal("stopped") }),
  z.object({ type: z.literal("rejected") }),
  z.object({ type: z.literal("applied") }),
  z.object({ type: z.literal("undone") }),
  z.object({ type: z.literal("note"), message: z.string() }),
  /** inf-10: held for a game, moved off the desktop's model to `alias`, or let go on after one. */
  z.object({ type: z.literal("gaming"), how: z.enum(["paused", "migrated", "resumed"]), alias: z.string().optional() }),
]);
export type TaskLifecycleEvent = z.infer<typeof TaskLifecycleEvent>;

/** A trace entry. A proposal's diff isn't in it: GET /api/tasks/:id/diff has that. */
export const TaskTraceEntry = z.object({
  seq: z.number().int().positive(),
  at: z.string().datetime(),
  event: z.union([EngineEvent, TaskLifecycleEvent]),
});
export type TaskTraceEntry = z.infer<typeof TaskTraceEntry>;

/** `unavailable`: why tasks can't run here now, for the person, when there's something they can do about it. */
export const TasksResponse = z.object({ tasks: z.array(TaskView), available: z.boolean(), unavailable: z.string().optional() });
export type TasksResponse = z.infer<typeof TasksResponse>;
export const TaskResponse = z.object({ task: TaskView, trace: z.array(TaskTraceEntry) });
export type TaskResponse = z.infer<typeof TaskResponse>;

export const TasksQuery = z.object({
  sessionId: z.string().uuid().optional(),
  state: TaskRunState.optional(),
});

const OPTIONS = /\s*\[\s*options?\s*:\s*([^\]]+)\]\s*$/i;

/**
 * A question line with its offered answers taken off the end (structured asks, from the agent-protocol research):
 * `Which database? [options: Postgres* | SQLite]`, where `*` marks the one the task recommends. Two to four short,
 * different answers make choices; anything else leaves the line as it was, so a stray bracket is never lost.
 */
export function parseAsk(line: string): { question: string; choices: AskChoice[] } {
  const found = OPTIONS.exec(line);
  const question = found ? line.slice(0, found.index).trim() : line;
  if (!found || !question) return { question: line, choices: [] };
  const parts = (found[1] ?? "").split("|").map((p) => p.trim()).filter(Boolean);
  let recommended = false;
  const choices = parts.map((p) => {
    const starred = p.endsWith("*") && !recommended;
    if (starred) recommended = true;
    return { label: p.replace(/\*+$/, "").trim(), recommended: starred };
  });
  const labels = new Set(choices.map((c) => c.label.toLowerCase()));
  const fits = choices.length >= 2 && choices.length <= ASK_CHOICES_MAX && labels.size === choices.length && choices.every((c) => c.label && c.label.length <= 60);
  return fits ? { question, choices } : { question: line, choices: [] };
}

/** Questions that allow or deny answer: they start the way a request for permission does. */
export function isPermissionQuestion(question: string): boolean {
  return /^(can|could|may|should|shall|do|does|is|are|will|would|okay|ok)\b[^?]*\?\s*$/i.test(question.trim());
}

/**
 * A first plan from the instructions: their list items if they have any, or else the whole of it as one
 * step. The person edits it before Start.
 */
export function draftPlan(instructions: string): string[] {
  const items = instructions
    .split("\n")
    .map((line) => /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line)?.[1]?.trim())
    .filter((item): item is string => Boolean(item))
    .map((item) => item.slice(0, 500));
  if (items.length) return items.slice(0, 30);
  const first = instructions.trim().split("\n")[0]!.trim();
  return [first.length > 500 ? `${first.slice(0, 499)}…` : first];
}

/** A short name for a task, from what it's asked to do. */
export function taskTitle(instructions: string): string {
  const first = instructions.trim().split("\n")[0]!.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim();
  return first.length > 80 ? `${first.slice(0, 79)}…` : first;
}

/** Asked in a chat, and answered there in words alone: the chat holds the answer, so there's no work to list. */
export const isJustAnswered = (task: Pick<TaskView, "asked" | "state" | "resolution">) => task.asked && task.state === "done" && task.resolution === null;

/** The files a diff touches, from its own headers, which is what Accept would apply. */
export function filesInDiff(diff: string): FileChange[] {
  const files: FileChange[] = [];
  for (const block of diff.split(/^diff --git /m).slice(1)) {
    const header = /^a\/(.+?) b\/(.+)$/m.exec(block.split("\n")[0] ?? "");
    if (!header) continue;
    const change = /^new file mode/m.test(block) ? "added" : /^deleted file mode/m.test(block) ? "deleted" : /^rename from /m.test(block) ? "renamed" : "modified";
    files.push({ path: change === "deleted" ? header[1]! : header[2]!, change });
  }
  return files;
}

/** A diff cut into its files, each with its own text, for showing one at a time. */
export function splitDiff(diff: string): { file: FileChange; text: string }[] {
  return diff
    .split(/^(?=diff --git )/m)
    .filter((block) => block.startsWith("diff --git "))
    .flatMap((block) => {
      const [file] = filesInDiff(block);
      return file ? [{ file, text: block }] : [];
    });
}
