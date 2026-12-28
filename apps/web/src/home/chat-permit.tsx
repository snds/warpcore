import type { Session } from "@warpcore/contracts";
import { AskRow } from "@unicron/ui";
import { useState } from "react";
import { ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { ALLOW_ONCE, ALWAYS, NOT_NOW, pressAsk } from "../chat/project-ask";
import { sessionPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { meta } from "../shell/format";
import { useHeld } from "../shell/held";
import { navigate } from "../shell/navigation";

/** What a chat would ask another project, let through or not from Home. */
export function ChatPermit({ chat, project }: { chat: Session; project?: string }) {
  const { refreshSessions } = useConversation();
  const [problem, setProblem] = useState<string | null>(null);
  // Kept while the press waits to go: the list may say it's gone before this row does.
  const [permit] = useState(chat.permit);
  const { held, hold, undo } = useHeld<string>(async (label) => {
    try {
      await (label === NOT_NOW ? pressAsk(permit!.askId, "decline") : pressAsk(permit!.askId, "allow", label === ALWAYS ? { always: true } : {}));
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");
      throw err;
    } finally {
      await refreshSessions().catch(() => undefined);
    }
  });
  if (!permit) return null;
  return (
    <div role="listitem" data-asking={chat.id} className="flex flex-col">
      <AskRow
        question={
          <>
            {`Ask ${permit.project}?`}
            <span className="line-clamp-3 type-ui wrap-anywhere text-text-secondary">{permit.words}</span>
          </>
        }
        source={meta(project, chat.title?.trim() || UNTITLED_CHAT)}
        choices={[{ label: ALLOW_ONCE, recommended: true }, { label: ALWAYS }, { label: NOT_NOW }]}
        answer={held?.value ?? null}
        onChoose={(label) => {
          setProblem(null);
          hold(label);
        }}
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
