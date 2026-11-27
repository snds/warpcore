import { describe, expect, it } from "vitest";
import type { LibraryItem } from "@warpcore/contracts";
import { DOCS_CAP, docsOverline, docsShape, libraryFilter } from "./docs-list";
import { editedAt } from "./doc-reader";

const item = (n: number): LibraryItem =>
  ({ id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`, sessionId: "s", kind: "canvas", title: `Doc ${n}`, createdAt: "2026-11-12T10:00:00.000Z", updatedAt: "2026-11-12T10:00:00.000Z", sessionTitle: "Chat", snippet: null }) as LibraryItem;
const some = (n: number) => Array.from({ length: n }, (_, i) => item(i));
const read = (items: LibraryItem[] | null, failed = false) => ({ items, failed });

describe("the Docs list's shape", () => {
  it("is loading until a kind answers", () => {
    expect(docsShape({ canvas: read(null), note: read(null) })).toMatchObject({ loading: true, empty: false, unreadable: false });
  });

  it("is empty only when both kinds answered with nothing", () => {
    expect(docsShape({ canvas: read([]), note: read(null) }).empty).toBe(false);
    expect(docsShape({ canvas: read([]), note: read([]) })).toMatchObject({ empty: true, total: 0 });
  });

  it("counts both kinds, and is capped when either came back at the server's limit", () => {
    expect(docsShape({ canvas: read(some(3)), note: read(some(2)) })).toMatchObject({ total: 5, capped: false });
    expect(docsShape({ canvas: read(some(DOCS_CAP)), note: read(some(1)) })).toMatchObject({ total: 101, capped: true });
  });

  it("is unreadable only when nothing was ever read, and keeps a last good list after a failed read", () => {
    expect(docsShape({ canvas: read(null, true), note: read(null, true) })).toMatchObject({ unreadable: true });
    expect(docsShape({ canvas: read(some(2), true), note: read(null, true) })).toMatchObject({ unreadable: false, failed: true, total: 2 });
  });
});

describe("the Docs overline", () => {
  it("says how many, three digits, with a plus at the cap", () => {
    expect(docsOverline(6, false)).toBe("Library · 6");
    expect(docsOverline(41, false)).toBe("Library · 41");
    expect(docsOverline(137, true)).toBe("Library · 137+");
  });
});

describe("when a doc was edited, in the reader's overline", () => {
  it("is the clock today, else the day", () => {
    const now = new Date(2026, 10, 12, 14, 26);
    expect(editedAt(new Date(2026, 10, 12, 13, 40).toISOString(), now)).toBe("13:40");
    expect(editedAt(new Date(2026, 10, 9, 9, 5).toISOString(), now)).toMatch(/Nov 9|9 Nov/);
  });
});

describe("the Library's No project filter", () => {
  const tagged = (n: number, projectId?: string) => ({ ...item(n), projectId }) as LibraryItem;
  const named = new Map([["p1", "Garden"]]);
  it("holds docs with no project and docs of the unnamed project that keeps unsorted chats", () => {
    const items = [tagged(1), tagged(2, "p1"), tagged(3, "unsorted")];
    expect(libraryFilter(items, { kind: "all", project: "none", words: "", named }, "canvas").map((i) => i.title)).toEqual(["Doc 1", "Doc 3"]);
    expect(libraryFilter(items, { kind: "all", project: "p1", words: "", named }, "canvas").map((i) => i.title)).toEqual(["Doc 2"]);
  });
});
