import { APPROVAL_RECORD, type ApprovalRecord } from "./approval";
import type { IssueFiler, LinearDraft } from "./linear";
import { normalize } from "./scrub";
import { type Finding, type Partition, type RuleCode, WallError } from "./types";

/**
 * M4's connections. Each is an interface with a fake, so everything around it runs and is tested before
 * Sean connects the real one. None of these run a model here; the real ones do, on Sean's say-so.
 */

/** What goes to a Claude review session: a session review, a daily digest or a weekly report. */
export type ReviewPacket = { kind: "session" | "digest" | "weekly"; partition: Partition; text: string };

/**
 * The Claude reviewer. "Work reviews use whichever account and location Centric's approval covers"
 * (dec-01: Sean's personal Claude account), so a sender says which account it sends as.
 */
export type ReviewSender = { account: string; send(packet: ReviewPacket): Promise<{ ref: string }> };

/** Sends, after checking a work packet goes to the approved account. */
export async function sendReview(sender: ReviewSender, packet: ReviewPacket, record: ApprovalRecord = APPROVAL_RECORD): Promise<{ ref: string }> {
  if (packet.partition === "work") {
    if (record.revoked) throw new WallError("The work approval is revoked, so work reviews stop.");
    if (sender.account !== record.account) throw new WallError("Work reviews go only to the account the approval names.");
  }
  return sender.send(packet);
}

/** One turn as the local model reads it. Already scrubbed: secrets always, and customer data for work. */
export type ReviewTurn = { ref: string; role: "user" | "assistant" | "tool"; text: string; at: string };

/** One structured finding from the local model's pass, "anchored to specific turns". */
export type ModelFinding = { code: RuleCode; refs: string[]; summary: string };

/** The plan's first pass: "A local model reads full transcripts on your hardware and writes structured findings." */
export type ConversationReviewer = { review(turns: ReviewTurn[]): Promise<ModelFinding[]> };

const CONV_SEVERITY: Partial<Record<RuleCode, Finding["severity"]>> = { "CONV-001": "next_review", "CONV-004": "next_review" };

/**
 * The model's findings as the ledger's. Only CONV codes, and only refs that are turns it was given:
 * a model can't invent a turn, raise a pause, or quote anything. Its summary is a line, cleaned again.
 */
export function fromModel(sessionId: string, turns: ReviewTurn[], found: ModelFinding[], clean: (text: string) => string): Finding[] {
  const known = new Map(turns.map((t) => [t.ref, t.at]));
  return found.flatMap((f) => {
    if (!/^CONV-\d{3}$/.test(f.code)) return [];
    const refs = f.refs.filter((r) => known.has(r));
    if (!refs.length) return [];
    const times = refs.map((r) => known.get(r)!).sort();
    const summary = clean(f.summary).replace(/\s+/g, " ").trim().slice(0, 140) || f.code;
    return [{ code: f.code, severity: CONV_SEVERITY[f.code] ?? "batch", category: "conversation", sessionId, taskId: null, refs, signature: `${f.code}:${normalize(summary)}`, summary, excerpt: null, firstAt: times[0]!, lastAt: times.at(-1)!, count: 1 }];
  });
}

/** Linear filing for work findings: "Work-partition findings file in the employer lane, not in SEA." */
export function forPartition(draft: LinearDraft, partition: Partition): LinearDraft {
  if (partition === "personal") return draft;
  return { ...draft, labels: draft.labels.map((l) => (l === "personal" ? "work" : l)) };
}

// Fakes, for tests and for running before the real connections exist.

export function fakeReviewSender(account = APPROVAL_RECORD.account): ReviewSender & { sent: ReviewPacket[] } {
  const sent: ReviewPacket[] = [];
  return { account, sent, send: async (packet) => (sent.push(packet), { ref: `fake-review-${sent.length}` }) };
}

export function fakeConversationReviewer(answer: (turns: ReviewTurn[]) => ModelFinding[] = () => []): ConversationReviewer & { seen: ReviewTurn[][] } {
  const seen: ReviewTurn[][] = [];
  return { seen, review: async (turns) => (seen.push(turns), answer(turns)) };
}

export function fakeIssueFiler(): IssueFiler & { issues: Map<string, LinearDraft> } {
  const issues = new Map<string, LinearDraft>();
  return {
    issues,
    findByText: async (text) => {
      for (const [id, draft] of issues) if (draft.description.includes(text)) return { id };
      return null;
    },
    create: async (draft) => {
      const id = `FAKE-${issues.size + 1}`;
      issues.set(id, draft);
      return { id };
    },
    update: async (id, draft) => void issues.set(id, draft),
  };
}
