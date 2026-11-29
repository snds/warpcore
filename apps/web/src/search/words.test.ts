import { describe, expect, it } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { holdsWords, queryOf, scopeOf, tasksMatching, understand } from "./words";

const task = (title: string, instructions = title) => ({ title, instructions }) as TaskView;

describe("what Search asks for", () => {
  it("is the words, trimmed, and nothing for no words or punctuation alone", () => {
    expect(queryOf("  opaque login ")).toBe("opaque login");
    expect(queryOf("")).toBeNull();
    expect(queryOf("   ")).toBeNull();
    expect(queryOf("???")).toBeNull();
    expect(queryOf("shell.tsx")).toBe("shell.tsx");
  });

  it("looks everywhere unless the address names a kind it knows", () => {
    expect(scopeOf(null)).toBe("all");
    expect(scopeOf("docs")).toBe("docs");
    expect(scopeOf("notes")).toBe("all");
  });
});

describe("matching on this device", () => {
  it("wants every word, each as the start of a word, whatever its case", () => {
    expect(holdsWords("Migrate vault login to OPAQUE", ["opaque"])).toBe(true);
    expect(holdsWords("Migrate vault login to OPAQUE", ["opa", "vault"])).toBe(true);
    expect(holdsWords("Migrate vault login to OPAQUE", ["paque"])).toBe(false);
    expect(holdsWords("Migrate vault login to OPAQUE", ["opaque", "sdk"])).toBe(false);
    expect(holdsWords("anything", [])).toBe(false);
  });

  it("splits at punctuation, as the server does, so tsx finds shell.tsx", () => {
    expect(holdsWords("Fix shell.tsx", ["tsx"])).toBe(true);
  });

  it("finds a task by its title or its instructions, and keeps the order given", () => {
    const tasks = [task("Chart the harbour", "Chart the harbour\n- read the tides table"), task("Sort the recipes"), task("Tides at night")];
    expect(tasksMatching(tasks, "tides").map((t) => t.title)).toEqual(["Chart the harbour", "Tides at night"]);
    expect(tasksMatching(tasks, "the reci").map((t) => t.title)).toEqual(["Sort the recipes"]);
    expect(tasksMatching(tasks, "???")).toEqual([]);
  });
});

describe("understand", () => {
  // Wednesday 2026-11-25, noon: the week started on Sunday the 22nd.
  const now = new Date(2026, 10, 25, 12);
  it("takes a kind and a time out of the words, as chips", () => {
    const { query, intents } = understand("rollback notes from last week", new Set(), now);
    expect(query).toBe("rollback from");
    expect(intents.map((i) => i.label)).toEqual(["Notes", "Last week"]);
    const time = intents[1]!;
    expect(time.kind === "time" && [new Date(time.from).getDate(), new Date(time.to).getDate()]).toEqual([15, 22]);
  });

  it("gives a dropped chip's words back to the search", () => {
    const { query, intents } = understand("rollback notes from last week", new Set(["kind:Notes"]), now);
    expect(query).toBe("rollback notes from");
    expect(intents.map((i) => i.label)).toEqual(["Last week"]);
  });

  it("finds nothing to understand in plain words", () => {
    expect(understand("tides at night", new Set(), now)).toEqual({ query: "tides at night", intents: [] });
  });
});
