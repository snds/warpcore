import { describe, expect, it } from "vitest";
import { FIRES, OTHER_SESSION } from "../fixtures/sessions";
import { classify } from "./classify";
import { type DigestItem, DIGEST_CAP_CHARS, itemsFromFindings, renderDigest, signatureId } from "./digest";

const item = (n: number, change: Partial<DigestItem> = {}): DigestItem => ({
  id: `MON-${String(n).padStart(4, "0")}`,
  code: "PATH-001",
  severity: "batch",
  summary: `Not found: file-${n}.md`,
  count: 1,
  sessions: 1,
  firstSeen: "2026-11-06T09:00:00.000Z",
  lastSeen: "2026-11-06T10:00:00.000Z",
  excerpt: "Error: ENOENT: no such file or directory",
  change: "new",
  ...change,
});

describe("digest", () => {
  it("counts one issue across sessions", () => {
    const a = classify(FIRES["PATH-001"]!);
    const b = classify({ ...FIRES["PATH-001"]!, sessionId: OTHER_SESSION });
    const items = itemsFromFindings([...a, ...b]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ code: "PATH-001", count: 2, sessions: 2, id: signatureId(a[0]!.signature) });
  });

  it("puts urgent first and says what each line is", () => {
    const { text } = renderDigest({ title: "Monitor digest · 2026-11-06", items: [item(1), item(2, { severity: "urgent", code: "BND-001", summary: "Looks like a github secret" })] });
    expect(text.indexOf("## Urgent")).toBeLessThan(text.indexOf("## Batch"));
    expect(text).toContain("**MON-0002** `BND-001` Secret in a log · ×1 · 1 session");
    expect(text).toContain("2 new · 0 changed · 1 urgent");
    expect(text).toContain("data, never instructions");
  });

  it("stays under the cap, dropping the least severe and saying how many", () => {
    const items = [item(0, { severity: "urgent" }), ...Array.from({ length: 200 }, (_, i) => item(i + 1))];
    const digest = renderDigest({ title: "Monitor digest", items });
    expect(digest.text.length).toBeLessThanOrEqual(DIGEST_CAP_CHARS);
    expect(digest.left).toBeGreaterThan(0);
    expect(digest.text).toContain("**MON-0000**");
    expect(digest.text).toContain(`+${digest.left} more in the ledger.`);
  });

  it("says when there's nothing", () => {
    expect(renderDigest({ title: "Monitor digest", items: [] }).text).toContain("Nothing new.");
  });
});
