import { useMemo } from "react";
import { isLocalModel } from "@warpcore/contracts";
import { aliasLabel } from "./auto-alias";
import { useConversation } from "./conversation-state";
import { modelName, usd } from "./provenance";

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
 * and the rest is here for when it's asked for. Canvases, artifacts, files, notes and tasks join in
 * W2, W4 and W5, each with a required conversation.
 */
export function ConversationPanel() {
  const { session, messages, canRetry } = useConversation();
  const lastReply = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant" && m.model), [messages]);
  const cost = useMemo(() => messages.reduce((sum, m) => sum + Number(m.costUsd ?? 0), 0), [messages]);

  if (!session) return <p className="p-3 text-sm text-muted-foreground">What a conversation makes will appear here.</p>;

  const local = lastReply?.model ? isLocalModel(lastReply.model) : null;
  const route = local === null ? null : local ? "Your desktop" : lastReply?.routing === "fallback" ? "Cloud, as a fallback" : "Cloud";

  return (
    <div className="flex flex-col gap-4 p-3 text-sm">
      {(canRetry || local === false) && (
        <div className="flex flex-col gap-1">
          {canRetry && <p className="text-destructive">The newest message has no reply.</p>}
          {local === false && lastReply?.model && <p>The last reply left your desktop, and came from {modelName(lastReply.model)}.</p>}
        </div>
      )}

      <p className="text-muted-foreground">Canvases, artifacts, files and notes from this conversation will appear here.</p>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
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
