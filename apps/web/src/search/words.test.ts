import { describe, expect, it } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { holdsWords, queryOf, scopeOf, tasksMatching } from "./words";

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
