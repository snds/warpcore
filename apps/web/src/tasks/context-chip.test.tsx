import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkspaceContextView } from "@warpcore/contracts";
import { ContextChip, tokenCount } from "./context-chip";

afterEach(cleanup);

const ATTACHED: WorkspaceContextView = {
  state: "attached",
  skills: ["release-notes"],
  files: [
    { path: "03-skills/release-notes/SKILL.md", tokens: 840 },
    { path: "02-shared-references/voice.md", tokens: 2400 },
  ],
  tokens: 3240,
  left: ["08-knowledge/big.md"],
};

describe("context chip (w6-01)", () => {
  it("is nothing without Synapse", () => {
    const { container } = render(<ContextChip context={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows a count, and opens to the skills, the files and what stayed out", () => {
    render(<ContextChip context={ATTACHED} />);
    const chip = screen.getByRole("button", { name: "Workspace context: 2 files, about 3k tokens. Show what's in it" });
    expect(chip.textContent).toContain("2");
    fireEvent.click(chip);
    expect(within(screen.getByRole("list", { name: "Skills" })).getByText("release-notes")).toBeTruthy();
    const files = within(screen.getByRole("list", { name: "Files" })).getAllByRole("listitem");
    // An icon is a drawing now, not a word in an icon font, so it adds nothing to the text.
    expect(files.map((f) => f.textContent)).toEqual(["SKILL.md03-skills/release-notes/SKILL.md,840 tokens", "voice.md02-shared-references/voice.md,2k tokens"]);
    expect(files.map((f) => f.querySelector("svg")?.getAttribute("data-icon-name"))).toEqual(["document", "document"]);
    expect(screen.getByText("1 more didn't fit")).toBeTruthy();
  });

  it.each([
    ["none", "Nothing in your workspace matched this task."],
    ["locked", "Synapse is locked. Unlock it, then edit the task to pick again."],
    ["unreachable", "Synapse didn't answer, so this task runs without workspace context."],
  ] as const)("says why there's none: %s", (state, why) => {
    render(<ContextChip context={{ state, skills: [], files: [], tokens: 0, left: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: `No workspace context. ${why}` }));
    expect(screen.getByText(why)).toBeTruthy();
  });

  it("rounds tokens to a few characters", () => {
    expect(tokenCount(840)).toBe("840");
    expect(tokenCount(12_400)).toBe("12k");
  });
});
