import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { MonitorAttention, MonitorFlag } from "@warpcore/contracts";
import { deepLinks, type LedgerIssue, triagePrompt } from "@warpcore/monitor";
import type { Db } from "../db/client";
import { sessions, tasks } from "../db/schema";
import { ledgerNumber, toIssue } from "./ledger";
import { monitorIssues } from "./schema";

/** An issue's triage prompt and links. IDs and a fetch link only: no session text. */
export function triageFor(issue: LedgerIssue, first: { sessionId: string; taskId: string | null } | undefined, appUrl: string) {
  const prompt = triagePrompt({ issue, sessionId: first?.sessionId ?? null, taskId: first?.taskId ?? null, paused: null, fetchUrl: `${appUrl.replace(/\/$/, "")}/api/monitor/issues/${issue.id}` });
  return { prompt, links: deepLinks(prompt) };
}

/**
 * w6-03: what the banner shows. Tasks the monitor is holding, and open issues above batch with their
 * triage sessions. Batch issues wait for the weekly report, so they never raise the banner.
 */
export async function attention(db: Db, ownerSub: string, appUrl: string): Promise<MonitorAttention> {
  const held = await db
    .select({ id: tasks.id, sessionId: tasks.sessionId, waiting: tasks.waiting })
    .from(tasks)
    .innerJoin(sessions, eq(sessions.id, tasks.sessionId))
    .where(and(eq(tasks.ownerSub, ownerSub), eq(tasks.state, "needs_you"), eq(sessions.partition, "personal"), sql`${tasks.waiting}->>'kind' = 'monitor'`))
    .orderBy(desc(tasks.updatedAt));
  const paused = held.flatMap(({ id, sessionId, waiting }) =>
    waiting?.kind === "monitor" ? [{ taskId: id, sessionId, issueId: waiting.issueId, code: waiting.code, title: waiting.title, triage: waiting.triage, resumable: waiting.held !== null }] : [],
  );

  const open = await db
    .select()
    .from(monitorIssues)
    .where(and(eq(monitorIssues.ownerSub, ownerSub), eq(monitorIssues.partition, "personal"), eq(monitorIssues.status, "open"), inArray(monitorIssues.severity, ["urgent", "next_review"])))
    .orderBy(desc(monitorIssues.lastSeen))
    .limit(50);
  const flagged: MonitorFlag[] = open.map((row) => {
    const issue = toIssue(row);
    return {
      issueId: issue.id,
      code: issue.code,
      title: issue.title,
      severity: issue.severity === "urgent" ? "urgent" : "next_review",
      sessions: issue.sessions,
      lastSeen: issue.lastSeen,
      triage: triageFor(issue, undefined, appUrl).links.chat,
      triageOpenedAt: row.triageOpenedAt?.toISOString() ?? null,
    };
  });
  // Urgent first, then the newest.
  flagged.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "urgent" ? -1 : 1));
  return { paused, flagged };
}

/** Sean opened the issue's triage session. The first time counts; later opens keep it. */
export async function markTriageOpened(db: Db, ownerSub: string, id: string, at: Date): Promise<boolean> {
  const n = ledgerNumber(id);
  if (n === null) return false;
  const [row] = await db
    .update(monitorIssues)
    .set({ triageOpenedAt: sql`coalesce(${monitorIssues.triageOpenedAt}, ${at.toISOString()}::timestamptz)` })
    .where(and(eq(monitorIssues.ownerSub, ownerSub), eq(monitorIssues.partition, "personal"), eq(monitorIssues.number, n)))
    .returning({ id: monitorIssues.id });
  return Boolean(row);
}
