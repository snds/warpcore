import { lazy, Suspense, useMemo } from "react";
import { isLocalModel } from "@warpcore/contracts";
import { Canvases } from "../canvas/canvases";
import { useConversationPanel } from "../shell/list-panel";
import { TaskPane } from "../tasks/task-pane";
import { aliasLabel } from "./auto-alias";
import { useConversation } from "./conversation-state";
import { modelName, usd } from "./provenance";

/** A task in full (its trace, its diff) loads when one is opened, not with the app. */
const TaskDetail = lazy(() => import("../tasks/task-detail").then((m) => ({ default: m.TaskDetail })));

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 wrap-anywhere">{children}</dd>
    </>
  );
}

/**
 * What belongs to this conversation, and changes with it. Anything that needs attention comes first,
 * then what it's made, and the rest is here for when it's asked for. Tasks come first, since one can
 * be waiting on a person. Artifacts join in W5. An open canvas or task takes it over.
 */
export function ConversationPanel() {
  const { session, messages, canRetry } = useConversation();
  const { docId, taskId, setTaskId } = useConversationPanel();
  const lastReply = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant" && m.model), [messages]);
  const cost = useMemo(() => messages.reduce((sum, m) => sum + Number(m.costUsd ?? 0), 0), [messages]);

  if (!session) return <p className="p-3 text-sm text-muted-foreground">What a conversation makes will appear here.</p>;

  if (taskId)
    return (
      <Suspense fallback={null}>
        <TaskDetail key={taskId} taskId={taskId} onBack={() => setTaskId(null)} />
      </Suspense>
    );
  if (docId) return <Canvases sessionId={session.id} />;

  const local = lastReply?.model ? isLocalModel(lastReply.model) : null;
  const route = local === null ? null : local ? "Your desktop" : lastReply?.routing === "fallback" ? "Cloud, as a fallback" : "Cloud";

  return (
    <div className="flex flex-col text-sm">
      {(canRetry || local === false) && (
        <div className="flex flex-col gap-1 p-3 pb-0">
          {canRetry && <p className="text-destructive">The newest message has no reply.</p>}
          {local === false && lastReply?.model && <p>The last reply left your desktop, and came from {modelName(lastReply.model)}.</p>}
        </div>
      )}

      <TaskPane sessionId={session.id} />

      <Canvases sessionId={session.id} />

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t p-3">
        {lastReply?.alias && <Detail term="Alias">{aliasLabel(lastReply.alias)}</Detail>}
        {lastReply?.model && <Detail term="Model">{modelName(lastReply.model)}</Detail>}
        {route && <Detail term="Route">{route}</Detail>}
        {lastReply?.inputTokens != null && <Detail term="Context">{lastReply.inputTokens.toLocaleString()} tokens</Detail>}
        <Detail term="Cost">{usd(cost)}</Detail>
        {session.projectTag && <Detail term="Project">{session.projectTag}</Detail>}
        {session.partition === "work" && <Detail term="Work">Stays on your desktop</Detail>}
      </dl>
    </div>
  );
}
