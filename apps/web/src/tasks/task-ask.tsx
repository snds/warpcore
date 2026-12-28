import { useState } from "react";
import { AskRow, type AskRowChoice } from "@unicron/ui";
import type { AskChoice, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { QuestionCard } from "../chat/question-card";
import { taskPath } from "../chat/route";
import { useHeld } from "../shell/held";
import { navigate } from "../shell/navigation";
import { metaLine, When } from "../shell/when";
import { wordsFor } from "./task-block";
import { PROMPT_COPY, type PromptAnswer } from "./task-question";
import { useNeedsYou } from "./tasks-state";

/**
 * A question's one-click choices. Yes-or-no: Deny is the safe answer, so it is the recommended one
 * (cross-app decisions §2), and "Always" is a standing grant, so it stays on the task's own screen.
 * A question that offered answers (structured asks) shows them, its recommended one primary. Any
 * other question takes a reply on the task's screen, so it has no choices here.
 */
export function askChoices(permission: boolean, offered: readonly AskChoice[] = []): AskRowChoice[] {
  if (permission) return [{ label: PROMPT_COPY.deny, recommended: true }, { label: PROMPT_COPY.once }];
  return offered.map((c) => (c.recommended ? { label: c.label, recommended: true } : { label: c.label }));
}

/** A permission's choice is allow or deny; an offered answer goes back as the reply, in its own words. */
export const answerFor = (label: string, permission: boolean): PromptAnswer =>
  permission ? (label === PROMPT_COPY.once ? { how: "once" } : { how: "deny" }) : { how: "reply", text: label };

const permissionOf = (task: TaskView) => task.waiting?.kind === "question" && task.waiting.permission;

/**
 * A task's question as one row, for lists of what needs the person (Home). Its own choices come with "Something
 * else", answered right here; a permission is allow or deny, and a question with no choices opens the task.
 */
export function TaskAsk({ task, project }: { task: TaskView; project?: string }) {
  const { refresh } = useNeedsYou();
  const [problem, setProblem] = useState<string | null>(null);
  const { held, hold, undo } = useHeld<string>((label) =>
    api.answerTask(task.id, answerFor(label, permissionOf(task))).then(refresh, (err: unknown) => {
      setProblem(wordsFor(err));
      throw err;
    }),
  );

  if (task.waiting?.kind !== "question") return null;
  const { question, permission, choices = [] } = task.waiting;
  const open = () => navigate(taskPath(task.id));
  const choose = (label: string) => {
    setProblem(null);
    hold(label);
  };
  const source = metaLine(project, task.title, <When at={task.updatedAt} />);
  const answer = held?.value ?? null;
  const onUndo = held?.sent ? undefined : undo;

  return (
    <div role="listitem" data-task={task.id} className="flex flex-col">
      {!permission && choices.length > 1 ? (
        <QuestionCard question={{ question, choices, recommended: choices.find((it) => it.recommended)?.label }} source={source} answer={answer} onChoose={choose} onSay={choose} onUndo={onUndo} openLabel="Open work" onOpen={open} />
      ) : (
        <AskRow question={question} source={source} choices={askChoices(permission, choices)} answer={answer} onChoose={choose} onUndo={onUndo} replyLabel="Reply" onReply={open} openLabel="Open work" onOpen={open} />
      )}
      {problem && (
        <p role="alert" className="px-3 pb-2 ps-8 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}
