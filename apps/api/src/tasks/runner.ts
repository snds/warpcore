import { type AnswerTaskRequest, Checkpoint, type EngineEvent, type ExpertReview, filesInDiff, isPermissionQuestion, parseAsk, QUESTION_WAIT_MS, type TaskAutonomy, TaskSpec, taskStateAfter } from "@warpcore/contracts";
import { runTask, type TaskParts } from "../engines/run-task";
import { SandboxError, type SandboxLimits } from "../engines/sandbox-client";
import { composeTaskFile, parseTaskFile } from "../engines/task-file";
import { DATA_RULE, quoteData } from "../prompt/quote";
import type { OwnExpert } from "@warpcore/contracts/project-asks";
import { expertRule } from "../sessions/experts";
import { MAX_SENT_BACK, sentBackText } from "./expert-review";
import { inFiles, needsTests, polish, sameWork, TEST_AGAIN } from "./polish";
import type { TaskSource } from "../sources/store";
import { quoteContext } from "../workspace/context";
import { type Applier, GitHubError, PatchError } from "./apply";
import { changedBetween, editLine, type LineEdit, NOTHING_LEFT, reversed } from "./edit-line";
import { type GamingMove, type GamingSignal, gamingMove, type Lanes } from "./gaming";
import type { TaskRow, TaskStore } from "./store";
import { errorType, type Span, tracer } from "../telemetry";
import { isAppQuestion, type KitFor, sameQuestion } from "./work-tools";

export { filesInDiff };

/** Something the person asked for that the task's state doesn't allow. The message is for them. */
export class TaskConflict extends Error {
  override name = "TaskConflict";
}

export type RunnerOptions = {
  store: TaskStore;
  /** Null when the server has no sandbox manager or key service: tasks can be planned, not run. */
  parts: TaskParts | null;
  sources?: { forTask(ownerSub: string, projectTag: string | null): Promise<TaskSource[]> } | null;
  /** w4-06: applies an approved diff outside the VM. Without one, Accept says it isn't set up. */
  applier?: Applier | null;
  limits?: SandboxLimits;
  /** Runs at once. The sandbox manager allows 4 VMs, and chat's second look at a question needs room too. */
  maxRunning?: number;
  questionWaitMs?: number;
  /** How soon to try again when every sandbox is in use. */
  busyRetryMs?: number;
  /** How often to ask the engine to stop again, until it has. Asking again is all a timer does here. */
  cancelRetryMs?: number;
  sweepMs?: number;
  now?: () => number;
  /** inf-10: the desktop's gaming state, and which aliases a game takes away. Without it, games change nothing. */
  gaming?: { signal: GamingSignal; lanes: Lanes } | null;
  /** T1.8: whether any model can answer. While none can, a queued task waits rather than starting and failing. */
  modelsUp?: (() => Promise<boolean>) | null;
  /** What a run cut off by a restart says. */
  cutOff?: string;
  /** The skills an expert was made from, quoted, in this many characters. */
  skillsOf?: ((names: readonly string[], room: number) => Promise<string>) | null;
};

/** A run under way. `hold` is set when a game asked it to pause or move, with the checkpoint the engine gives up. */
type RunHandle = {
  stopAsked: boolean;
  task: Pick<TaskRow, "alias" | "policy" | "urgent"> | null;
  hold: { how: Exclude<GamingMove, "none">; checkpoint: Promise<Checkpoint | null> } | null;
};

const ANSWERS: Record<Exclude<AnswerTaskRequest["how"], "reply"> | "timeout", string> = {
  once: "Yes, go ahead, this time.",
  always: "Yes. That's allowed in this project from now on.",
  deny: "No. Don't do that. Carry on without it if you can; if you can't, stop and say why.",
  timeout: "No answer came in time, so: no. Don't do that. Carry on without it if you can; if you can't, stop and say why.",
};

/** The engine takes up to this many characters of instructions (TaskSpec). */
const MAX_INSTRUCTIONS = 100_000;
/** Of those, for an expert's own skills. */
const MAX_SKILL_CHARS = 40_000;

/**
 * What the engine is given. The person's words come first and are the only instructions. Anything a model wrote, such
 * as questions tasks asked before, is quoted data, and the rule for that comes last.
 */
/** A task with no repo starts in an empty folder. What it makes there is what the person reviews. */
export const NO_REPO_NOTE =
  "This task has no repo: the folder you start in is empty. Anything the person should get, such as a document or a file, goes in this folder, and it's what they review. If the answer is just words, say it in your last message and leave the folder empty.";

export function composeInstructions(task: Pick<TaskRow, "instructions" | "plan"> & { doneWhen?: string | null; context?: TaskRow["context"]; repoRemote?: string | null; projectInstructions?: string; expert?: string | null; ownExpert?: Pick<OwnExpert, "name" | "covers" | "words"> | null }, allowed: string[], skills = ""): string {
  const parts = [task.instructions.trim()];
  // As in its chats: the person's own words about everything in the project. What this task asks for wins.
  const always = task.projectInstructions?.trim();
  if (always && task.instructions.length + always.length <= MAX_INSTRUCTIONS / 2) parts.push(`The person's instructions for all work in this project. Where this task says otherwise, the task wins:\n${always}`);
  const expert = expertRule(task.expert, task.ownExpert);
  if (expert) parts.push(expert);
  // The person's own words too, so not quoted: the outcome they'll check the work against.
  if (task.doneWhen?.trim()) parts.push(`Done when:\n${task.doneWhen.trim()}\nWork toward that, and say in your last message whether it is met.`);
  parts.push(`Plan:\n${task.plan.map((step, at) => `${at + 1}. ${step}`).join("\n")}`);
  if (task.repoRemote === null) parts.push(NO_REPO_NOTE);
  if (allowed.length) {
    const asked = allowed.map((question) => `- ${question}`).join("\n");
    parts.push(`Already allowed in this project, so there's no need to ask:\n${quoteData("questions tasks asked before, answered yes for this project", asked)}`);
  }
  if (skills) parts.push(skills);
  // w6-01: the workspace's context, quoted, in whatever room the engine's limit leaves, a whole file at a time.
  const used = [...parts, DATA_RULE].join("\n\n").length + 2;
  const context = quoteContext(task.context ?? null, MAX_INSTRUCTIONS - used);
  if (context) parts.push(context);
  parts.push(DATA_RULE);
  return parts.join("\n\n");
}

/** A question the run asked, and the answer. The question is a model's, so it's quoted; the answer is the person's. */
export const answeredQuestion = (question: string, answer: string) => `You asked:\n${quoteData("your question", question)}\nThe person's answer: ${answer}`;

const failureMessage = (error: unknown) =>
  error instanceof SandboxError
    ? error.said ?? (error.code === "invalid"
      ? "The sandbox refused the repo or settings."
      : "The sandbox manager couldn't be reached.")
    : "This couldn't run. The server's log has the detail.";

/**
 * Runs tasks and owns their lifecycle. Every state it writes is one the run has really reached: Stop
 * asks the engine and waits for the run to end, and only a run that has ended is called stopped.
 */
export function createTaskRunner(options: RunnerOptions) {
  const { store, parts } = options;
  const now = options.now ?? Date.now;
  const maxRunning = options.maxRunning ?? 2;
  const questionWaitMs = options.questionWaitMs ?? QUESTION_WAIT_MS;
  const busyRetryMs = options.busyRetryMs ?? 30_000;
  const cancelRetryMs = options.cancelRetryMs ?? 5_000;
  const cutOff = options.cutOff ?? "The server restarted while this ran.";

  const queue: string[] = [];
  const running = new Map<string, RunHandle>();
  /** Base-branch reads still under way, so tests can wait for them. */
  const baseReads = new Set<Promise<void>>();
  const gaming = options.gaming ?? null;
  /** What a game asks of this task now: nothing when there's no game, or no gaming signal at all. */
  const moveFor = (task: Pick<TaskRow, "alias" | "policy" | "urgent">): GamingMove => (gaming?.signal.gaming() ? gamingMove(task, gaming.lanes) : "none");
  const retries = new Map<string, ReturnType<typeof setTimeout>>();
  const idle = new Set<() => void>();
  /** Accepts under way, so a second press can't apply the same changes twice. */
  const applying = new Set<string>();
  /** The last change by hand to each task, until it's in. */
  const editing = new Map<string, Promise<void>>();
  /** Told when a run stops, before the change shows, so what it said is in its chat by then. */
  let chat: ChatEar | null = null;
  const tell = async (row: TaskRow, text: string) => {
    if (row.askedSeq === null || !text) return;
    await chat?.said(row, text).catch((error: unknown) => console.error(`telling a chat about its work failed: ${error instanceof Error ? error.name : "unknown"}`));
  };

  /** Tasks already told that models are unavailable, so the note is written once per outage. */
  const modelsDownNoted = new Set<string>();

  /** Asked to run again while its last run is still winding down, as when it answers its own question. */
  const again = new Set<string>();

  function enqueue(id: string) {
    if (running.has(id)) again.add(id);
    else if (!queue.includes(id)) queue.push(id);
    pump();
  }

  /** D12: while the stack updates or reloads, nothing new starts; the queue waits for it. */
  let held = false;

  function pump() {
    while (!held && running.size < maxRunning && queue.length) {
      const id = queue.shift()!;
      const handle: RunHandle = { stopAsked: false, task: null, hold: null };
      running.set(id, handle);
      void execute(id, handle)
        .catch((error: unknown) => console.error(`task run failed: ${error instanceof Error ? error.name : "unknown"}`))
        .finally(() => {
          running.delete(id);
          void chat?.ended(id).catch((error: unknown) => console.error(`carrying on a chat's work failed: ${error instanceof Error ? error.name : "unknown"}`));
          if (again.delete(id)) queue.push(id);
          pump();
          if (running.size === 0 && queue.length === 0) for (const done of idle) done();
        });
    }
  }

  async function end(id: string, from: TaskRow["state"][], state: "done" | "stopped" | "failed", outcome: string, extra: Partial<TaskRow> = {}) {
    const moved = await store.transition(id, from, { state, outcome, openStep: null, waiting: null, checkpoint: null, runStartedAt: null, endedAt: new Date(now()), ...extra });
    if (moved && state === "stopped") await store.append(id, { type: "stopped" });
    return moved;
  }

  /** Held for a game: off the queue, with where it stands, until the game ends. */
  async function holdForGame(id: string, from: TaskRow["state"][], alias: string, change: Partial<TaskRow> = {}) {
    const held = await store.transition(id, from, { ...change, state: "paused", openStep: null, runStartedAt: null, gaming: { how: "paused", fromAlias: alias, since: new Date(now()).toISOString() } });
    if (held) await store.append(id, { type: "gaming", how: "paused" });
    return held;
  }

  /** Moved off the desktop's model for a game, for good: it finishes on the new alias. */
  async function moveForGame(id: string, from: TaskRow["state"][], alias: string, change: Partial<TaskRow> = {}) {
    const to = gaming!.lanes.migrateTo(alias)!;
    const moved = await store.transition(id, from, { ...change, state: "queued", alias: to, gaming: { how: "migrated", fromAlias: alias, since: new Date(now()).toISOString() } });
    if (moved) await store.append(id, { type: "gaming", how: "migrated", alias: to });
    return moved;
  }

  /** What puts a task back to work on its own changes, with something more to do. Null when its words no longer fit. */
  async function furtherWork(row: TaskRow & { projectTag: string | null; projectInstructions: string; expert: string | null }, more: string, summary: string) {
    const instructions = `${row.instructions}\n\n${more}`;
    if (instructions.length > MAX_INSTRUCTIONS / 2) return null;
    const allowed = await store.allowances(row.ownerSub, row.projectTag);
    const checkpoint = Checkpoint.parse({
      taskId: row.id,
      step: Math.max(row.stepsDone - 1, 0),
      // A new copy of the repo gets the changes put back. Any commit's name will do for a base it doesn't know.
      taskFile: composeTaskFile({ text: composeInstructions({ ...row, instructions }, allowed), work: { base: row.baseSha ?? "0000000", diff: row.diff! } }),
      stepLog: [],
      summary,
      createdAt: new Date(now()).toISOString(),
    });
    return { state: "queued" as const, waiting: null, checkpoint, instructions };
  }

  /** What the experts in its fields, and the Checker, say of its changes. None for work nobody in particular has. Ends early on Stop. */
  async function reviewed(row: Awaited<ReturnType<typeof store.load>> & object, changes: { summary: string; diff: string; mayPolish: boolean }, handle: RunHandle): Promise<ExpertReview[]> {
    if (!row.expert || !chat?.review || handle.stopAsked) return [];
    const abort = new AbortController();
    const watch = setInterval(() => handle.stopAsked && abort.abort(), 250);
    try {
      return await chat.review(row, changes, abort.signal);
    } catch (error) {
      console.error(`reviewing changes failed: ${error instanceof Error ? error.name : "unknown"}`);
      return [];
    } finally {
      clearInterval(watch);
    }
  }

  async function execute(id: string, handle: RunHandle) {
    // Its copy is still being read.
    await editing.get(id);
    let row = await store.load(id);
    if (!row || row.state !== "queued") return;
    if (!parts) {
      await end(id, ["queued"], "failed", "Work in repos isn't set up on this server.");
      return;
    }
    if (row.stopAskedAt) {
      await end(id, ["queued"], "stopped", "Stopped before it started.");
      return;
    }
    // T1.8: with the model gateway unreachable it would only start and fail. It stays queued and looks again.
    if (options.modelsUp && !(await options.modelsUp().catch(() => true))) {
      if (!modelsDownNoted.has(id)) {
        modelsDownNoted.add(id);
        await store.append(id, { type: "note", message: "Models are unavailable. It starts when they're back." });
      }
      retries.set(
        id,
        setTimeout(() => {
          retries.delete(id);
          enqueue(id);
        }, busyRetryMs),
      );
      return;
    }
    modelsDownNoted.delete(id);
    // A game is on: it waits, or starts somewhere the game doesn't need.
    const move = moveFor(row);
    if (move === "pause") {
      await holdForGame(id, ["queued"], row.alias);
      return;
    }
    if (move === "migrate") {
      const moved = await moveForGame(id, ["queued"], row.alias);
      if (!moved) return;
      row = { ...moved, projectTag: row.projectTag, projectInstructions: row.projectInstructions, expert: row.expert, ownExpert: row.ownExpert };
    }
    handle.task = { alias: row.alias, policy: row.policy, urgent: row.urgent };
    const resumeFrom = row.checkpoint ? Checkpoint.parse(row.checkpoint) : undefined;
    const allowed = await store.allowances(row.ownerSub, row.projectTag);
    const spec = TaskSpec.parse({
      id,
      sessionId: row.sessionId,
      engine: "claude-code",
      alias: row.alias,
      spendCapUsd: Number(row.spendCapUsd),
      instructions: composeInstructions(row, allowed, row.ownExpert?.skills.length ? await options.skillsOf?.(row.ownExpert.skills, MAX_SKILL_CHARS) : undefined),
      repo: row.repoRemote && row.repoBaseRef ? { remote: row.repoRemote, baseRef: row.repoBaseRef } : null,
    });
    const sources = (await options.sources?.forTask(row.ownerSub, row.projectTag)) ?? [];
    const runStart = now();
    const began = await store.transition(id, ["queued"], { state: "running", openStep: null, checkpoint: null, startedAt: row.startedAt ?? new Date(runStart), runStartedAt: new Date(runStart) });
    if (!began) return;
    await store.append(id, { type: "started" });

    const events: EngineEvent[] = [];
    let spent: number | null = null;
    let error: unknown = null;
    let stepsDone = row.stepsDone;
    const askAgain = setInterval(() => {
      if (handle.stopAsked) void parts.adapter.cancel(id).catch(() => undefined);
    }, cancelRetryMs);
    // Pick 1: one trace per run, a span per step inside it. Names, counts and outcomes only.
    const t = tracer();
    const runSpan = t.start("task run", { "session.id": row.sessionId, "warpcore.task_id": id, "gen_ai.request.model": row.alias, "warpcore.engine": spec.engine, "warpcore.resumed": Boolean(resumeFrom), "warpcore.sources": sources.length });
    let stepSpan: Span | null = null;
    try {
      if (handle.stopAsked) throw new StoppedFirst();
      for await (const event of runTask(spec, parts, { ...(options.limits ? { limits: options.limits } : {}), ...(resumeFrom ? { resumeFrom } : {}), sources, onSpend: (value) => (spent = value) })) {
        events.push(event);
        await store.append(id, event);
        if (event.type === "step_started") {
          stepSpan?.end();
          stepSpan = t.within(runSpan, () => t.start("task step", { "warpcore.task_id": id, "warpcore.step": stepsDone + 1 }));
          await store.set(id, { openStep: event.step });
        } else if (event.type === "step_done") {
          stepSpan?.end();
          stepSpan = null;
          await store.set(id, { openStep: null, stepsDone: ++stepsDone });
        }
        if (handle.stopAsked) void parts.adapter.cancel(id).catch(() => undefined);
        // A game that began as this run was starting, before the engine could be asked.
        else if (!handle.hold) askToHold(id, handle);
      }
    } catch (caught) {
      if (!(caught instanceof StoppedFirst)) error = caught;
    } finally {
      clearInterval(askAgain);
      stepSpan?.end(error ? errorType(error) : undefined);
      runSpan.set({ "warpcore.steps_done": stepsDone, "warpcore.events": events.length, "warpcore.spent_usd": spent, "warpcore.outcome": error ? "error" : taskStateAfter(events, { cancel: handle.stopAsked }), "warpcore.stop_asked": handle.stopAsked });
      runSpan.end(error ? errorType(error) : undefined);
    }

    const ranMs = row.ranMs + Math.max(0, now() - runStart);
    const spentUsd = spent === null && row.spentUsd === null ? null : String(Number(row.spentUsd ?? 0) + (spent ?? 0));
    const after = { ranMs, spentUsd, stepsDone };

    if (handle.hold && !handle.stopAsked && !error) {
      // The engine stopped at a step boundary and gave up where it stood. Without that, the run ended on its
      // own first, and ends as it would have.
      const checkpoint = await handle.hold.checkpoint;
      if (checkpoint) {
        const change = { ...after, checkpoint, openStep: null, runStartedAt: null };
        if (handle.hold.how === "pause") await holdForGame(id, ["running"], row.alias, change);
        else if (await moveForGame(id, ["running"], row.alias, change)) enqueue(id);
        return;
      }
    }

    if (error instanceof SandboxError && error.code === "busy" && !handle.stopAsked) {
      await store.transition(id, ["running"], { state: "queued", openStep: null, runStartedAt: null, ranMs, spentUsd, checkpoint: row.checkpoint });
      await store.append(id, { type: "note", message: "Every sandbox is in use. It starts when one is free." });
      retries.set(
        id,
        setTimeout(() => {
          retries.delete(id);
          enqueue(id);
        }, busyRetryMs),
      );
      return;
    }
    /** This run only tried the Checker's small fixes: the work itself was done and passed. */
    const polished = row.diff && row.waiting?.kind === "proposal" && row.waiting.reviews?.some((it) => it.fixed) ? { ...row.waiting, diff: row.diff } : null;
    /** Finished work isn't lost to a run that only tried it once more. */
    const leavePolished = async (tried: boolean) => {
      const { diff: done, ...waiting } = polished!;
      if (!tried) await store.append(id, { type: "note", message: "The tests didn't run again after the Checker's small fixes." });
      await tell(row, waiting.summary);
      await store.transition(id, ["running"], { state: "needs_you", openStep: null, runStartedAt: null, ...after, diff: done, outcome: null, waiting });
    };

    if (error) {
      if (!(error instanceof SandboxError)) console.error(`task run failed: ${error instanceof Error ? error.name : "unknown"}`);
      if (handle.stopAsked) await end(id, ["running"], "stopped", "Stopped.", after);
      else if (polished) await leavePolished(false);
      else await end(id, ["running"], "failed", failureMessage(error), after);
      return;
    }

    const proposal = events.find((event): event is Extract<EngineEvent, { type: "proposal" }> => event.type === "proposal");
    const diff = proposal?.diff ?? polished?.diff ?? null;
    const outcome = taskStateAfter(events, { cancel: handle.stopAsked });
    const lastSummary = [...events].reverse().find((event) => event.type === "step_done");
    const summary = lastSummary?.type === "step_done" ? lastSummary.summary : "";

    if (outcome === "cancelled" || outcome === "paused") {
      void parts.adapter.cancel(id).catch(() => undefined);
      // What it did before it stopped stays reviewable as a patch.
      await end(id, ["running"], "stopped", "Stopped.", { ...after, diff });
      return;
    }
    if (polished && (outcome === "failed" || outcome === "finished")) return leavePolished(outcome === "finished");
    if (outcome === "failed") {
      const failed = events.at(-1);
      await end(id, ["running"], "failed", failed?.type === "failed" ? failed.message : "This failed.", { ...after, diff });
      return;
    }
    if (outcome === "finished") {
      // Asked in a chat, its words are the answer there, and the person can say what's next. Nothing is left waiting.
      if (row.askedSeq !== null) {
        const words = summary || "It stopped without saying what it did.";
        await tell(row, words);
        await end(id, ["running"], "done", words, { ...after, diff: null });
        return;
      }
      // D13's outcome rule (T1.7): words alone aren't an ending. With no changes and no question, it waits on the
      // person, who looks at what it said and marks it done, so "finished" and "gave up" never look the same.
      await store.transition(id, ["running"], {
        state: "needs_you",
        openStep: null,
        runStartedAt: null,
        checkpoint: null,
        ...after,
        outcome: null,
        waiting: { kind: "result", summary: summary || "It stopped without saying what it did." },
      });
      return;
    }
    if (outcome === "awaiting_approval" && proposal) {
      let made = proposal.diff;
      const waiting = { kind: "proposal" as const, summary: proposal.summary, files: filesInDiff(made) };
      // Kept before anyone reads them, so a restart in the middle doesn't lose finished work.
      await store.set(id, { diff: made, waiting });
      // As the Checker left them, they've been read. Anything else is new, and read again, with nothing more fixed.
      const reviews = polished && sameWork(made, polished.diff) ? polished.reviews! : await reviewed(row, { summary: proposal.summary, diff: made, mayPolish: !polished }, handle);
      if (handle.stopAsked) return void (await end(id, ["running"], "stopped", "Stopped.", { ...after, diff: made }));
      const fixes = polished ? [] : reviews.flatMap((it) => it.fixed ?? []);
      if (fixes.length) {
        const files = inFiles(made, fixes);
        const before = made;
        made = polish(made, fixes).diff;
        const change = needsTests(fixes) ? await furtherWork({ ...row, ...after, diff: made }, TEST_AGAIN, proposal.summary) : null;
        await store.append(id, { type: "reviewed", reviews, sentBack: false });
        for (const file of files) await parts.sandboxes.change?.(id, file);
        if (change) {
          const moved = await store.transition(id, ["running"], { ...change, instructions: row.instructions, ...after, openStep: null, runStartedAt: null, diff: made, waiting: { ...waiting, reviews } });
          if (moved) return enqueue(id);
          made = before;
        }
      }
      if (reviews.some((it) => it.passes === false) && (await store.sentBack(id)) < MAX_SENT_BACK) {
        const change = await furtherWork({ ...row, ...after, diff: proposal.diff }, sentBackText(reviews), proposal.summary);
        // What was new when the person last looked still is.
        if (change && (await store.transition(id, ["running"], { ...change, ...after, openStep: null, runStartedAt: null, diff }))) {
          await store.append(id, { type: "reviewed", reviews, sentBack: true });
          enqueue(id);
          return;
        }
      }
      if (reviews.length && !fixes.length && reviews !== polished?.reviews) await store.append(id, { type: "reviewed", reviews, sentBack: false });
      await tell(row, proposal.summary);
      await store.transition(id, ["running"], {
        state: "needs_you",
        openStep: null,
        runStartedAt: null,
        ...after,
        diff: made,
        outcome: null,
        waiting: { ...waiting, ...(reviews.length && { reviews }) },
      });
      return;
    }

    // A question. The adapter kept where the work stands, and gives it up once.
    const asked = events.at(-1);
    const question = asked?.type === "needs_input" ? asked.question : "";
    let checkpoint: Checkpoint;
    try {
      checkpoint = await parts.adapter.pause(id);
    } catch {
      await end(id, ["running"], "failed", "It asked a question, and lost its place in the work.", after);
      return;
    }
    // An app the person set to ask first asks them, whatever the work was started with.
    const goesOn = isPermissionQuestion(question) && row.autonomy === "auto" && !isAppQuestion(question);
    const answered = goesOn || (isPermissionQuestion(question) && allowed.some((allowance) => sameQuestion(allowance, question)));
    if (!answered) await tell(row, parseAsk(question).question);
    const waitingRow = await store.transition(id, ["running"], {
      state: "needs_you",
      openStep: null,
      runStartedAt: null,
      ...after,
      outcome: null,
      checkpoint,
      waiting: { kind: "question", question, expiresAt: new Date(now() + questionWaitMs).toISOString() },
    });
    if (!waitingRow) return;
    if (isPermissionQuestion(question) && allowed.some((allowance) => sameQuestion(allowance, question))) {
      await answerQuestion(waitingRow, { how: "always" }, true);
    } else if (goesOn) {
      // Started as "don't ask": yes, this once, and the trace says so. Review still gates what lands.
      await answerQuestion(waitingRow, { how: "once" }, "auto");
    }
  }

  /** Asks a run to stop at its next step boundary for a game, if the game wants that of it. */
  function askToHold(id: string, handle: RunHandle) {
    if (!parts || !handle.task || handle.hold || handle.stopAsked) return;
    const move = moveFor(handle.task);
    if (move === "none") return;
    handle.hold = { how: move, checkpoint: parts.adapter.pause(id).then((checkpoint) => Checkpoint.parse(checkpoint), () => null) };
  }

  /** Gaming started: runs on the desktop's model pause or move. It ended: what it held goes on. */
  async function onGaming(on: boolean) {
    if (on) {
      for (const [id, handle] of running) askToHold(id, handle);
      return;
    }
    for (const id of await store.pausedForGaming()) {
      const moved = await store.transition(id, ["paused"], { state: "queued", gaming: null });
      if (!moved) continue;
      await store.append(id, { type: "gaming", how: "resumed" });
      enqueue(id);
    }
  }

  async function answerQuestion(row: TaskRow & { projectTag?: string | null }, request: AnswerTaskRequest | { how: "timeout" }, remembered: boolean | "auto" = false) {
    if (row.state !== "needs_you" || row.waiting?.kind !== "question") throw new TaskConflict("There's no question waiting.");
    const question = row.waiting.question;
    const words = request.how === "reply" ? request.text : ANSWERS[request.how];
    const checkpoint = Checkpoint.parse(row.checkpoint);
    const { text, work } = parseTaskFile(checkpoint.taskFile);
    const next = { ...checkpoint, taskFile: composeTaskFile({ text: `${text}\n\n${answeredQuestion(question, words)}`, work }) };
    const moved = await store.transition(row.id, ["needs_you"], { state: "queued", waiting: null, checkpoint: next, stopAskedAt: null });
    if (!moved) throw new TaskConflict("There's no question waiting.");
    if (request.how === "always" && !remembered) await store.allow(row.ownerSub, row.projectTag ?? null, question);
    await store.append(row.id, { type: "answered", how: request.how, answer: remembered === "auto" ? `${words} (started without asking)` : remembered ? `${words} (allowed for this project earlier)` : words });
    enqueue(row.id);
  }

  async function loadOrConflict(id: string) {
    const row = await store.load(id);
    if (!row) throw new TaskConflict("That work isn't here.");
    return row;
  }

  /**
   * Takes in what the person changed in a task's copy themselves, in code mode, so its changes are what they have there.
   * Whatever needs the changes next waits for it. False: they took every change back, so there's nothing to take in.
   */
  async function bringIn(id: string): Promise<boolean> {
    let left = true;
    const mine = (editing.get(id) ?? Promise.resolve()).then(async () => {
      const row = await store.load(id);
      if (row?.state !== "needs_you" || row.waiting?.kind !== "proposal" || !row.diff || applying.has(id)) return;
      const work = await parts?.sandboxes.byHand?.(id);
      if (!work) return;
      left = work.diff.includes("diff --git ");
      if (!left) return;
      if (work.diff !== row.diff) {
        if (!(await store.edit(id, row.diff, { diff: work.diff, waiting: { ...row.waiting, files: filesInDiff(work.diff) } }))) return;
        const said = new Set(await store.editedByHand(id));
        for (const path of changedBetween(row.diff, work.diff)) if (!said.has(path)) await store.append(id, { type: "edited", path });
      }
      await work.keep();
    });
    const settled = mine.catch(() => undefined);
    editing.set(id, settled);
    void settled.then(() => editing.get(id) === settled && editing.delete(id));
    await mine;
    return left;
  }

  /** Once its work is sent, discarded or deleted, a task's copy of the repo goes. */
  const tidy = async () => {
    if (parts?.sandboxes.keepOnly) await parts.sandboxes.keepOnly(await store.open());
  };

  const runner = {
    /** What a chat hears of the work asked for in it. */
    tellChats(ear: ChatEar) {
      chat = ear;
    },

    /**
     * The person said something more in the chat: it goes on from where its work stands, in the same task, with the
     * changes it already made. False when it has moved on, so the words need a task of their own.
     */
    async goOn(id: string, words: string, seq: number): Promise<boolean> {
      await bringIn(id);
      const row = await loadOrConflict(id);
      if (row.state !== "needs_you" || applying.has(id)) return false;
      if (row.waiting?.kind === "question") {
        await store.set(id, { askedSeq: seq });
        await answerQuestion(row, { how: "reply", text: words });
        return true;
      }
      if (row.waiting?.kind !== "proposal" || !row.diff) return false;
      const byHand = await store.editedByHand(id);
      const theirs = byHand.length ? `The person changed lines in these files themselves, which are in your copy now. Keep what they changed, unless they ask for something else:\n${byHand.map((path) => `- ${JSON.stringify(path)}`).join("\n")}\n\n` : "";
      const change = await furtherWork(row, `${theirs}After seeing your changes, the person said:\n${words}`, row.waiting.summary);
      if (!change) return false;
      const moved = await store.transition(id, ["needs_you"], { ...change, earlierDiff: row.diff, askedSeq: seq, stopAskedAt: null });
      if (!moved) return false;
      await store.append(id, { type: "went_on", said: words });
      enqueue(id);
      return true;
    },

    /** The person changed a line of the changes themselves. One at a time, and whatever comes next waits for it. */
    async edit(id: string, change: LineEdit, read: (path: string) => Promise<string | null>): Promise<void> {
      return runner.rewrite(id, async (was) => {
        const { diff, before, after } = await editLine(was, change, read);
        return { diff, files: [{ path: change.path, before, after }] };
      });
    },

    /** The person changed what's waiting for them, one or more files at once. */
    async rewrite(id: string, change: (diff: string) => Promise<{ diff: string; files: { path: string; before: string; after: string }[] }>): Promise<void> {
      await bringIn(id);
      const mine = (editing.get(id) ?? Promise.resolve()).then(async () => {
        const row = await loadOrConflict(id);
        if (row.state !== "needs_you" || row.waiting?.kind !== "proposal" || !row.diff || applying.has(id)) throw new TaskConflict("There are no changes waiting.");
        let next;
        try {
          next = await change(row.diff);
        } catch (error) {
          if (error instanceof PatchError) throw new TaskConflict(error.message);
          throw error;
        }
        const files = next.files.filter((it) => it.before !== it.after);
        if (!files.length) return;
        for (const file of files) await parts?.sandboxes.change?.(id, file);
        if (!(await store.edit(id, row.diff, { diff: next.diff, waiting: { ...row.waiting, files: filesInDiff(next.diff) } }))) {
          for (const { path, before, after } of files) await parts?.sandboxes.change?.(id, { path, before: after, after: before });
          throw new TaskConflict("There are no changes waiting.");
        }
        for (const { path } of files) await store.append(id, { type: "edited", path });
      });
      const settled = mine.catch(() => undefined);
      editing.set(id, settled);
      void settled.then(() => editing.get(id) === settled && editing.delete(id));
      return mine;
    },

    bringIn,

    /** Where an agent at work in a repo gets the person's connected apps and skills. */
    equip(kitFor: KitFor) {
      parts?.equip?.(kitFor);
    },

    /** The folder with a task's changes, for the person to work in. Null where copies aren't kept, or its agent is at work. */
    async openCopy(ownerSub: string, id: string): Promise<string | null> {
      const row = await store.load(id);
      if (row?.ownerSub !== ownerSub || row.state !== "needs_you" || row.waiting?.kind !== "proposal" || !row.diff || applying.has(id)) return null;
      return (await parts?.sandboxes.openCopy?.(id, { repo: row.repoRemote && row.repoBaseRef ? { remote: row.repoRemote, baseRef: row.repoBaseRef } : null, diff: row.diff })) ?? null;
    },

    get available() {
      return parts !== null && !parts.blocked?.();
    },
    /** Why not, when the person can do something about it. */
    get unavailable() {
      return parts?.blocked?.() ?? null;
    },
    /** The runner's clock, so what's shown agrees with when a question runs out. */
    now,

    /** D12: holds new runs while Warpcore updates or reloads, and lets the queue go on after. */
    hold(on: boolean) {
      held = on;
      if (!on) pump();
    },

    async start(id: string, autonomy: TaskAutonomy = "ask") {
      if (!parts) throw new TaskConflict("Work in repos isn't set up on this server.");
      const blocked = parts.blocked?.();
      if (blocked) throw new TaskConflict(blocked);
      if (held) throw new TaskConflict("Warpcore is updating. Start it once it's back.");
      const moved = await store.transition(id, ["planned"], { state: "queued", autonomy });
      if (!moved) {
        // A retried Start (a phone on a weak signal sends it twice) finds the task on its way: that's the answer it
        // wanted, so it says so instead of an error. Anything later has really moved on.
        const now_ = (await loadOrConflict(id)).state;
        if (now_ === "queued" || now_ === "running") return;
        throw new TaskConflict("It has already started.");
      }
      enqueue(id);
      // Where its base branch stands now, read beside the run: a slow or missing GitHub never holds Start up.
      const reading = options.applier?.baseHead(moved).then((sha) => (sha ? store.setBaseSha(id, sha) : undefined), () => undefined);
      if (reading) {
        const read: Promise<void> = reading.finally(() => baseReads.delete(read));
        baseReads.add(read);
      }
    },

    async answer(id: string, request: AnswerTaskRequest) {
      await answerQuestion(await loadOrConflict(id), request);
    },

    async stop(id: string) {
      const row = await loadOrConflict(id);
      const handle = running.get(id);
      if (handle) {
        // Under way: ask, and let the run's own end say it stopped.
        if (!handle.stopAsked) {
          handle.stopAsked = true;
          await store.set(id, { stopAskedAt: new Date(now()) });
          await store.append(id, { type: "stop_asked" });
        }
        if (parts) await parts.adapter.cancel(id).catch(() => undefined);
        return;
      }
      if (row.state === "planned" || row.state === "queued") {
        const retry = retries.get(id);
        if (retry) clearTimeout(retry);
        retries.delete(id);
        const waitingAt = queue.indexOf(id);
        if (waitingAt >= 0) queue.splice(waitingAt, 1);
        if (!(await end(id, ["planned", "queued"], "stopped", row.state === "planned" ? "Cancelled before it started." : "Stopped before it started."))) throw new TaskConflict("It has already moved on.");
        return;
      }
      if (row.state === "paused") {
        // Held for a game: nothing runs, and its place in the work goes with it.
        if (!(await end(id, ["paused"], "stopped", "Stopped."))) throw new TaskConflict("It has already moved on.");
        return;
      }
      if (row.state === "needs_you") {
        // Nothing is running while it waits, so it has really stopped.
        if (parts) await parts.adapter.cancel(id).catch(() => undefined);
        if (!(await end(id, ["needs_you"], "stopped", "Stopped.", {}))) throw new TaskConflict("It has already moved on.");
        return;
      }
      if (row.state === "running") {
        // Left over from before a restart, so no run of it exists here to ask.
        await end(id, ["running"], "failed", cutOff);
        return;
      }
      throw new TaskConflict("It has already ended.");
    },

    async reject(id: string) {
      const row = await loadOrConflict(id);
      if (row.state !== "needs_you" || row.waiting?.kind !== "proposal") throw new TaskConflict("There are no changes waiting.");
      if (!(await end(id, ["needs_you"], "done", "Changes rejected.", { resolution: "rejected", diff: row.diff }))) throw new TaskConflict("There are no changes waiting.");
      await store.append(id, { type: "rejected" });
    },

    /** D13 (T1.7): the person looked at a result with no changes, and it's what they wanted. */
    async markDone(id: string) {
      const row = await loadOrConflict(id);
      if (row.state !== "needs_you" || row.waiting?.kind !== "result") throw new TaskConflict("There's no result waiting.");
      if (!(await end(id, ["needs_you"], "done", row.waiting.summary))) throw new TaskConflict("There's no result waiting.");
    },

    /** How many commits its base branch has gained since it started (↓N), or null when that can't be known. */
    async behind(id: string): Promise<number | null> {
      const row = await store.load(id);
      if (!row?.baseSha || !options.applier) return null;
      return options.applier.behind(row, row.baseSha);
    },

    async approve(id: string, leaveOut: readonly string[] = [], as?: "pull_request") {
      if (!(await bringIn(id))) throw new TaskConflict(NOTHING_LEFT);
      const row = await loadOrConflict(id);
      if (row.state !== "needs_you" || row.waiting?.kind !== "proposal" || !row.diff) throw new TaskConflict("There are no changes waiting.");
      const applier = options.applier;
      if (!applier) throw new TaskConflict("Accept isn't set up on this server. Save the patch to apply it yourself.");
      const blocked = applier.blockedFor(row);
      if (blocked) throw new TaskConflict(blocked);
      if (applying.has(id)) throw new TaskConflict("Those changes are being applied already.");
      applying.add(id);
      try {
        let applied;
        try {
          applied = await applier.apply(row, row.diff, leaveOut, as);
        } catch (error) {
          // Its own words for what went wrong. Nothing else from GitHub, which could quote the request.
          if (error instanceof PatchError || error instanceof GitHubError) throw new TaskConflict(error.message);
          throw error;
        }
        const outcome = applied.how === "push" ? `Pushed to ${row.repoBaseRef}.` : "Opened a pull request.";
        if (!(await end(id, ["needs_you"], "done", outcome, { resolution: "applied", diff: row.diff, resultUrl: applied.url }))) throw new TaskConflict("There are no changes waiting.");
        await store.append(id, { type: "applied" });
      } finally {
        applying.delete(id);
      }
    },

    /**
     * Puts everything approved changes did back as it was. `closed`: they never went in, as their pull request was
     * closed. Refused when one of the files has changed since, so nobody's later work is lost.
     */
    async undo(id: string, closed = false): Promise<void> {
      const row = await loadOrConflict(id);
      if (row.state !== "done" || row.resolution !== "applied" || !row.diff) throw new TaskConflict("There's nothing to undo.");
      if (applying.has(id)) throw new TaskConflict("That's being undone already.");
      const applier = options.applier;
      if (!applier) throw new TaskConflict("Accept isn't set up on this server.");
      applying.add(id);
      try {
        const applied = closed ? null : await applier.apply({ ...row, title: `Undo: ${row.title}`, branch: `warpcore/undo-${id.slice(0, 8)}` }, reversed(row.diff));
        await store.set(id, { resolution: "undone", ...(applied && { resultUrl: applied.url }) });
        await store.append(id, { type: "undone" });
      } catch (error) {
        if (error instanceof PatchError || error instanceof GitHubError) throw new TaskConflict(error.message);
        throw error;
      } finally {
        applying.delete(id);
      }
    },

    /** For the view: why Accept can't, or what it will do. */
    apply: options.applier ?? null,

    /** Questions nobody answered in time get the safe answer. */
    async sweep() {
      for (const id of await store.expiredQuestions(new Date(now()))) {
        const row = await store.load(id);
        if (row) await answerQuestion(row, { how: "timeout" }).catch(() => undefined);
      }
      await tidy();
    },

    /** At start: a run that was under way when the API stopped can't be picked up, and says so. Queued ones go again. */
    async recover() {
      for (const { id, state } of await store.unfinished()) {
        // Its changes were done, and only their review was cut off: they're the person's to look at.
        const row = state === "running" ? await store.load(id) : null;
        if (row?.diff && row.waiting?.kind === "proposal") await store.transition(id, ["running"], { state: "needs_you", openStep: null, runStartedAt: null, outcome: null });
        else if (state === "running") await end(id, ["running"], "failed", cutOff);
        else enqueue(id);
      }
      // Held for a game that ended while the API was down.
      if (gaming && !gaming.signal.gaming()) await onGaming(false);
    },

    /** inf-10: follows the gaming signal. Read it once before `recover`, so a restart mid-game holds what it held. Returns what stops it. */
    followGaming() {
      if (!gaming) return () => undefined;
      return gaming.signal.onChange((on) => void onGaming(on).catch((error: unknown) => console.error(`gaming change failed: ${error instanceof Error ? error.name : "unknown"}`)));
    },

    /** Starts the sweep for unanswered questions. Returns what stops it. */
    startSweeping() {
      const timer = setInterval(() => void runner.sweep().catch(() => undefined), options.sweepMs ?? 15_000);
      timer.unref?.();
      return () => clearInterval(timer);
    },

    /** For tests: resolves once nothing is running or queued. */
    async settled(): Promise<void> {
      await Promise.all(baseReads);
      if (running.size === 0 && queue.length === 0) return;
      return new Promise((resolve) => {
        const done = () => {
          idle.delete(done);
          resolve();
        };
        idle.add(done);
      });
    },
  };
  return runner;
}

class StoppedFirst extends Error {}

export type ChatEar = {
  /** Its last words, or its question. */
  said(row: TaskRow, text: string): Promise<void>;
  /** The run is over, and its task shows how. */
  ended(id: string): Promise<void>;
  /** Has other experts read its changes before the person does. */
  review?(row: TaskRow & { expert: string | null }, changes: { summary: string; diff: string; mayPolish: boolean }, stopped: AbortSignal): Promise<ExpertReview[]>;
};

export type TaskRunner = ReturnType<typeof createTaskRunner>;
