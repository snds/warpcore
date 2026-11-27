import { useEffect, useRef, useState } from "react";
import { AskRow, type AskRowChoice } from "@unicron/ui";
import type { AskChoice, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { taskPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { metaLine, When } from "../shell/when";
import { wordsFor } from "./task-block";
import { PROMPT_COPY, type PromptAnswer } from "./task-question";
import { useNeedsYou } from "./tasks-state";

/** How long an answer waits before it goes, so Undo can take it back (Ask Row, synapse#262). */
export const UNDO_MS = 5_000;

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

/**
 * A task's question as one Ask Row, for lists of what needs the person (Home). A choice shows as
 * answered at once, with Undo; it goes to the server when the undo time is up, or straight away if
 * the row goes first, so a choice is never lost. A question that takes words opens the task.
 */
const permissionOf = (task: TaskView) => task.waiting?.kind === "question" && task.waiting.permission;

export function TaskAsk({ task, project }: { task: TaskView; project?: string }) {
  const { refresh } = useNeedsYou();
  const [answer, setAnswer] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pending = useRef<{ label: string; timer: ReturnType<typeof setTimeout> } | null>(null);

  const send = (label: string) => {
    pending.current = null;
    setSent(true);
    api.answerTask(task.id, answerFor(label, permissionOf(task))).then(refresh, (err: unknown) => {
      setAnswer(null);
      setSent(false);
      setProblem(wordsFor(err));
    });
  };

  useEffect(
    () => () => {
      // Leaving the screen sends a held answer now rather than dropping it.
      const held = pending.current;
      if (held) {
        clearTimeout(held.timer);
        void api.answerTask(task.id, answerFor(held.label, permissionOf(task))).catch(() => undefined);
      }
    },
    [task.id],
  );

  if (task.waiting?.kind !== "question") return null;
  const open = () => navigate(taskPath(task.id));

  return (
    <div role="listitem" data-task={task.id} className="flex flex-col">
      <AskRow
        question={task.waiting.question}
        source={metaLine(project, task.title, <When at={task.updatedAt} />)}
        choices={askChoices(task.waiting.permission, task.waiting.choices)}
        answer={answer}
        onChoose={(label) => {
          setProblem(null);
          setAnswer(label);
          pending.current = { label, timer: setTimeout(() => send(label), UNDO_MS) };
        }}
        onUndo={
          sent
            ? undefined
            : () => {
                if (pending.current) clearTimeout(pending.current.timer);
                pending.current = null;
                setAnswer(null);
              }
        }
        replyLabel="Reply"
        onReply={open}
        openLabel="Open task"
        onOpen={open}
      />
      {problem && (
        <p role="alert" className="px-3 pb-2 ps-8 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}
