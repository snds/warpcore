import { z } from "zod";

/** A task the session monitor paused, waiting on Sean. */
export const MonitorPaused = z.object({
  taskId: z.string().uuid(),
  sessionId: z.string().uuid(),
  issueId: z.string(),
  code: z.string(),
  title: z.string(),
  triage: z.string(),
  resumable: z.boolean(),
});
export type MonitorPaused = z.infer<typeof MonitorPaused>;

/** An open issue worth a look before the weekly report: urgent, or for the next review. */
export const MonitorFlag = z.object({
  issueId: z.string(),
  code: z.string(),
  title: z.string(),
  severity: z.enum(["urgent", "next_review"]),
  sessions: z.number().int().nonnegative(),
  lastSeen: z.string().datetime(),
  /** Its triage session: a Claude Desktop link with the prompt filled in, never sent. */
  triage: z.string(),
  /** When Sean opened that triage session. Null while it's only offered. */
  triageOpenedAt: z.string().datetime().nullable(),
});
export type MonitorFlag = z.infer<typeof MonitorFlag>;

/** GET /api/monitor/attention: what the banner shows. Empty means no banner. */
export const MonitorAttention = z.object({
  paused: z.array(MonitorPaused),
  flagged: z.array(MonitorFlag),
});
export type MonitorAttention = z.infer<typeof MonitorAttention>;
