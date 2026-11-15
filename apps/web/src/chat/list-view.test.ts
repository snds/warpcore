import { describe, expect, it } from "vitest";
import { Session } from "@warpcore/contracts";
import { arrange, cleared, DEFAULT_VIEW, filterWords, isFiltered, NO_PROJECT, projectsIn, recentProjects } from "./list-view";

const NOW = new Date(2026, 10, 6, 12).getTime();
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();
let next = 0;

const make = (title: string, fields: Partial<Session> = {}) =>
  Session.parse({
    id: `11111111-1111-4111-8111-${String(++next).padStart(12, "0")}`,
    title,
    projectTag: null,
    partition: "personal",
    lastSeq: 1,
    createdAt: daysAgo(0),
    updatedAt: daysAgo(0),
    ...fields,
  });

const titles = (sections: ReturnType<typeof arrange>) => sections.map((s) => [s.label, s.sessions.map((x) => x.title)]);

describe("arrange", () => {
  it("groups by date, newest first", () => {
    const sessions = [make("old", { updatedAt: daysAgo(40) }), make("today"), make("yesterday", { updatedAt: daysAgo(1) }), make("week", { updatedAt: daysAgo(3) }), make("month", { updatedAt: daysAgo(10) })];
    expect(titles(arrange(sessions, DEFAULT_VIEW, NOW))).toEqual([
      ["Today", ["today"]],
      ["Yesterday", ["yesterday"]],
      ["This week", ["week"]],
      ["This month", ["month"]],
      ["Older", ["old"]],
    ]);
  });

  it("keeps the dates in order when sorting by name", () => {
    const sessions = [make("zebra"), make("apple"), make("older", { updatedAt: daysAgo(40) })];
    expect(titles(arrange(sessions, { ...DEFAULT_VIEW, sort: "name" }, NOW))).toEqual([
      ["Today", ["apple", "zebra"]],
      ["Older", ["older"]],
    ]);
  });

  it("groups by project, with the ones that have none last", () => {
    const sessions = [make("loose"), make("b", { projectTag: "warpcore" }), make("a", { projectTag: "legion" })];
    expect(titles(arrange(sessions, { ...DEFAULT_VIEW, group: "project" }, NOW))).toEqual([
      ["legion", ["a"]],
      ["warpcore", ["b"]],
      [NO_PROJECT, ["loose"]],
    ]);
  });

  it("puts pinned ones first, in no other group", () => {
    const sessions = [make("plain"), make("pinned", { pinnedAt: daysAgo(0), updatedAt: daysAgo(40) })];
    expect(titles(arrange(sessions, DEFAULT_VIEW, NOW))).toEqual([
      ["Pinned", ["pinned"]],
      ["Today", ["plain"]],
    ]);
  });

  it("doesn't separate pinned ones among archived ones", () => {
    const sessions = [make("was pinned", { pinnedAt: daysAgo(0), archivedAt: daysAgo(0) })];
    expect(titles(arrange(sessions, { ...DEFAULT_VIEW, archived: true }, NOW))).toEqual([["Today", ["was pinned"]]]);
  });

  it("filters by partition and project", () => {
    const sessions = [make("mine"), make("job", { partition: "work", projectTag: "x" }), make("other job", { partition: "work" })];
    expect(titles(arrange(sessions, { ...DEFAULT_VIEW, partition: "work", group: "none" }, NOW))).toEqual([[null, ["job", "other job"]]]);
    expect(titles(arrange(sessions, { ...DEFAULT_VIEW, project: "x", group: "none" }, NOW))).toEqual([[null, ["job"]]]);
  });

  it("gives no sections for nothing, rather than an empty heading", () => {
    expect(arrange([], DEFAULT_VIEW, NOW)).toEqual([]);
    expect(arrange([], { ...DEFAULT_VIEW, group: "none" }, NOW)).toEqual([]);
  });

  it("calls a conversation with no title by its fallback when sorting", () => {
    const sessions = [make("Zebra"), make("x", { title: null })];
    expect(arrange(sessions, { ...DEFAULT_VIEW, sort: "name", group: "none" }, NOW)[0]!.sessions.map((s) => s.title)).toEqual([null, "Zebra"]);
  });
});

describe("the rest", () => {
  it("lists each project once, in order", () => {
    expect(projectsIn([make("a", { projectTag: "z" }), make("b", { projectTag: "a" }), make("c", { projectTag: "z" }), make("d")])).toEqual(["a", "z"]);
  });

  it("counts filters as narrowing, and sort and group as not", () => {
    expect(isFiltered(DEFAULT_VIEW)).toBe(false);
    expect(isFiltered({ ...DEFAULT_VIEW, sort: "name", group: "none" })).toBe(false);
    expect(isFiltered({ ...DEFAULT_VIEW, archived: true })).toBe(true);
  });
});

describe("the view's words", () => {
  it("says what narrows the list, in the filter line's order, and nothing for sort or group", () => {
    expect(filterWords(DEFAULT_VIEW)).toEqual([]);
    expect(filterWords({ ...DEFAULT_VIEW, sort: "name", group: "none" })).toEqual([]);
    expect(filterWords({ ...DEFAULT_VIEW, archived: true, partition: "work", project: "Lockdown" })).toEqual(["Archived", "Work", "Lockdown"]);
    expect(filterWords({ ...DEFAULT_VIEW, partition: "personal" })).toEqual(["Personal"]);
  });

  it("Clear takes the filters off and keeps sort and group", () => {
    const view = { sort: "name", group: "project", partition: "work", project: "vale", archived: true } as const;
    expect(cleared(view)).toEqual({ ...DEFAULT_VIEW, sort: "name", group: "project" });
    expect(isFiltered(cleared(view))).toBe(false);
  });
});

describe("recentProjects", () => {
  it("gives the four most recently used projects, newest first, once each, without the one typed", () => {
    const sessions = [
      make("a", { projectTag: "old", updatedAt: daysAgo(9) }),
      make("b", { projectTag: "vale", updatedAt: daysAgo(1) }),
      make("c", { projectTag: "lockdown", updatedAt: daysAgo(0) }),
      make("d", { projectTag: "vale", updatedAt: daysAgo(2) }),
      make("e", { projectTag: "synapse", updatedAt: daysAgo(3) }),
      make("f", { projectTag: "unicron", updatedAt: daysAgo(4) }),
      make("g", { updatedAt: daysAgo(0) }),
    ];
    expect(recentProjects(sessions)).toEqual(["lockdown", "vale", "synapse", "unicron"]);
    expect(recentProjects(sessions, { except: "vale" })).toEqual(["lockdown", "synapse", "unicron", "old"]);
    expect(recentProjects([])).toEqual([]);
  });
});
