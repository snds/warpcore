import type { Integration, Listing, Look } from "@warpcore/contracts/integrations";
import { describe, expect, it } from "vitest";
import { filtered } from "./find";
import { applied } from "./store";
import { againWords, agoWords, groupRule, fileSize, initials, insideRows, isGoodFor, linkFrom, onGitHub, reasonGroups, riskOf, shortLocation, startingChoice, updatesOf } from "./words";

const part = (id: string, more: object = {}) => ({ id, kind: "tool", name: id, on: true, group: "runs", allowed: "ask-first", paused: false, licence: "MIT", ...more });
const one = (more: object = {}) =>
  ({ id: "a", name: "A", added: "2026-12-27", on: true, projects: "all", chats: true, review: "off", permissions: { reads: "always", changes: "ask-first", runs: "ask-first", sends: "ask-first" }, parts: [part("x"), part("y")], ...more }) as Integration;
const listing = (more: object) => ({ id: "l", name: "Listing", location: "https://github.com/a/b", kinds: ["skill"], from: ["github"], topics: [], added: false, ...more }) as Listing;

describe("what was typed into Find", () => {
  it("is a link when it's an address on a site that holds repositories or packages, and words otherwise", () => {
    expect(linkFrom("github.com/thesysdev/openui")).toBe("https://github.com/thesysdev/openui");
    expect(linkFrom(" https://github.com/a/b/?tab=readme#x ")).toBe("https://github.com/a/b");
    expect(linkFrom("http://gitlab.com/a/b")).toBe("https://gitlab.com/a/b");
    for (const words of ["openui", "design review", "next.js", "https://user@github.com/a/b", "https://github.com"]) expect(linkFrom(words)).toBeNull();
  });
});

describe("a group's rule", () => {
  it("is Custom only while a part that's on has another", () => {
    expect(groupRule(one(), "runs")).toBe("ask-first");
    expect(groupRule(one({ parts: [part("x"), part("y", { permission: "never" })] }), "runs")).toBe("custom");
    expect(groupRule(one({ parts: [part("x"), part("y", { permission: "never", on: false })] }), "runs")).toBe("ask-first");
  });
  it("reaches parts without one of their own, and never a paused one", () => {
    const next = applied(one({ parts: [part("x"), part("y", { permission: "never" }), part("z", { paused: true })] }), { permissions: { runs: "always" }, parts: { y: { permission: null } } });
    expect(next.parts.map((p) => p.allowed)).toEqual(["always", "always", "never"]);
  });
});

it("a decision starts on keeping what was agreed to, except for a part that sends", () => {
  const change = { part: "x", name: "x", kind: "tool" as const, what: "changed" as const, can: ["take", "keep", "quarantine", "remove"] as ("take" | "keep" | "quarantine" | "remove")[] };
  expect(startingChoice(change, "runs")).toBe("keep");
  expect(startingChoice(change, "sends")).toBe("quarantine");
});

it("splits updates into ready and waiting for an answer", () => {
  const change = (decide?: string) => ({ update: { changes: [{ part: "x", name: "x", kind: "tool", what: "changed", can: ["take"], ...(decide && { decide }) }] } });
  const { ready, decide } = updatesOf([one({ id: "still" }), one({ id: "ready", ...change() }), one({ id: "ask", ...change("licence") })]);
  expect([ready.map((i) => i.id), decide.map((i) => i.id)]).toEqual([["ready"], ["ask"]]);
});

it("folds many of a kind into one row, and docs with examples", () => {
  const p = (id: string, kind: string, licence = "MIT") => ({ id, kind, group: "reads", name: id, licence }) as Look["parts"][number];
  const rows = insideRows([p("s", "skill", "NONE"), ...Array.from({ length: 20 }, (_, n) => p(`p${n}`, "package")), p("d", "docs"), p("e", "examples")]);
  expect(rows.map((r) => [r.title, r.ids.length, r.unlicensed])).toEqual([["s", 1, true], ["20 packages", 20, false], ["Docs and examples", 2, false]]);
});

it("filters and sorts the lists", () => {
  const now = Date.parse("2026-12-28T00:00:00Z");
  const all = [listing({ id: "old", stars: 9, created: "2025-01-01" }), listing({ id: "new", stars: 1, created: "2026-12-20", topics: ["godot"] }), listing({ id: "pkg", stars: 5, kinds: ["package"], licence: "MIT", created: "2026-12-01" })];
  const base = { show: "approved", kind: "all", from: "any", good: "any", license: "any", sort: "stars", period: "any" } as const;
  const ids = (f: object) => filtered(all, { ...base, ...f }, now).map((l) => l.id);
  expect(ids({})).toEqual(["old", "pkg", "new"]);
  expect(ids({ period: "month", sort: "new" })).toEqual(["new", "pkg"]);
  expect(ids({ kind: "package" })).toEqual(["pkg"]);
  expect(ids({ license: "licensed" })).toEqual(["pkg"]);
  expect(ids({ good: "games" })).toEqual(["new"]);
  expect(isGoodFor(listing({ name: "Game Fixer" }), "games")).toBe(true);
});

it("says times and names plainly", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  expect(agoWords("2026-12-28T11:59:40Z", now)).toBe("just now");
  expect(agoWords("2026-12-28T10:00:00Z", now)).toBe("2 hours ago");
  expect(agoWords(null, now)).toBeNull();
  expect(againWords({ why: "busy", again: "2026-12-28T12:12:00Z" }, now)).toBe("Will try again in 12 minutes");
  expect(initials("Form Tools")).toBe("Ft");
  expect(initials("OpenUI")).toBe("Op");
  expect(shortLocation("https://github.com/thesysdev/openui")).toBe("thesysdev/openui");
});

describe("how risky a part is", () => {
  const p = (more: object) => ({ id: "a", kind: "skill", group: "reads", name: "a", licence: "MIT", reasons: [], ...more }) as unknown as Look["parts"][number];
  const reason = (what: string, file: string) => ({ rating: "worth-a-look", what, file, lines: [] });
  it("is its rating, or what an older engine's flag says", () => {
    expect(riskOf(p({ rating: "no-concern" }))).toBeNull();
    expect(riskOf(p({ rating: "clear-risk" }))).toBe("clear-risk");
    const flag = (can: boolean) => p({ flag: { why: "hidden", seen: ["a.md:3: zero-width space"], can } });
    expect([riskOf(flag(true)), riskOf(flag(false)), riskOf(p({}))]).toEqual(["worth-a-look", "clear-risk", null]);
    expect(reasonGroups(flag(true))).toMatchObject([{ title: "Has text you can't see", files: [{ file: "a.md, line 3: zero-width space" }] }]);
  });
  it("groups its reasons, and names one a newer engine added", () => {
    const got = reasonGroups(p({ rating: "worth-a-look", reasons: [reason("unread", "a"), reason("unread", "b"), reason("brand-new", "c")] }));
    expect(got.map((g) => g.title)).toEqual(["2 files couldn't be read", "Something in it looks unsafe"]);
  });
  it("links a file only at a commit on GitHub", () => {
    const look = (location: string) => ({ location, commit: "c1" }) as Look;
    expect(onGitHub(look("https://github.com/a/b.git"), p({}), "x y/z#1.bin")).toBe("https://github.com/a/b/blob/c1/x%20y/z%231.bin");
    expect(onGitHub(look("https://gitlab.com/a/b"), p({}), "x")).toBeUndefined();
    expect(fileSize(4_000_000)).toBe("4 MB");
  });
});
