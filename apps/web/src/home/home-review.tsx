import { useCallback } from "react";
import { FileLayer } from "../chat/context-panel/file-layer";
import { OwnWork, useThreadHead } from "../chat/context-panel/thread-pane";
import { ThreadProvider, useConversation } from "../chat/conversation-state";
import { homeReviewPath, projectPath, sessionPath, type Beside } from "../chat/route";
import { stepOut } from "../shell/navigation";
import { useProjectNames } from "../shell/projects";

/**
 * Changes to check, large over Home with their chat beside them (navigation canvas, Home's review in the large view;
 * Sean, 2027-01-02). The X, Escape and Back return to Home, which stays as it was left.
 */
export function HomeReview({ thread, beside }: { thread: string; beside: Beside }) {
  const at = useCallback((file: Beside) => homeReviewPath(thread, file), [thread]);
  return (
    <ThreadProvider key={thread} id={thread}>
      <OwnWork id={thread} at={at} over>
        <Layer id={thread} beside={beside} />
      </OwnWork>
    </ThreadProvider>
  );
}

function Layer({ id, beside }: { id: string; beside: Beside }) {
  const { sessions } = useConversation();
  const { title, more, layers } = useThreadHead(id);
  const names = useProjectNames();
  // The project's own chat is the project, so its name is there already.
  const chat = sessions.find((it) => it.id === id && it.kind !== "project_chat");
  const name = chat?.projectId ? names.get(chat.projectId) : undefined;
  const own = sessions.find((it) => it.kind === "project_chat" && it.projectId === chat?.projectId);
  const project = chat?.projectId && name ? { name, href: own ? sessionPath(own.id, null, id) : projectPath(chat.projectId) } : undefined;
  return (
    <>
      <FileLayer id={id} beside={beside} title={title} project={project} menu={more} onClose={() => stepOut("/")} />
      {layers}
    </>
  );
}
