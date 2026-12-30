import { describe, expect, it } from "vitest";
import type { MadeItem, TaskView } from "@warpcore/contracts";
import { madeByThread, madeHref } from "./made-here";

const page = (sessionId: string, seq: number): MadeItem => ({ kind: "page", sessionId, seq, n: 1, title: `Page ${seq}`, at: "2026-12-30T00:00:00.000Z" });
const note = (id: string, sessionId: string | null): MadeItem => ({ kind: "note", id, sessionId, title: id, text: "Words", at: "2026-12-29T00:00:00.000Z" });
const task = (id: string, sessionId: string | null, updatedAt: string, state = "working") => ({ id, sessionId, updatedAt, state }) as TaskView;

describe("what a project made", () => {
  it("gives a thread what its chat made, newest first", () => {
    const { byChat } = madeByThread([page("s1", 6), page("s1", 2), note("n1", "s2"), note("n2", null)], []);
    expect([...byChat.keys()]).toEqual(["s1", "s2"]);
    expect(byChat.get("s1")).toMatchObject([{ seq: 6 }, { seq: 2 }]);
  });

  it("shows it once when tasks share a chat: on the open one that changed last", () => {
    const { byTask } = madeByThread([page("s1", 6)], [task("a", "s1", "2026-12-01"), task("b", "s1", "2026-12-02"), task("e", "s1", "2026-12-05", "done"), task("c", "s3", "2026-12-03"), task("d", null, "2026-12-04")]);
    expect([...byTask.keys()]).toEqual(["b"]);
  });

  it("opens beside its chat, or at its own address when the chat is gone", () => {
    expect(madeHref(page("s1", 6))).toBe("/c/s1?beside=page:6.1");
    expect(madeHref(note("n1", "s2"))).toBe("/c/s2?beside=note:n1");
    expect(madeHref(note("n2", null))).toBe("/docs/n2");
  });
});
