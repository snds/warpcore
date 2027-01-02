import { useKeptChat } from "../chat/conversation-state";
import { createContext, useContext, useState } from "react";
import { Button, NeedsYou } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useOwnNeedsYou } from "../shell/needs-you";
import { useClaimPrimary } from "../shell/primary";
import { count, meta } from "../shell/format";
import { openBeside } from "../shell/navigation";
import { MonitorHold, releaseHold } from "./monitor-hold";
import { type PromptAnswer, TaskQuestion } from "./task-question";

export const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/**
 * What stands around a task's block. `onChange` hears the task as an action left it, before the
 * next look at the server. `listen` is false for every question on screen but the first, so one
 * press of Y never answers two tasks.
 */
export type TaskBlockHost = { onChange: (task: TaskView) => void; listen: boolean };

const TaskBlockHostContext = createContext<TaskBlockHost>({ onChange: () => {}, listen: true });
export const TaskBlockHostProvider = TaskBlockHostContext.Provider;
export const useTaskBlockHost = () => useContext(TaskBlockHostContext);

/** The proposal card's title. Its files and summary are the line under it. */
export const REVIEW_TITLE = "Waiting for your review";

/** The line under the proposal card's title: `6 files · Adds the retry.` */
export const reviewLine = (files: number, summary: string | null | undefined) =>
  meta(`${count(files)} ${files === 1 ? "file" : "files"}`, leadSentence(summary) || null);

/**
 * What a task waits on a person for, as the screen's one needs-you (Warpcore U-13, U-14, U-15): its
 * question, the monitor's hold, or its changes to review. Nothing when it waits on nothing. Used on
 * the task's page, in a chat's panel and in the beside pane. `more` is how many other things wait
 * besides this one: `· +1` after the block's title.
 */
export function TaskNeedsYouBlock({ task, more: given }: { task: TaskView; more?: number }) {
  const { onChange, listen } = useTaskBlockHost();
  // This block is the screen's one needs-you while it shows: the shell's top block and strip stand down (Warpcore U-04).
  const own = useOwnNeedsYou(task.waiting ? task.id : null);
  // Its solid action (Review changes, a prompt's safe answer, Go on) is the screen's one.
  useClaimPrimary(Boolean(task.waiting));
  const more = given ?? own.more;
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const thread = useKeptChat();
  const waiting = task.waiting;
  if (!waiting) return null;

  const act = (what: string, run: () => Promise<TaskView>) => {
    setBusy(what);
    setProblem(null);
    run()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(null));
  };

  return (
    <div data-needs-you={waiting.kind} data-more={more || undefined} className="flex flex-col gap-2">
      {waiting.kind === "question" && (
        <TaskQuestion
          key={`${task.id}:${task.updatedAt}`}
          question={waiting.question}
          choices={waiting.choices}
          permission={waiting.permission}
          expiresInMs={waiting.expiresInMs}
          scope={task.projectTag ?? "this project"}
          more={more}
          busy={busy !== null}
          listen={listen}
          onAnswer={(answer: PromptAnswer) => act("answer", () => api.answerTask(task.id, answer))}
        />
      )}

      {waiting.kind === "monitor" && (
        <MonitorHold
          hold={waiting}
          more={more}
          busy={busy === "go-on"}
          onGoOn={() =>
            act("go-on", async () => {
              await releaseHold(task.id);
              return (await api.task(task.id)).task;
            })
          }
        />
      )}

      {waiting.kind === "proposal" && (
        // A card in the task's panel, not the yellow block: the page already says a review waits, and the Needs you
        // row is where it is loud (Warpcore page review, 2026-11-28, issue 10).
        <NeedsYou
          data-proposal
          look="card"
          title={REVIEW_TITLE}
          more={more || undefined}
          body={reviewLine(waiting.files.length, waiting.summary)}
          // It opens the review. It approves nothing.
          action={<Button onClick={() => openBeside("diff", task.id, thread)}>Review changes</Button>}
          // Stop in place of the drawn "Pause task": the server has no pause (Warpcore U-15).
          secondaryAction={
            <Button variant="secondary" loading={busy === "stop" || task.stopping} onClick={() => !task.stopping && act("stop", () => api.taskAction(task.id, "stop"))}>
              Stop work
            </Button>
          }
        />
      )}

      {waiting.kind === "result" && (
        // D13 (T1.7): it stopped on words alone, with no changes and no question. Mark done once it's what you wanted.
        <NeedsYou
          data-result
          look="card"
          title="Check the result"
          more={more || undefined}
          body={waiting.summary}
          action={
            <Button loading={busy === "done"} onClick={() => act("done", () => api.taskAction(task.id, "done"))}>
              Mark done
            </Button>
          }
        />
      )}

      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * The first sentence of an agent's summary, as plain words: the needs-you block holds one sentence (Unicron), and a
 * whole summary with its code fences overwhelmed it (Sean, 2026-11-25). The full summary is in the review it opens.
 */
export function leadSentence(summary: string | null | undefined, max = 140): string {
  if (!summary) return "";
  const plain = summary
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*|__/g, "")
    .replace(/(^|\n)\s*(#+|>)\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const end = plain.search(/[.!?](\s|$)/);
  const first = end === -1 ? plain : plain.slice(0, end + 1);
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}
