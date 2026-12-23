import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImportPreviewProject } from "@warpcore/contracts";
import { firstChoice, placeFor, planFor } from "./plan";
import { upload } from "./upload";

const base: ImportPreviewProject = { sourceId: "p", name: "P", description: "", kind: "project", skipped: false, chats: 1, newChats: 1, artifacts: 0, files: 0, hasInstructions: false, updatedAt: null, work: { guess: "unclear", why: "" }, match: null };
const match = (partition: "personal" | "work", imported = false) => ({ projectId: "11111111-1111-4111-8111-111111111111", name: "Here", partition, imported });

describe("where an imported project goes first (decision 3)", () => {
  it("skips an unclear one, sends work to the Work space, and personal to a project", () => {
    expect(firstChoice(base)).toBe("skip");
    expect(firstChoice({ ...base, work: { guess: "work", why: "" } })).toBe("work");
    expect(firstChoice({ ...base, work: { guess: "personal", why: "" } })).toBe("personal");
    expect(firstChoice({ ...base, work: { guess: "personal", why: "" }, match: match("personal") })).toBe("into");
    // Back where it went last time, whatever the guess.
    expect(firstChoice({ ...base, match: match("work", true) })).toBe("into");
    // Left out last time: left out again.
    expect(firstChoice({ ...base, skipped: true, work: { guess: "personal", why: "" } })).toBe("skip");
  });

  it("ticked, goes to its own side of the line", () => {
    expect(placeFor(base)).toBe("personal");
    expect(placeFor({ ...base, work: { guess: "work", why: "" }, match: match("personal") })).toBe("work");
    expect(placeFor({ ...base, work: { guess: "work", why: "" }, match: match("work") })).toBe("into");
    expect(placeFor({ ...base, match: match("personal") })).toBe("into");
  });

  it("makes the plan, keeping a project's own side of the line", () => {
    const projects = [base, { ...base, sourceId: "q", match: match("work") }, { ...base, sourceId: "r" }];
    expect(planFor(projects, { p: "work", q: "into", r: "skip" })).toEqual([
      { sourceId: "p", to: "new", partition: "work" },
      { sourceId: "q", to: { projectId: match("work").projectId }, partition: "work" },
      { sourceId: "r", to: "skip", partition: "personal" },
    ]);
  });
});

describe("suggested projects the person approves (decision 9)", () => {
  it("brings in only approved groups, into the project they named when it's here", async () => {
    const { groupsFor } = await import("./plan");
    const id = "22222222-2222-4222-8222-222222222222";
    const suggestions = [
      { name: "Cooking", chats: ["a"], into: null },
      { name: "Warpcore bits", chats: ["b"], into: "Warpcore" },
      { name: "Gone", chats: ["c"], into: "Nowhere" },
      { name: "Unasked", chats: ["d"], into: null },
    ];
    const idOf = (n: string) => (n === "Warpcore" ? id : null);
    expect(groupsFor(suggestions, { Cooking: "new", "Warpcore bits": "into", Gone: "into" }, idOf)).toEqual([
      { name: "Cooking", chats: ["a"], to: "new" },
      { name: "Warpcore bits", chats: ["b"], to: { projectId: id } },
      { name: "Gone", chats: ["c"], to: "new" },
    ]);
  });
});

describe("uploading a big export in pieces (past Cloudflare's 100 MB)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const preview = { id: "11111111-1111-4111-8111-111111111111", source: "claude", projects: [], loose: { chats: 0, newChats: 0, artifacts: 0 }, skipped: [] };
  const MB = 1024 * 1024;

  it("sends each piece once, picks up from what the server has after a drop, then finishes", async () => {
    const file = { size: 150 * MB, slice: (a: number, b: number) => ({ a, b }) } as unknown as File;
    let has = 0;
    let dropped = false;
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (method === "POST" && url.endsWith("/uploads")) return json({ upload: "u", chunkBytes: 64 * MB, received: 0 }, 201);
      if (method === "PUT") {
        const piece = init!.body as unknown as { a: number; b: number };
        // The second piece arrives, but its answer is lost.
        if (piece.a === 64 * MB && !dropped) {
          dropped = true;
          has = Math.min(piece.b, file.size);
          throw new TypeError("network");
        }
        has = Math.min(piece.b, file.size);
        return json({ received: has });
      }
      if (method === "GET") return json({ received: has });
      return json(preview, 201);
    });
    const seen: number[] = [];
    const got = await upload(file, (f) => seen.push(f));
    expect(got.id).toBe(preview.id);
    expect(calls.filter((c) => c.startsWith("PUT"))).toEqual([
      "PUT /api/imports/claude/uploads/u?offset=0",
      `PUT /api/imports/claude/uploads/u?offset=${64 * MB}`,
      `PUT /api/imports/claude/uploads/u?offset=${128 * MB}`,
    ]);
    expect(calls.at(-1)).toBe("POST /api/imports/claude/uploads/u/done");
    expect(seen.at(-1)).toBe(1);
  });
});
