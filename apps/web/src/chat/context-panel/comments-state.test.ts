import { describe, expect, it } from "vitest";
import type { Message } from "@warpcore/contracts";
import type { Comment } from "@warpcore/contracts/session-requests";
import { howItWent, withSent } from "./comments-state";

const about = { taskId: "t", path: "a.css", line: 9, side: "new" as const, code: "x" };
const said = (seq: number, role: "user" | "assistant", content: string, over: object = {}) => ({ id: `m${seq}`, seq, role, content, createdAt: `2026-12-30T00:00:0${seq}.000Z`, ...over }) as unknown as Message;
const note = (over: Partial<Comment> = {}): Comment => ({ id: "n1", place: { kind: "line", ...about }, body: "Darker", messageId: null, resolved: false, createdAt: "2026-12-30T00:00:00.000Z", ...over });

describe("comments", () => {
  it("adds what was just sent, once", () => {
    const sent = said(1, "user", "Darker", { about });
    expect(withSent([], [sent]).map((it) => it.messageId)).toEqual(["m1"]);
    // The note it came from, before the server's list says so.
    expect(withSent([note()], [sent]).map((it) => it.messageId)).toEqual(["m1"]);
    expect(withSent([note({ messageId: "m1", resolved: true })], [sent])).toMatchObject([{ id: "n1", resolved: true }]);
    expect(withSent([note({ body: "Lighter" })], [sent])).toHaveLength(2);
  });

  it("knows its own answer, and whether it's being worked on", () => {
    const messages = [said(1, "user", "Darker", { about }), said(2, "assistant", "Done"), said(3, "user", "Thanks"), said(4, "assistant", "Sure")];
    const comment = note({ messageId: "m1" });
    expect(howItWent(comment, messages, { state: "working" })).toMatchObject({ answer: { content: "Done" }, working: false, newest: false });
    expect(howItWent(comment, messages.slice(0, 1), { state: "working" })).toEqual({ answer: null, working: true, newest: true });
    expect(howItWent(note(), messages, { state: "working" })).toEqual({ answer: null, working: false, newest: false });
  });
});
