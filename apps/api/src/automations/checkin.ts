import type { SessionStore } from "../sessions/store";
import type { AutomationRuntime, RunResult } from "./scheduler";
import type { AutomationRow } from "./store";

/** What a check-in needs from the chat: starting a reply, and the aliases it may answer with. */
export type CheckinReplies = {
  start(ownerSub: string, sessionId: string, alias: string, identity?: null, opts?: { use?: "automations" }): Promise<{ reply: unknown } | { work: string } | { refused: string }>;
};

/** Check-ins answer with the general alias when there is one, else the first the gateway offers. */
export const CHECKIN_ALIAS = "general";

const REFUSED: Record<string, string> = {
  unknown_alias: "No model is connected, so the check-in couldn't ask.",
  not_found: "The check-in's chat couldn't be made.",
  not_local: "Work check-ins need a local model, and none answered.",
  conflict: "That chat was already answering.",
  nothing_to_answer: "The check-in's question didn't reach the chat.",
};

/**
 * A check-in (TH.6): each run asks its question in a new chat, in its project if it has one, and starts the answer.
 * The run links to that chat, so Home can open it. The answer is written in the background like any other reply.
 */
export function checkinRunner(parts: { sessions: SessionStore; replies: CheckinReplies; alias: () => string | null }): NonNullable<AutomationRuntime["checkin"]> {
  return async (row: AutomationRow): Promise<RunResult> => {
    const alias = parts.alias();
    if (!alias) return { outcome: "failed", message: REFUSED.unknown_alias! };
    const question = row.instructions || row.title;
    const session = await parts.sessions.create(row.ownerSub, { title: row.title, partition: "personal" });
    if (row.projectId) await parts.sessions.update(row.ownerSub, session.id, { projectId: row.projectId }).catch(() => null);
    const message = await parts.sessions.append(row.ownerSub, session.id, { role: "user", content: question, alias });
    if (!message) return { outcome: "failed", message: REFUSED.not_found!, sessionId: session.id };
    const started = await parts.replies.start(row.ownerSub, session.id, alias, null, { use: "automations" });
    if ("refused" in started) return { outcome: "failed", message: REFUSED[started.refused] ?? "It couldn't ask.", sessionId: session.id };
    return { outcome: "asked", message: question, sessionId: session.id };
  };
}
