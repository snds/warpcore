import { describe, expect, it } from "vitest";
import { repoName, suggest, type ProjectSignals } from "./correlate";

/** TX7's fixture set (T1.6): 10 conversations that belong to a project, 10 that don't. */
const PROJECTS: ProjectSignals[] = [
  {
    id: "warpcore",
    name: "Warpcore",
    folder: "warpcore",
    repos: ["https://github.com/snds/warpcore.git"],
    titles: ["Build the phone approval flow", "Add the route inventory test", "Board grouped by attention", "Canary secrets in the bundle"],
  },
  {
    id: "synapse",
    name: "Synapse",
    folder: "synapse",
    repos: ["https://github.com/snds/synapse.git"],
    titles: ["Split the hub crate", "Brain API version two", "Baton size allowances", "Recovery kit on wiped devices"],
  },
  {
    id: "legion",
    name: "Legion",
    folder: "legion",
    repos: ["https://github.com/snds/legion.git"],
    titles: ["Factory conveyor balancing", "Bob clone fleet combat", "Star system generator"],
  },
  { id: "garden", name: "Raised beds", folder: "raised-beds", repos: [], titles: ["Order cedar boards", "Soil mix for tomatoes"] },
];

const BELONGS: [expected: string, text: string][] = [
  ["warpcore", "In Warpcore, the phone approval flow should batch safe kinds. Let's build it."],
  ["warpcore", "@warpcore can the board show attention groups with the recap line?"],
  ["warpcore", "I cloned snds/warpcore and the route inventory test fails on a new route. Can you fix the test?"],
  ["synapse", "How should Synapse split the hub crate so coordination moves out?"],
  ["synapse", "The baton size allowances in synapse aren't read by the batons.size fix. Plan this."],
  ["synapse", "For the brain API version two, what does hello report? Thinking about snds/synapse."],
  ["legion", "Factory conveyor balancing feels off in Legion when the belts back up."],
  ["legion", "@legion the bob clone fleet combat needs a retreat rule"],
  ["garden", "For the raised beds, should I order cedar boards or larch?"],
  ["garden", "What soil mix for tomatoes in raised beds? Let's plan this for spring."],
];

const UNRELATED: string[] = [
  "What's a good recipe for banana bread with less sugar?",
  "Explain how TCP slow start works.",
  "Draft a polite email asking my landlord to fix the heating.",
  "What's the difference between a Roth and a traditional IRA in plain terms?",
  "Translate 'see you tomorrow' into Portuguese.",
  "Why is the sky blue?",
  "Give me three names for a grey cat.",
  "How long should I boil an egg for a soft yolk?",
  "Summarise the plot of Dune in two sentences.",
  "What does a phone's approval rating survey measure in politics?",
];

describe("suggesting a project for a conversation (TX7)", () => {
  it("offers the right project on at least 9 of the 10 that belong to one", () => {
    const right = BELONGS.filter(([want, text]) => suggest(text, 2, PROJECTS)[0]?.projectId === want);
    expect(right.length).toBeGreaterThanOrEqual(9);
  });

  it("offers nothing on the 10 that belong to none", () => {
    const offered = UNRELATED.map((text) => [text, suggest(text, 2, PROJECTS).map((m) => m.projectId)] as const).filter(([, ids]) => ids.length > 0);
    expect(offered).toEqual([]);
  });

  it("needs a much stronger signal for a project the person kept it out of", () => {
    const text = "In Warpcore, the phone approval flow should batch safe kinds.";
    expect(suggest(text, 2, PROJECTS).map((m) => m.projectId)).toEqual(["warpcore"]);
    expect(suggest(text, 2, PROJECTS, new Set(["warpcore"]))).toEqual([]);
    // The repo named outright, with the project and its work, is strong enough to ask again.
    expect(suggest(`${text} It's in snds/warpcore.`, 2, PROJECTS, new Set(["warpcore"])).map((m) => m.projectId)).toEqual(["warpcore"]);
  });

  it("shows the top two when they're close", () => {
    const both = suggest("How should Warpcore talk to Synapse?", 2, PROJECTS).map((m) => m.projectId);
    expect(both).toEqual(expect.arrayContaining(["warpcore", "synapse"]));
    expect(both).toHaveLength(2);
  });

  it("reads a repo's owner and name from its remote", () => {
    expect(repoName("https://github.com/snds/warpcore.git")).toBe("snds/warpcore");
    expect(repoName("git@github.com:snds/synapse.git")).toBe("snds/synapse");
    expect(repoName("nonsense")).toBeNull();
  });
});
