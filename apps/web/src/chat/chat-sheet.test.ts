import { describe, expect, it } from "vitest";
import { Session } from "@warpcore/contracts";
import { sheetChats } from "./chat-sheet";

let n = 0;
const chat = (over: Partial<Session> = {}) =>
  Session.parse({
    id: `11111111-1111-4111-8111-${String(++n).padStart(12, "0")}`,
    title: `Chat ${n}`,
    projectTag: null,
    partition: "personal",
    lastSeq: 1,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: `2026-11-${String(n).padStart(2, "0")}T00:00:00.000Z`,
    ...over,
  });

describe("the Chat sheet's chats (U-07)", () => {
  it("pinned first, then the five most recent, never the open one or an archived one", () => {
    const list = Array.from({ length: 8 }, () => chat());
    const pinned = chat({ pinnedAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" });
    const archived = chat({ archivedAt: "2026-11-01T00:00:00.000Z" });
    const open = list[7]!;
    const shown = sheetChats([...list, pinned, archived], open.id);
    expect(shown[0]!.id).toBe(pinned.id);
    expect(shown.slice(1).map((s) => s.title)).toEqual(["Chat 7", "Chat 6", "Chat 5", "Chat 4", "Chat 3"]);
  });
  it("leaves out a project's own chat that nothing was said in yet, as the Chats screen does", () => {
    const empty = chat({ kind: "project_chat", lastSeq: 0 });
    const used = chat({ kind: "project_chat", lastSeq: 3 });
    expect(sheetChats([empty, used], null).map((s) => s.id)).toEqual([used.id]);
  });
});
