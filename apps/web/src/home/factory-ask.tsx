import type { Session } from "@warpcore/contracts";
import type { AnswerStepRequest } from "@warpcore/contracts/project-asks";
import { AskRow } from "@unicron/ui";
import { useState } from "react";
import { wordsFor } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { answerStep, MAKE, NOT_NOW, pressFactory, questionOf } from "../chat/factory-press";
import { QuestionCard } from "../chat/question-card";
import { sessionPath } from "../chat/route";
import { meta } from "../shell/format";
import { useHeld } from "../shell/held";
import { navigate } from "../shell/navigation";

/** A factory to keep, or a step of a run that's the person's, answered from Home. */
export function ChatFactoryAsk({ chat, project }: { chat: Session; project?: string }) {
  const { refreshSessions } = useConversation();
  const [problem, setProblem] = useState<string | null>(null);
  // Kept while the press waits to go: the list may say it's gone before this row does.
  const [ask] = useState(chat.factoryAsk);
  const { held, hold, undo } = useHeld<AnswerStepRequest>(async (said) => {
    try {
      await (ask!.run ? answerStep(ask!.run, said) : pressFactory(ask!.id, "choice" in said && said.choice === MAKE ? "keep" : "decline"));
    } catch (err) {
      setProblem(wordsFor(err));
      throw err;
    } finally {
      await refreshSessions().catch(() => undefined);
    }
  });
  if (!ask) return null;
  const say = (said: AnswerStepRequest) => {
    setProblem(null);
    hold(said);
  };
  const answer = held ? ("choice" in held.value ? held.value.choice : held.value.words) : null;
  const choose = (choice: string) => say({ choice });
  const back = held?.sent ? undefined : undo;
  const open = () => navigate(sessionPath(chat.id));
  return (
    <div role="listitem" data-asking={chat.id} className="flex flex-col">
      {ask.run ? (
        <QuestionCard question={questionOf(ask.run)} source={meta(project, `${ask.factory}: ${ask.run.subject}`)} answer={answer} onChoose={choose} onSay={(words) => say({ words })} onUndo={back} openLabel="Open chat" onOpen={open} />
      ) : (
        <AskRow question={`Make the factory “${ask.factory}”?`} source={project} choices={[{ label: MAKE, recommended: true }, { label: NOT_NOW }]} answer={answer} onChoose={choose} onUndo={back} openLabel="Open chat" onOpen={open} />
      )}
      {problem && (
        <p role="alert" className="px-3 pb-2 ps-8 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}
