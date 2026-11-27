import { describe, expect, it } from "vitest";
import { repoWords, sourceOn, sourceProjects } from "./project-settings-sections";

describe("Project Settings: repos and sources", () => {
  it("says a repo as people do", () => {
    expect(repoWords("https://github.com/snds/warpcore.git")).toBe("github.com/snds/warpcore");
  });
  it("switches a download source on and off for one project", () => {
    const every = { projects: [] };
    expect(sourceOn(every, "Garden")).toBe(true);
    expect(sourceProjects(every, "Garden", false, ["Garden", "Harbour", "Tides"])).toEqual(["Harbour", "Tides"]);
    const some = { projects: ["Harbour"] };
    expect(sourceOn(some, "Garden")).toBe(false);
    expect(sourceProjects(some, "Garden", true, [])).toEqual(["Harbour", "Garden"]);
    expect(sourceProjects({ projects: ["Garden", "Harbour"] }, "Garden", false, [])).toEqual(["Harbour"]);
    // Off and on again for one project comes back to every project, so ones made later get it too.
    expect(sourceProjects({ projects: ["Harbour", "Tides"] }, "Garden", true, ["Garden", "Harbour", "Tides"])).toEqual([]);
  });
});
