import { describe, expect, it } from "vitest";
import type { Session, TaskView } from "@warpcore/contracts";
import { openThreadCount } from "./thread-count";

const P = "p1";
const task = (id: string, state: TaskView["state"], sessionId: string | null, projectId = P) => ({ id, state, sessionId, projectId }) as unknown as TaskView;
const chat = (id: string, extra: Partial<Session> = {}) => ({ id, projectId: P, kind: "chat", archivedAt: null, ...extra }) as unknown as Session;

describe("openThreadCount", () => {
  it("counts open tasks and talk-only chats, never the project's own chat, ended work or archived chats", () => {
    const tasks = [task("t1", "working", "s1"), task("t2", "needs_you", null), task("t3", "done", "s2"), task("t4", "working", "x", "other")];
    const chats = [chat("s1"), chat("s2"), chat("s3"), chat("pc", { kind: "project_chat" }), chat("s4", { archivedAt: "2026-11-26T00:00:00.000Z" }), chat("s5", { projectId: "other" })];
    // t1, t2, and s3 (talk only). s2 holds an ended task, so it is that task's thread, which is done.
    expect(openThreadCount(P, tasks, chats)).toBe(3);
  });
});
