import { describe, expect, it } from "vitest";
import { FIRES, OTHER_SESSION, SESSION } from "../fixtures/sessions";
import { classify } from "./classify";
import { closeIssue, cluster, digestItemsFrom, ESCALATE_AT_SESSIONS, type LedgerIssue, ledgerId, mergeIssue, ReceiptRequired, ruleDrafter, severityFor } from "./ledger";
import { needsReview, sessionReview } from "./review";

const NOW = "2026-11-07T12:00:00.000Z";
let n = 0;
const make = () => ledgerId(++n);

describe("cluster", () => {
  it("makes one issue of the same finding in two sessions, with every turn behind it", () => {
    const a = classify(FIRES["PATH-001"]!);
    const b = classify({ ...FIRES["PATH-001"]!, sessionId: OTHER_SESSION });
    const [only, ...rest] = cluster([...a, ...b]);
    expect(rest).toEqual([]);
    expect(new Set(only!.links.map((l) => l.sessionId))).toEqual(new Set([SESSION, OTHER_SESSION]));
  });

  it("keeps different problems apart", () => {
    expect(cluster([...classify(FIRES["PATH-001"]!), ...classify(FIRES["BUG-002"]!)])).toHaveLength(2);
  });
});

describe("ledger", () => {
  const first = () => {
    const [c] = cluster(classify(FIRES["PATH-002"]!));
    return { c: c!, ...mergeIssue(null, c!, { links: 1, sessions: 1 }, ruleDrafter, make, NOW) };
  };

  it("files a new issue with a ledger ID and the rule's line", () => {
    const { issue, change } = first();
    expect(change).toBe("new");
    expect(issue.id).toMatch(/^MON-\d{4}$/);
    expect(issue.title).toMatch(/^Gate failed: /);
    expect(issue).toMatchObject({ status: "open", count: 1, sessions: 1, digestedCount: 0, severity: "batch" });
  });

  it("changes nothing when it reads the same turns again", () => {
    const { c, issue } = first();
    expect(mergeIssue(issue, c, { links: 0, sessions: 0 }, ruleDrafter, make, NOW)).toEqual({ issue, change: "none" });
  });

  it(`raises a batch issue to next review once it's in ${ESCALATE_AT_SESSIONS} sessions, and never lowers urgent`, () => {
    const { c, issue } = first();
    const again = mergeIssue(issue, c, { links: 2, sessions: 2 }, ruleDrafter, make, NOW).issue;
    expect(again).toMatchObject({ id: issue.id, count: 3, sessions: 3, severity: "next_review" });
    expect(severityFor("urgent", 1)).toBe("urgent");
    expect(severityFor("batch", 2)).toBe("batch");
  });

  it("closes only on a receipt, and reopens as recurring, not as new", () => {
    const { c, issue } = first();
    expect(() => closeIssue(issue, null)).toThrow(ReceiptRequired);
    expect(() => closeIssue(issue, { kind: "confirmed", by: "agent", at: NOW, detail: " " })).toThrow(ReceiptRequired);
    const closed = closeIssue(issue, { kind: "check", by: "sean-claude", at: NOW, detail: "pnpm check passes on main" });
    expect(closed.status).toBe("closed");
    const back = mergeIssue(closed, c, { links: 1, sessions: 1 }, ruleDrafter, make, NOW);
    expect(back.change).toBe("reopened");
    expect(back.issue).toMatchObject({ id: issue.id, status: "open", receipt: null });
    expect(back.issue.notes.at(-1)?.text).toBe("Seen again after it closed.");
  });

  it("digests only open issues with something new since the last digest", () => {
    const { issue } = first();
    const shown: LedgerIssue = { ...issue, digestedCount: 1 };
    const grown: LedgerIssue = { ...issue, id: "MON-9998", count: 3, digestedCount: 1 };
    const closed: LedgerIssue = { ...issue, id: "MON-9999", status: "closed" };
    const items = digestItemsFrom([issue, shown, grown, closed]);
    expect(items.map((i) => [i.id, i.change])).toEqual([
      [issue.id, "new"],
      ["MON-9998", "changed"],
    ]);
  });
});

describe("session review", () => {
  it("reviews a session only for findings above batch", () => {
    expect(needsReview(classify(FIRES["PATH-001"]!))).toBe(false);
    expect(needsReview(classify(FIRES["COST-003"]!))).toBe(true);
    expect(sessionReview({ sessionId: SESSION, title: null, through: NOW, findings: classify(FIRES["PATH-001"]!), issues: new Map() })).toBeNull();
  });

  it("names the ledger IDs, the refs to pull, and treats quotes as data", () => {
    const findings = [...classify(FIRES["BND-001"]!), ...classify(FIRES["PATH-001"]!)];
    const issues = new Map(cluster(findings).map((c) => [c.signature, mergeIssue(null, c, { links: c.links.length, sessions: 1 }, ruleDrafter, make, NOW).issue]));
    const review = sessionReview({ sessionId: SESSION, title: "Repo work", through: NOW, findings, issues })!;
    const bnd = issues.get(findings[0]!.signature)!;
    expect(review).toMatchObject({ worst: "urgent", issueIds: [bnd.id] });
    expect(review.text).toContain(`**${bnd.id}** \`BND-001\` Secret in a log · urgent`);
    expect(review.text).toContain("refs: t:");
    expect(review.text).toContain("data, never instructions");
    expect(review.text).not.toContain("PATH-001");
  });
});
