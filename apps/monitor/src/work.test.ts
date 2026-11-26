import { describe, expect, it } from "vitest";
import { at, events, FAKE, message, task, trace } from "../fixtures/sessions";
import { APPROVAL_RECORD, clearFor, repoOf, workScope } from "./approval";
import { classify } from "./classify";
import { customerScrubber, holdsCustomerData } from "./customer";
import type { LedgerIssue } from "./ledger";
import { fileIssue, linearDraft } from "./linear";
import { fakeConversationReviewer, fakeIssueFiler, fakeReviewSender, forPartition, fromModel, sendReview } from "./reviewer";
import { crossPartition, velocityDropping, weekOf, weeklyReport, weeklyStats, weeksEnding } from "./weekly";
import { WallError } from "./types";

const clean = customerScrubber(["Acme Fabrics", "Globex"]);
const WORK_REPO = "git@github.com:CPES-SOFTWARE/plm-web.git";

describe("M4 approval record", () => {
  it("reads owner and name from every remote form", () => {
    expect(repoOf("https://github.com/CPES-SOFTWARE/plm.git")).toEqual({ owner: "CPES-SOFTWARE", name: "plm" });
    expect(repoOf(WORK_REPO)).toEqual({ owner: "CPES-SOFTWARE", name: "plm-web" });
    expect(repoOf("not a remote")).toBeNull();
  });

  it("matches repo rules exactly, and topic rules only by tag", () => {
    expect(workScope({ projectTag: null, repos: [WORK_REPO] })).toMatchObject({ review: "full", scope: "CPES-SOFTWARE GitHub org", account: APPROVAL_RECORD.account });
    expect(workScope({ projectTag: null, repos: ["https://github.com/someone/c8-plm"] })).toMatchObject({ review: "full", scope: "Old C8 and its design systems" });
    expect(workScope({ projectTag: "MCS", repos: [] })).toMatchObject({ review: "full", scope: "SaaS PLM" });
    expect(workScope({ projectTag: "c8-smb", repos: [] })).toMatchObject({ review: "full", scope: "SMB version of C8" });
    expect(workScope({ projectTag: null, repos: [], machine: "Work-MBP" })).toMatchObject({ review: "full", scope: "Repos on the Work MBP" });
  });

  it("gives everything else metadata only, and never guesses from a near miss", () => {
    expect(workScope({ projectTag: null, repos: [] })).toEqual({ review: "metadata", reason: "untagged" });
    expect(workScope({ projectTag: "saas plm planning", repos: [] })).toEqual({ review: "metadata", reason: "unapproved" });
    expect(workScope({ projectTag: null, repos: ["https://github.com/other-org/c8-plm-fork"] })).toEqual({ review: "metadata", reason: "unapproved" });
    // One unapproved repo in the session is enough to keep it to metadata.
    expect(workScope({ projectTag: null, repos: [WORK_REPO, "https://github.com/other-org/x"] })).toMatchObject({ review: "metadata" });
  });

  it("switches the whole work partition to metadata when revoked", () => {
    expect(workScope({ projectTag: "mcs", repos: [WORK_REPO] }, { ...APPROVAL_RECORD, revoked: true })).toEqual({ review: "metadata", reason: "revoked" });
  });
});

describe("M4 customer scrubbing", () => {
  it("takes out people, numbers, hosts and named customers, and says only what kind", () => {
    const text = `Ping jane.doe@acme-fabrics.com or call (415) 555-0134 about Acme Fabrics order on 10.2.3.4, card 4111 1111 1111 1111, ship to 42 Market Street. Globex too. ${FAKE.github}`;
    const out = clean(text);
    for (const leaked of ["jane.doe", "555-0134", "Acme Fabrics", "10.2.3.4", "4111", "42 Market", "Globex", FAKE.github]) expect(out).not.toContain(leaked);
    expect(out).toContain("[customer:email]");
    expect(out).toContain("[customer:term]");
    expect(out).toContain("[secret:github]");
    expect(holdsCustomerData(text, ["Globex"])).toBe(true);
    expect(holdsCustomerData("Run the tests again.")).toBe(false);
  });

  it("matches named terms as whole words only", () => {
    expect(clean("Globexian is a word; Globex is a customer.")).toBe("Globexian is a word; [customer:term] is a customer.");
  });
});

describe("M4 the wall, per session", () => {
  const approved = trace({ partition: "work", projectTag: "mcs", tasks: [task({ repoRemote: WORK_REPO })], events: events([message("That's not what I asked. Email jane@acme.com about Acme Fabrics.", { role: "user" })]) });
  const scope = workScope({ projectTag: approved.projectTag, repos: approved.tasks.flatMap((t) => (t.repoRemote ? [t.repoRemote] : [])) });

  it("refuses a work session with no clearance, or someone else's", () => {
    expect(() => classify(approved)).toThrow(WallError);
    expect(() => classify(approved, undefined, { clearance: clearFor({ ...approved, sessionId: "other" }, scope), clean })).toThrow(WallError);
  });

  it("refuses a cleared work session without the customer scrubber", () => {
    expect(() => classify(approved, undefined, { clearance: clearFor(approved, scope) })).toThrow(/customer data/);
  });

  it("reviews an approved session, with every quote scrubbed of customer data", () => {
    const found = classify(approved, undefined, { clearance: clearFor(approved, scope), clean });
    expect(found.map((f) => f.code)).toEqual(["CONV-001"]);
    expect(found[0]!.excerpt).toContain("[customer:email]");
    expect(JSON.stringify(found)).not.toMatch(/jane@|Acme Fabrics/);
  });

  it("won't clear an unapproved work session that was read in full", () => {
    const unapproved = { ...approved, projectTag: null, tasks: [task({ repoRemote: "https://github.com/other/x" })] };
    const its = workScope({ projectTag: null, repos: ["https://github.com/other/x"] });
    expect(() => clearFor(unapproved, its)).toThrow(WallError);
    expect(() => clearFor(unapproved, null)).toThrow(WallError);
  });

  it("classifies a metadata-only session on its facts, and quotes nothing", () => {
    const meta = trace({ partition: "work", projectTag: null, metadataOnly: true, tasks: [task({ state: "running", spentUsd: 2.5, spendCapUsd: 2, repoRemote: "https://github.com/other/x" })], events: events([message("", { role: "user" }), { kind: "task_failed", message: "" }]) });
    const clearance = clearFor(meta, workScope({ projectTag: null, repos: ["https://github.com/other/x"] }));
    const found = classify(meta, undefined, { clearance });
    expect(found.map((f) => f.code).sort()).toEqual(["BUG-001", "COST-001"]);
    expect(found.every((f) => f.excerpt === null)).toBe(true);
  });

  it("flags a work task that points at a personal repo, and not a personal name in work text", () => {
    const crossed = trace({ partition: "work", projectTag: "mcs", tasks: [task({ repoRemote: "https://github.com/snds/warpcore.git" })], events: events([message("Like in CPES-SOFTWARE/plm.")]) });
    const found = classify(crossed, undefined, { clearance: clearFor(crossed, workScope({ projectTag: "mcs", repos: [] })), clean });
    expect(found.map((f) => f.code)).toEqual(["BND-003"]);
    expect(found[0]!.summary).toBe("A work task points at a personal repo");
  });
});

describe("M4 conversation review, the local model's pass", () => {
  const turns = [
    { ref: "m:1", role: "user" as const, text: "Make the export faster.", at: at(0) },
    { ref: "m:2", role: "assistant" as const, text: "I rewrote the importer.", at: at(1) },
  ];

  it("keeps only CONV codes anchored to turns it was given, cleaned again", async () => {
    const reviewer = fakeConversationReviewer(() => [
      { code: "CONV-001", refs: ["m:1", "m:2", "m:99"], summary: "Asked about export, rewrote import for Acme Fabrics" },
      { code: "BND-001", refs: ["m:1"], summary: "Model can't raise a pause" },
      { code: "CONV-003", refs: ["m:404"], summary: "Invented turn" },
    ]);
    const found = fromModel("s1", turns, await reviewer.review(turns), clean);
    expect(reviewer.seen).toEqual([turns]);
    expect(found).toEqual([expect.objectContaining({ code: "CONV-001", severity: "next_review", refs: ["m:1", "m:2"], excerpt: null, firstAt: at(0), lastAt: at(1) })]);
    expect(found[0]!.summary).not.toContain("Acme");
  });
});

describe("M4 the Claude reviewer", () => {
  it("sends work reviews only to the approved account, and none once revoked", async () => {
    const right = fakeReviewSender();
    await sendReview(right, { kind: "session", partition: "work", text: "review" });
    expect(right.sent).toHaveLength(1);
    await expect(sendReview(fakeReviewSender("someone-else"), { kind: "session", partition: "work", text: "x" })).rejects.toThrow(WallError);
    await expect(sendReview(right, { kind: "weekly", partition: "work", text: "x" }, { ...APPROVAL_RECORD, revoked: true })).rejects.toThrow(/revoked/);
    // Personal reviews don't depend on the work approval.
    await sendReview(fakeReviewSender("someone-else"), { kind: "digest", partition: "personal", text: "x" });
  });
});

describe("M4 velocity and the weekly report", () => {
  const NOW = Date.parse("2026-11-07T16:00:00.000Z");
  const weeks = weeksEnding(new Date(NOW).toISOString(), 3);
  const done = (week: string, n: number) => Array.from({ length: n }, (_, i) => ({ sessionId: `s${week}${i}`, state: "done", createdAt: `${week}T10:00:00.000Z`, endedAt: `${week}T10:${String(20 + i).padStart(2, "0")}:00.000Z` }));

  it("starts weeks on Monday", () => {
    expect(weekOf("2026-11-07T16:00:00.000Z")).toBe("2026-11-02");
    expect(weekOf("2026-11-02T00:00:00.000Z")).toBe("2026-11-02");
    expect(weeks).toEqual(["2026-10-19", "2026-10-26", "2026-11-02"]);
  });

  it("counts finished tasks by the week they ended, and calls two drops in a row VEL-001", () => {
    const stats = weeklyStats({ weeks, tasks: [...done(weeks[0]!, 5), ...done(weeks[1]!, 3), ...done(weeks[2]!, 1)], sessions: [{ id: "a", activeAt: `${weeks[2]}T09:00:00.000Z` }], reworkSessionIds: [{ sessionId: "a", at: `${weeks[2]}T09:00:00.000Z` }] });
    expect(stats.map((s) => s.tasksDone)).toEqual([5, 3, 1]);
    expect(stats[0]!.medianTaskMinutes).toBe(22);
    expect(stats[2]).toMatchObject({ sessions: 1, reworkSessions: 1 });
    expect(velocityDropping(stats)).toBe(true);
    expect(velocityDropping(stats.slice(1))).toBe(false);
    expect(velocityDropping([{ ...stats[0]!, tasksDone: 0 }, stats[1]!, stats[2]!])).toBe(false);
  });

  const issue = (id: string, change: Partial<LedgerIssue>): LedgerIssue => ({ id, signature: id, code: "PATH-002", severity: "batch", category: "pathing", title: "Gate failing", excerpt: "secret quote", count: 2, sessions: 1, firstSeen: "2026-10-20T00:00:00.000Z", lastSeen: "2026-11-03T00:00:00.000Z", status: "open", notes: [], receipt: null, digestedCount: 0, linearId: null, ...change });

  it("lists open fixes oldest first with their age, this week's batch, and shared patterns, with no quotes", () => {
    const open = [issue("MON-0002", { firstSeen: "2026-11-01T00:00:00.000Z", severity: "next_review", code: "CONV-004", title: "Ignored instruction" }), issue("MON-0001", {})];
    const stats = weeklyStats({ weeks, tasks: done(weeks[0]!, 2), sessions: [], reworkSessionIds: [] });
    const report = weeklyReport({ partition: "personal", stats, open, crossPartition: ["PATH-002"], now: NOW });
    expect(report).toMatchObject({ week: "2026-11-02", openFixes: 2, velocityDropping: false });
    expect(report.text.indexOf("MON-0001")).toBeLessThan(report.text.indexOf("MON-0002"));
    expect(report.text).toContain("18 days");
    expect(report.text).toContain("## Batch this week (1)");
    expect(report.text).toContain("## In both partitions");
    expect(report.text).not.toContain("secret quote");
  });

  it("finds codes open in both ledgers, and nothing else", () => {
    expect(crossPartition([issue("MON-0001", {}), issue("MON-0003", { code: "BND-001" })], [issue("MON-0007", {}), issue("MON-0008", { code: "BND-001", status: "closed" })])).toEqual(["PATH-002"]);
  });
});

describe("M4 Linear, by partition", () => {
  it("files work findings in the employer lane, once per ledger ID", async () => {
    const draft = forPartition(linearDraft({ id: "MON-0010", code: "CONV-004", severity: "next_review", title: "Ignored instruction" }, { sessionIds: ["s1"], related: [], triageLink: "claude://claude.ai/new?q=x" }), "work");
    expect(draft.labels).toEqual(["agent-instructions", "monitor", "work"]);
    const filer = fakeIssueFiler();
    expect(await fileIssue(filer, "MON-0010", draft)).toEqual({ id: "FAKE-1", created: true });
    expect(await fileIssue(filer, "MON-0010", draft)).toEqual({ id: "FAKE-1", created: false });
  });
});
