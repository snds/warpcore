import { describe, expect, it } from "vitest";
import type { Session, TaskView } from "@warpcore/contracts";
import { threadGroups, threadHref } from "./project-threads";

const t = (id: string, state: TaskView["state"], sessionId: string | null = "s1") => ({ id, state, sessionId, updatedAt: "2026-11-24T00:00:00.000Z", waiting: null }) as unknown as TaskView;
const s = (id: string) => ({ id }) as Session;

describe("a project's threads (Warpcore canvas, Project)", () => {
  const tasks = [t("a", "needs_you"), t("b", "working"), t("c", "planned"), t("d", "done"), t("e", "failed")];
  const chats = [s("s1"), s("s2")];

  it("groups Open as Needs you, Working and Talk only; a chat with a task in it is that task's thread", () => {
    const groups = threadGroups(tasks, chats, "open");
    expect(groups.map((g) => g.key)).toEqual(["needs-you", "working", "talk"]);
    expect(groups[1]!.tasks!.map((x) => x.id).sort()).toEqual(["b", "c"]);
    expect(groups[2]!.chats!.map((x) => x.id)).toEqual(["s2"]);
  });

  it("shows only what ended under Done, and everything under All; empty groups go", () => {
    expect(threadGroups(tasks, chats, "done").map((g) => g.key)).toEqual(["done"]);
    expect(threadGroups(tasks, chats, "all").map((g) => g.key)).toEqual(["needs-you", "working", "talk", "done"]);
    expect(threadGroups([], [], "open")).toEqual([]);
  });

  it("opens a task's thread in its chat with the task beside it, or alone when it has no chat", () => {
    expect(threadHref({ id: "a", sessionId: "s1" })).toBe("/c/s1?beside=task:a");
    expect(threadHref({ id: "a", sessionId: null })).toBe("/tasks/a");
  });
});
