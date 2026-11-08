import type { LedgerIssue } from "./ledger";
import { RULE_BY_CODE } from "./rules";
import type { Severity } from "./types";

/**
 * Notifications. "The notifier groups items by session, and sends at most one notification per session
 * per 15 minutes, except urgent items." What leaves the server is a summary and IDs, never session text.
 */
export const NOTIFY_WINDOW_MS = 15 * 60_000;

export type Notice = {
  /** Groups a session's notices, and replaces the last one on the phone. */
  group: string;
  severity: Severity;
  title: string;
  body: string;
  /** Where tapping it goes. */
  url: string;
};

export function createThrottle(windowMs = NOTIFY_WINDOW_MS) {
  const last = new Map<string, number>();
  return {
    /** True if a notice for this group may go now. Urgent always may. */
    allow(group: string, severity: Severity, now: number): boolean {
      if (severity !== "urgent") {
        const at = last.get(group);
        if (at !== undefined && now - at < windowMs) return false;
      }
      last.set(group, now);
      return true;
    },
  };
}

/** One notice for a session's new issues: the worst first, the rest counted. */
export function noticeFor(group: string, issues: Pick<LedgerIssue, "id" | "code" | "severity" | "title">[], url: string): Notice | null {
  const sorted = [...issues].sort((a, b) => ["urgent", "next_review", "batch"].indexOf(a.severity) - ["urgent", "next_review", "batch"].indexOf(b.severity));
  const top = sorted[0];
  if (!top) return null;
  const more = sorted.length - 1;
  return {
    group,
    severity: top.severity,
    title: `${top.severity === "urgent" ? "Paused · " : ""}${RULE_BY_CODE.get(top.code)?.title ?? top.code}`,
    body: `${top.id} · ${top.title}${more ? ` · +${more} more` : ""}`.slice(0, 240),
    url,
  };
}

/** The body Home Assistant's notify service takes, through an automation's webhook trigger. */
export function homeAssistantPayload(notice: Notice) {
  return {
    title: notice.title,
    message: notice.body,
    data: { url: notice.url, clickAction: notice.url, group: "warpcore-monitor", tag: notice.group, ...(notice.severity === "urgent" ? { push: { "interruption-level": "time-sensitive" }, priority: "high" } : {}) },
  };
}
