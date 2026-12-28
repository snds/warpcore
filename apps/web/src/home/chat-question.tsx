import type { Session } from "@warpcore/contracts";
import { useState } from "react";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { QuestionCard } from "../chat/question-card";
import { sessionPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { meta } from "../shell/format";
import { navigate } from "../shell/navigation";
import { useHeld } from "../shell/held";

type Given = { choice: string } | { words: string };

/** A chat's question on Home, answered there: the chat goes on without being opened. */
export function ChatQuestion({ chat, project }: { chat: Session; project?: string }) {
  const { refreshSessions } = useConversation();
  const [problem, setProblem] = useState<string | null>(null);
  // Kept while the answer waits to go: the list may say the question is gone before this row does.
  const [question] = useState(chat.question);
  const { held, hold, undo } = useHeld<Given>(async (given) => {
    try {
      await api.answerQuestion(chat.id, { callId: question!.callId, ...given });
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");
      throw err;
    } finally {
      await refreshSessions().catch(() => undefined);
    }
  });
  if (!question) return null;
  const answer = (given: Given) => {
    setProblem(null);
    hold(given);
  };
  return (
    <div role="listitem" data-asking={chat.id} className="flex flex-col">
      <QuestionCard
        sessionId={chat.id}
        question={question}
        source={meta(project, chat.title?.trim() || UNTITLED_CHAT)}
        answer={held && ("choice" in held.value ? held.value.choice : held.value.words)}
        onChoose={(choice) => answer({ choice })}
        onSay={(words) => answer({ words })}
        onUndo={held?.sent ? undefined : undo}
        openLabel="Open chat"
        onOpen={() => navigate(sessionPath(chat.id))}
      />
      {problem && (
        <p role="alert" className="px-3 pb-2 ps-8 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}
