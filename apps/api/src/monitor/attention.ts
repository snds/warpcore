import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { MonitorAttention, MonitorFlag } from "@warpcore/contracts";
import { deepLinks, type LedgerIssue, triagePrompt } from "@warpcore/monitor";
import type { Db } from "../db/client";
import { sessions, tasks } from "../db/schema";
import { ledgerNumber, toIssue } from "./ledger";
import { monitorIssues, monitorWorkIssues } from "./schema";

/** Where the fetch tool reads an issue and its turns. Work issues (`WRK-`) live under `/work`. */
export const issueUrl = (appUrl: string, id: string) => `${appUrl.replace(/\/$/, "")}/api/monitor/${id.startsWith("WRK-") ? "work/" : ""}issues/${id}`;

/** An issue's triage prompt and links. IDs and a fetch link only: no session text. */
export function triageFor(issue: LedgerIssue, first: { sessionId: string; taskId: string | null } | undefined, appUrl: string) {
  const prompt = triagePrompt({ issue, sessionId: first?.sessionId ?? null, taskId: first?.taskId ?? null, paused: null, fetchUrl: issueUrl(appUrl, issue.id) });
  return { prompt, links: deepLinks(prompt) };
}

// The work store's issues table has the personal one's columns; see `issueColumns`.
const tables = { personal: { table: monitorIssues, prefix: "MON" }, work: { table: monitorWorkIssues as unknown as typeof monitorIssues, prefix: "WRK" } } as const;

/**
 * w6-03: what the banner shows. Tasks the monitor is holding, and open issues above batch with their
 * triage sessions. Batch issues wait for the weekly report, so they never raise the banner.
 */
export async function attention(db: Db, ownerSub: string, appUrl: string, withWork = false): Promise<MonitorAttention> {
  const held = await db
    .select({ id: tasks.id, sessionId: tasks.sessionId, waiting: tasks.waiting })
    .from(tasks)
    .innerJoin(sessions, eq(sessions.id, tasks.sessionId))
    .where(and(eq(tasks.ownerSub, ownerSub), eq(tasks.state, "needs_you"), withWork ? undefined : eq(sessions.partition, "personal"), sql`${tasks.waiting}->>'kind' = 'monitor'`))
    .orderBy(desc(tasks.updatedAt));
  const paused = held.flatMap(({ id, sessionId, waiting }) =>
    // Held tasks always have their chat here: the join above keeps only those (partition lives on the chat).
    waiting?.kind === "monitor" && sessionId ? [{ taskId: id, sessionId, issueId: waiting.issueId, code: waiting.code, title: waiting.title, triage: waiting.triage, resumable: waiting.held !== null }] : [],
  );

  const flagged: MonitorFlag[] = [];
  for (const partition of withWork ? (["personal", "work"] as const) : (["personal"] as const)) {
    const { table, prefix } = tables[partition];
    const open = await db
      .select()
      .from(table)
      .where(and(eq(table.ownerSub, ownerSub), eq(table.partition, partition), eq(table.status, "open"), inArray(table.severity, ["urgent", "next_review"])))
      .orderBy(desc(table.lastSeen))
      .limit(50);
    for (const row of open) {
      // Titles and codes only: a work issue's quote stays sealed in the work store.
      const issue = toIssue(row, prefix, () => null);
      flagged.push({
        issueId: issue.id,
        code: issue.code,
        title: issue.title,
        severity: issue.severity === "urgent" ? "urgent" : "next_review",
        sessions: issue.sessions,
        lastSeen: issue.lastSeen,
        triage: triageFor(issue, undefined, appUrl).links.chat,
        triageOpenedAt: row.triageOpenedAt?.toISOString() ?? null,
      });
    }
  }
  // Urgent first, then the newest.
  flagged.sort((a, b) => (a.severity === b.severity ? b.lastSeen.localeCompare(a.lastSeen) : a.severity === "urgent" ? -1 : 1));
  return { paused, flagged };
}

/** Sean opened the issue's triage session. The first time counts; later opens keep it. */
export async function markTriageOpened(db: Db, ownerSub: string, id: string, at: Date, withWork = false): Promise<boolean> {
  const partition = id.startsWith("WRK-") ? "work" : "personal";
  if (partition === "work" && !withWork) return false;
  const { table, prefix } = tables[partition];
  const n = ledgerNumber(id, prefix);
  if (n === null) return false;
  const [row] = await db
    .update(table)
    .set({ triageOpenedAt: sql`coalesce(${table.triageOpenedAt}, ${at.toISOString()}::timestamptz)` })
    .where(and(eq(table.ownerSub, ownerSub), eq(table.partition, partition), eq(table.number, n)))
    .returning({ id: table.id });
  return Boolean(row);
}
