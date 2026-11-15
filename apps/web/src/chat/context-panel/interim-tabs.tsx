import { useMemo } from "react";
import { isLocalModel } from "@warpcore/contracts";
import { Canvases } from "../../canvas/canvases";
import { aliasLabel } from "../auto-alias";
import { useConversation } from "../conversation-state";
import { modelName, usd } from "../provenance";

/**
 * The Artifacts and Envs tabs until slice B4 rebuilds them (Warpcore U-09): today's canvases and
 * notes, and today's details of the chat, so nothing the panel showed before is lost meanwhile.
 */

/** Artifacts, for now: this chat's canvases and notes, with New canvas and New note. A doc opens in place. */
export function ArtifactsTab({ sessionId }: { sessionId: string }) {
  return (
    <div data-tab="artifacts" className="flex flex-col">
      <Canvases sessionId={sessionId} />
    </div>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 wrap-anywhere">{children}</dd>
    </>
  );
}

/** Envs, for now: where the last reply came from and what this chat has cost, as the panel always said. */
export function EnvsTab() {
  const { session, messages, canRetry } = useConversation();
  const lastReply = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant" && m.model), [messages]);
  const cost = useMemo(() => messages.reduce((sum, m) => sum + Number(m.costUsd ?? 0), 0), [messages]);
  const local = lastReply?.model ? isLocalModel(lastReply.model) : null;
  const route = local === null ? null : local ? "Your desktop" : lastReply?.routing === "fallback" ? "Cloud, as a fallback" : "Cloud";

  return (
    <div data-tab="envs" className="flex flex-col gap-3 type-body">
      {canRetry && <p className="text-destructive">The newest message has no reply.</p>}
      {local === false && lastReply?.model && <p>The last reply left your desktop, and came from {modelName(lastReply.model)}.</p>}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        {lastReply?.alias && <Detail term="Alias">{aliasLabel(lastReply.alias)}</Detail>}
        {lastReply?.model && <Detail term="Model">{modelName(lastReply.model)}</Detail>}
        {route && <Detail term="Route">{route}</Detail>}
        {lastReply?.inputTokens != null && <Detail term="Context">{lastReply.inputTokens.toLocaleString()} tokens</Detail>}
        <Detail term="Cost">{usd(cost)}</Detail>
        {session?.projectTag && <Detail term="Project">{session.projectTag}</Detail>}
        {session?.partition === "work" && <Detail term="Work">Stays on your desktop</Detail>}
      </dl>
    </div>
  );
}
