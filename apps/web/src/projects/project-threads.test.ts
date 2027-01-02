import { describe, expect, it } from "vitest";
import type { MadeItem, Session, TaskView } from "@warpcore/contracts";
import { findThreads } from "./find-threads";
import { threadGroups, threadHref } from "./project-threads";

const t = (id: string, state: TaskView["state"], sessionId: string | null = "s1") => ({ id, state, sessionId, updatedAt: "2026-11-24T00:00:00.000Z", waiting: null }) as unknown as TaskView;
const s = (id: string) => ({ id }) as Session;

describe("a project's threads (Warpcore canvas, Project)", () => {
  const tasks = [t("a", "needs_you"), t("b", "working"), t("c", "planned"), t("d", "done"), t("e", "failed")];
  const chats = [s("s1"), s("s2")];

  it("groups by attention, Done last; a chat with a task in it is that task's thread", () => {
    const groups = threadGroups(tasks, chats);
    expect(groups.map((g) => g.key)).toEqual(["needs-you", "working", "coming", "talk", "done"]);
    expect(groups[0]!.tasks!.map((x) => x.id).sort()).toEqual(["a", "e"]);
    expect(groups[1]!.tasks!.map((x) => x.id)).toEqual(["b"]);
    expect(groups[2]!.tasks!.map((x) => x.id)).toEqual(["c"]);
    expect(groups[3]!.chats!.map((x) => x.id)).toEqual(["s2"]);
    expect(groups[4]!.tasks!.map((x) => x.id)).toEqual(["d"]);
  });

  it("puts a chat with a question under Needs you, not Talk only", () => {
    const groups = threadGroups([], [{ ...s("s2"), asking: true } as Session, s("s3")]);
    expect(groups.map((g) => [g.key, g.chats!.map((c) => c.id)])).toEqual([
      ["needs-you", ["s2"]],
      ["talk", ["s3"]],
    ]);
  });

  it("leaves out an empty group", () => {
    expect(threadGroups([t("d", "done")], []).map((g) => g.key)).toEqual(["done"]);
    expect(threadGroups([], [])).toEqual([]);
  });

  it("opens a task's thread in its chat, where the screen says, or alone when it has no chat", () => {
    expect(threadHref({ id: "a", sessionId: "s1" })).toBe("/c/s1");
    expect(threadHref({ id: "a", sessionId: "s1" }, (id) => `/c/p?thread=${id}`)).toBe("/c/p?thread=s1");
    expect(threadHref({ id: "a", sessionId: null })).toBe("/tasks/a");
  });

  it("finds a thread by every word, in its title or in what it made, and keeps to the group picked", () => {
    const named = [{ ...t("a", "needs_you"), title: "Move the login" }, { ...t("b", "working"), title: "Shorter menus" }, { ...t("d", "done"), title: "Login copy" }] as TaskView[];
    const made = { byTask: new Map([["b", [{ title: "Menu map" } as MadeItem]]]), byChat: new Map() };
    const found = (words: string, show: "all" | "done" = "all") => findThreads(threadGroups(named, []), { words, show }, made).flatMap((g) => g.tasks!.map((x) => x.id));
    expect(found("login")).toEqual(["a", "d"]);
    expect(found("LOGIN move")).toEqual(["a"]);
    expect(found("map")).toEqual(["b"]);
    expect(found("login", "done")).toEqual(["d"]);
    expect(found("harbour")).toEqual([]);
  });
});
