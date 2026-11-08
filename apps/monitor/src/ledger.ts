import type { DigestItem } from "./digest";
import { RULE_BY_CODE } from "./rules";
import { type Category, type Finding, type RuleCode, type Severity, severityRank } from "./types";

/**
 * M2. "Continuity lives in the monitor's issue ledger: open issues, what we tried, what we decided.
 * Every digest references ledger IDs, so a recurring problem shows up as recurring, not as new."
 */

/** Findings from any number of sessions that are the same issue. */
export type Cluster = {
  signature: string;
  code: RuleCode;
  severity: Severity;
  category: Category;
  summary: string;
  excerpt: string | null;
  firstAt: string;
  lastAt: string;
  /** Every turn behind it, with its session. */
  links: { sessionId: string; taskId: string | null; ref: string }[];
};

/**
 * Groups findings into issues. Rules first: two findings are one issue when their normalized signatures
 * match. A local model can later merge near-misses and redraft the line through `Drafter`; until one is
 * connected, the rule's own words stand.
 */
export function cluster(findings: Finding[]): Cluster[] {
  const out = new Map<string, Cluster>();
  for (const f of findings) {
    const links = f.refs.map((ref) => ({ sessionId: f.sessionId, taskId: f.taskId, ref }));
    const seen = out.get(f.signature);
    if (!seen) {
      out.set(f.signature, { signature: f.signature, code: f.code, severity: f.severity, category: f.category, summary: f.summary, excerpt: f.excerpt, firstAt: f.firstAt, lastAt: f.lastAt, links });
      continue;
    }
    seen.links.push(...links.filter((l) => !seen.links.some((s) => s.ref === l.ref && s.sessionId === l.sessionId)));
    if (f.firstAt < seen.firstAt) seen.firstAt = f.firstAt;
    if (f.lastAt >= seen.lastAt) {
      seen.lastAt = f.lastAt;
      seen.summary = f.summary;
      seen.excerpt = f.excerpt ?? seen.excerpt;
    }
    if (severityRank(f.severity) < severityRank(seen.severity)) seen.severity = f.severity;
  }
  return [...out.values()];
}

/** Writes an issue's one line. The default is the rule's; a local model can be plugged in here (M2's "drafts a one-line description"). */
export type Drafter = (cluster: Cluster) => string;
export const ruleDrafter: Drafter = (c) => `${RULE_BY_CODE.get(c.code)?.title ?? c.code}: ${c.summary}`.slice(0, 140);

export type IssueStatus = "open" | "closed";

/** How a fix was confirmed. "Saying fixed isn't enough": a check passed, or Sean confirmed and an agent recorded it. */
export type Receipt = { kind: "check" | "confirmed"; by: string; at: string; detail: string };
export type Note = { at: string; by: string; text: string };

export type LedgerIssue = {
  /** `MON-0001`. Never reused. */
  id: string;
  signature: string;
  code: RuleCode;
  severity: Severity;
  category: Category;
  title: string;
  excerpt: string | null;
  count: number;
  sessions: number;
  firstSeen: string;
  lastSeen: string;
  status: IssueStatus;
  /** What we tried and what we decided. */
  notes: Note[];
  receipt: Receipt | null;
  /** The count the last digest showed, so the next one has only what's new or changed. */
  digestedCount: number;
  linearId: string | null;
};

export const ledgerId = (n: number) => `MON-${String(n).padStart(4, "0")}`;

/** A batch issue seen in this many sessions goes in the next review: "Repeated gate failures". */
export const ESCALATE_AT_SESSIONS = 3;

/**
 * Severity from the rule, raised when a batch issue keeps coming back. Never lowered by repetition:
 * an urgent rule stays urgent.
 */
export function severityFor(base: Severity, sessions: number): Severity {
  return base === "batch" && sessions >= ESCALATE_AT_SESSIONS ? "next_review" : base;
}

/**
 * What a cluster does to the ledger, given what's there. `added` counts only turns the ledger hadn't
 * linked yet, so reading the same session twice changes nothing.
 */
export function mergeIssue(
  existing: LedgerIssue | null,
  cluster: Cluster,
  added: { links: number; sessions: number },
  draft: Drafter,
  make: () => string,
  now: string,
): { issue: LedgerIssue; change: "new" | "changed" | "reopened" | "none" } {
  if (!existing) {
    const sessions = added.sessions;
    return {
      issue: {
        id: make(),
        signature: cluster.signature,
        code: cluster.code,
        severity: severityFor(cluster.severity, sessions),
        category: cluster.category,
        title: draft(cluster),
        excerpt: cluster.excerpt,
        count: added.links,
        sessions,
        firstSeen: cluster.firstAt,
        lastSeen: cluster.lastAt,
        status: "open",
        notes: [],
        receipt: null,
        digestedCount: 0,
        linearId: null,
      },
      change: "new",
    };
  }
  if (added.links === 0) return { issue: existing, change: "none" };
  const sessions = existing.sessions + added.sessions;
  const reopened = existing.status === "closed";
  return {
    issue: {
      ...existing,
      severity: severityFor(severityRank(cluster.severity) < severityRank(existing.severity) ? cluster.severity : existing.severity, sessions),
      title: draft(cluster),
      excerpt: cluster.excerpt ?? existing.excerpt,
      count: existing.count + added.links,
      sessions,
      lastSeen: cluster.lastAt > existing.lastSeen ? cluster.lastAt : existing.lastSeen,
      status: "open",
      receipt: reopened ? null : existing.receipt,
      notes: reopened ? [...existing.notes, { at: now, by: "monitor", text: "Seen again after it closed." }] : existing.notes,
    },
    change: reopened ? "reopened" : "changed",
  };
}

export class ReceiptRequired extends Error {
  override name = "ReceiptRequired";
}

/** Closes an issue. Only a receipt closes one: an agent saying "fixed" isn't enough. */
export function closeIssue(issue: LedgerIssue, receipt: Receipt | null | undefined): LedgerIssue {
  if (!receipt || !receipt.detail.trim() || !receipt.by.trim()) throw new ReceiptRequired("A fix closes on a passing check, or on Sean's confirmation recorded as a receipt.");
  return { ...issue, status: "closed", receipt, notes: [...issue.notes, { at: receipt.at, by: receipt.by, text: `Closed: ${receipt.kind === "check" ? "check passed" : "confirmed"}. ${receipt.detail}` }] };
}

/** Open issues with something the last digest didn't show. */
export function digestItemsFrom(issues: LedgerIssue[]): DigestItem[] {
  return issues
    .filter((i) => i.status === "open" && i.count > i.digestedCount)
    .map((i) => ({ id: i.id, code: i.code, severity: i.severity, summary: i.title, count: i.count, sessions: i.sessions, firstSeen: i.firstSeen, lastSeen: i.lastSeen, excerpt: i.excerpt, change: i.digestedCount === 0 ? "new" : "changed" }));
}
