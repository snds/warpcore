import { describe, expect, it } from "vitest";
import { createPullReader } from "./pulls";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const pull = (number: number, more: object = {}) => ({ number, title: "T", url: `https://github.com/ana/site/pull/${number}`, state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", headRefName: "b", isCrossRepository: false, closedAt: null, updatedAt: "2026-12-26T00:00:00Z", commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, ...more });
const result = (number: number, repo = "ana/site") => ({ taskId: `t${number}`, sessionId: "s", projectId: "p", url: `https://github.com/${repo}/pull/${number}` });

function setup(there: () => ReturnType<typeof pull>[] | null, token: string | null = "secret") {
  const clock = { at: NOW };
  const asked: string[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    asked.push(String(init.body));
    const pulls = there();
    return pulls ? new Response(JSON.stringify({ data: { repository: Object.fromEntries(pulls.map((it) => [`p${it.number}`, it])) } })) : new Response("", { status: 502 });
  }) as typeof fetch;
  return { read: createPullReader({ token: async () => token, fetchFn, now: () => clock.at }), clock, asked };
}

describe("where the pull requests stand", () => {
  it("asks about each repo once, and says the thing most in the way", async () => {
    const { read, asked } = setup(() => [pull(1), pull(2, { commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } })]);
    expect((await read([result(1), result(2), { ...result(3), url: "https://github.com/ana/site/commit/abc" }])).map((it) => [it.taskId, it.number, it.state])).toEqual([["t1", 1, "ready"], ["t2", 2, "failed"]]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("p1:pullRequest(number:1)");
  });

  it("says when only an approval is missing", async () => {
    const running = { commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } };
    const { read } = setup(() => [pull(1, { mergeStateStatus: "BLOCKED" }), pull(2, { mergeStateStatus: "BLOCKED", reviewDecision: "APPROVED" }), pull(3, { mergeStateStatus: "BLOCKED", ...running }), pull(4)]);
    expect((await read([1, 2, 3, 4].map((it) => result(it)))).map((it) => it.waits)).toEqual([true, false, false, false]);
  });

  it("waits a minute between looks, and keeps what it knew when GitHub doesn't answer", async () => {
    let there: ReturnType<typeof pull>[] | null = [pull(1, { isDraft: true })];
    const { read, clock, asked } = setup(() => there);
    await read([result(1)]);
    clock.at += 30_000;
    there = null;
    expect((await read([result(1)]))[0]!.state).toBe("draft");
    expect(asked).toHaveLength(1);
    clock.at += 40_000;
    expect((await read([result(1)]))[0]!.state).toBe("draft");
    expect(asked).toHaveLength(2);
  });

  it("never asks again about one that ended, and drops it after three days", async () => {
    const { read, clock, asked } = setup(() => [pull(1, { state: "MERGED", closedAt: "2026-12-26T11:00:00Z" })]);
    expect((await read([result(1)]))[0]).toMatchObject({ state: "merged", endedAt: "2026-12-26T11:00:00Z" });
    clock.at += 24 * 60 * 60_000;
    expect(await read([result(1)])).toHaveLength(1);
    clock.at += 3 * 24 * 60 * 60_000;
    expect(await read([result(1)])).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("says nothing without a sign-in, and never asks about an address that isn't a pull request on GitHub", async () => {
    const signedOut = setup(() => [pull(1)], null);
    expect(await signedOut.read([result(1)])).toEqual([]);
    const { read, asked } = setup(() => [pull(1)]);
    expect(await read([{ ...result(1), url: "https://github.com.evil.test/ana/site/pull/1" }, { ...result(1), url: 'https://github.com/ana/site/pull/1){x}' }])).toEqual([]);
    expect(asked).toEqual([]);
  });
});
