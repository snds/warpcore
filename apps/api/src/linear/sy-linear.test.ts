import { describe, expect, it } from "vitest";
import { syLinearRemote } from "./sy-linear";

const token = "t".repeat(40);

describe("linear-sy over Tailscale", () => {
  it("posts each call to its path with the shared token, and reads the answer", async () => {
    const seen: { url: string; auth: string | null; body: unknown }[] = [];
    const port = syLinearRemote({
      url: "http://pc:7414/",
      token,
      fetchFn: (async (url: string, init: RequestInit) => {
        seen.push({ url, auth: new Headers(init.headers).get("authorization"), body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ issue_id: "SEA-1", url: "https://linear.app/x" }), { status: 200 });
      }) as typeof fetch,
    });
    expect(await port.ensureIssue({ marker: "Warpcore task: 1", title: "Fix", description: "d", status: "todo" })).toEqual({ issueId: "SEA-1", url: "https://linear.app/x" });
    await port.status({ issueId: "SEA-1", status: "working" });
    expect(seen.map((s) => s.url)).toEqual(["http://pc:7414/v1/linear/ensure_issue", "http://pc:7414/v1/linear/status"]);
    expect(seen[0]!.auth).toBe(`Bearer ${token}`);
    expect(seen[1]!.body).toEqual({ issue_id: "SEA-1", status: "working" });
  });

  it("says plainly when Synapse is locked or the app isn't signed in", async () => {
    const answer = (status: number) => syLinearRemote({ url: "http://pc:7414", token, fetchFn: (async () => new Response("", { status })) as unknown as typeof fetch });
    await expect(answer(423).status({ issueId: "SEA-1", status: "done" })).rejects.toThrow("locked");
    await expect(answer(403).status({ issueId: "SEA-1", status: "done" })).rejects.toThrow("isn't signed in");
    await expect(answer(200).openSession({ issueId: "SEA-1", links: [] })).rejects.toThrow();
  });
});
