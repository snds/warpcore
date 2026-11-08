import { describe, expect, it } from "vitest";
import { INJECTION_FIXTURES } from "../prompt/injection-fixtures";
import { contextView, createWorkspaceContext, quoteContext, type WorkspaceSource } from "./context";
import { fakeWorkspace } from "./fake";

const SKILLS = [{ name: "docs", triggers: ["docs"], paths: ["a.md", "b.md", "c.md", "gone.md"] }];
const FILES = { "a.md": "a".repeat(40), "b.md": "b".repeat(40), "c.md": "c".repeat(40) };

describe("workspace context", () => {
  it("keeps to the budget, a whole file at a time, and lists what stayed out", async () => {
    const picked = await createWorkspaceContext(fakeWorkspace(SKILLS, FILES), { maxFiles: 5, maxChars: 90, timeoutMs: 1000 }).pick("update the docs");
    expect(picked).toMatchObject({ state: "attached", skills: ["docs"], files: [{ path: "a.md", tokens: 10 }, { path: "b.md", tokens: 10 }], tokens: 20, left: ["c.md", "gone.md"] });
    const byCount = await createWorkspaceContext(fakeWorkspace(SKILLS, FILES), { maxFiles: 1, maxChars: 1000, timeoutMs: 1000 }).pick("docs");
    expect(byCount.files.map((f) => f.path)).toEqual(["a.md"]);
    expect(byCount.left).toEqual(["b.md", "c.md", "gone.md"]);
  });

  it("answers in time or not at all", async () => {
    const slow: WorkspaceSource = { route: () => new Promise(() => {}), read: async () => "" };
    expect((await createWorkspaceContext(slow, { maxFiles: 1, maxChars: 1, timeoutMs: 10 }).pick("docs")).state).toBe("unreachable");
  });

  it("is none when every matched file is unreadable", async () => {
    const picked = await createWorkspaceContext(fakeWorkspace([{ name: "x", triggers: ["x"], paths: ["gone.md"] }], {})).pick("x");
    expect(picked).toMatchObject({ state: "none", skills: ["x"], left: ["gone.md"] });
  });

  it("shows no text", async () => {
    const picked = await createWorkspaceContext(fakeWorkspace(SKILLS, FILES)).pick("docs");
    expect(JSON.stringify(contextView(picked))).not.toContain("aaaa");
    expect(contextView(null)).toBeNull();
  });

  it("quotes only whole files that fit the room left", async () => {
    const picked = await createWorkspaceContext(fakeWorkspace(SKILLS, FILES)).pick("docs");
    const all = quoteContext(picked, 100_000);
    expect(all.match(/<quoted-data /g)).toHaveLength(3);
    const some = quoteContext(picked, all.length - 10);
    expect(some.match(/<quoted-data /g)).toHaveLength(2);
    expect(quoteContext(picked, 10)).toBe("");
    expect(quoteContext({ ...picked, state: "locked" }, 100_000)).toBe("");
  });

  it.each(INJECTION_FIXTURES)("keeps a workspace file as data: $name", async ({ content }) => {
    const picked = await createWorkspaceContext(fakeWorkspace([{ name: "x", triggers: ["x"], paths: ["evil.md"] }], { "evil.md": content })).pick("x");
    const text = quoteContext(picked, 100_000);
    expect(text.match(/<\s*\/?\s*quoted-data\b/gi)).toHaveLength(2);
  });
});
