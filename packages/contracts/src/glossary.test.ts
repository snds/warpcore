import { describe, expect, it } from "vitest";
import { GLOSSARY, MECHANISM_WORDS, termFor } from "./index";

describe("glossary (T0.3)", () => {
  it("has the teardown's words, each once", () => {
    const terms = GLOSSARY.map((e) => e.term);
    expect(new Set(terms).size).toBe(terms.length);
    for (const word of ["Project", "Conversation", "Ask", "Task", "Worker", "Waiting on you", "Working", "Waiting", "Ready to check", "Finishing", "Quiet", "Done", "Linked project", "Continue in project", "Plugins"]) {
      expect(terms).toContain(word);
    }
  });

  it("explains every term in words people use, never a mechanism word", () => {
    const mechanism = new RegExp(`\\b(${MECHANISM_WORDS.join("|")})s?\\b`, "i");
    for (const entry of GLOSSARY) {
      expect(entry.meaning, entry.term).not.toMatch(mechanism);
      expect(entry.term, entry.term).not.toMatch(mechanism);
    }
  });

  it("gives a newcomer the plainer word where there is one", () => {
    expect(termFor("Worker", "newcomer")).toBe("Helper");
    expect(termFor("Worker")).toBe("Worker");
    expect(termFor("Plugins", "newcomer")).toBe("Connections");
    expect(() => termFor("Swarm")).toThrow();
  });
});
