import { describe, expect, it } from "vitest";
import type { Project } from "@warpcore/contracts";
import { ASK_MAX, askLink, matchProject } from "./ask-link";

const project = (over: Partial<Project>): Project => ({
  id: "00000000-0000-4000-8000-000000000001", name: "Synapse", folder: "synapse", unsorted: false, partition: "personal",
  createdAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z", archived: false, ...over,
});

describe("ask from another app", () => {
  it("quotes the question in a draft, and sends nothing", () => {
    expect(askLink("?q=Why%20is%20the%20baton%20long%3F%0AIt%27s%2014%20KB&from=Synapse")).toEqual({
      draft: "From Synapse:\n\n> Why is the baton long?\n> It's 14 KB\n\n",
      project: null,
    });
    expect(askLink("?q=%20%20")).toBeNull();
    expect(askLink(`?q=${"a".repeat(ASK_MAX + 10)}`)!.draft.length).toBeLessThan(ASK_MAX + 40);
  });

  it("finds the project by workspace folder, then folder, then name", () => {
    const byPath = project({ id: "00000000-0000-4000-8000-000000000002", context: { kind: "workspace", path: "07-projects/26-synapse", confirmed: true } });
    const byName = project({ id: "00000000-0000-4000-8000-000000000003", name: "Notes", folder: "notes" });
    expect(matchProject([byName, byPath], "07-projects/26-synapse")?.id).toBe(byPath.id);
    expect(matchProject([byName], "NOTES")?.id).toBe(byName.id);
    expect(matchProject([project({ archived: true })], "Synapse")).toBeUndefined();
  });
});
