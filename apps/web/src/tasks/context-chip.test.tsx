import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkspaceContextView } from "@warpcore/contracts";
import { ContextChip, tokenCount } from "./context-chip";
import { RunsWith } from "./runs-with";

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
    ["none", "Nothing in the workspace fits. Edit the task to pick again."],
    ["locked", "Workspace locked. Unlock it, then edit the task to pick again."],
    ["unreachable", "Workspace unavailable. Edit the task to pick again once it's back."],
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

describe("Runs with (Warpcore U-15)", () => {
  const runs = { alias: "coding", spendCapUsd: 2, instructions: "Say hello\n- add hello.txt", context: ATTACHED };

  it("is shut to one line: alias, cap and how many files", () => {
    render(<RunsWith task={runs} />);
    const head = screen.getByRole("button", { name: /Runs with/ });
    expect(head).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Coding · $2.00 cap · 2 files")).toBeTruthy();
  });

  it("opens to the alias, the cap and the context, whose Show lists skills, files and what didn't fit", async () => {
    render(<RunsWith task={runs} />);
    fireEvent.click(screen.getByRole("button", { name: /Runs with/ }));
    expect(screen.getByRole("group", { name: "Alias" }).textContent).toContain("Coding");
    expect(screen.getByRole("group", { name: "Cap" }).textContent).toContain("$2.00");
    expect(screen.getByRole("group", { name: "Context" }).textContent).toContain("2 files · 3k tokens");
    fireEvent.click(screen.getByRole("button", { name: /Show workspace context/ }));
    const layer = await screen.findByRole("dialog", { name: "Workspace context" });
    expect(within(layer).getByRole("list", { name: "Skills" }).textContent).toContain("release-notes");
    expect(within(layer).getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
    expect(within(layer).getByText("1 more didn't fit")).toBeTruthy();
  });

  it("has no Context row without Synapse, and says why when there's none", () => {
    render(<RunsWith task={{ ...runs, context: null }} defaultOpen />);
    expect(screen.queryByRole("group", { name: "Context" })).toBeNull();
    cleanup();
    render(<RunsWith task={{ ...runs, context: null }} />);
    expect(screen.getByText("Coding · $2.00 cap")).toBeTruthy();
    cleanup();
    render(<RunsWith task={{ ...runs, context: { state: "locked", skills: [], files: [], tokens: 0, left: [] } }} defaultOpen />);
    expect(screen.getByRole("group", { name: "Context" }).textContent).toContain("Workspace locked.");
  });

  it("shows the instructions too, for a running task", () => {
    render(<RunsWith task={runs} asked defaultOpen />);
    expect(screen.getByRole("group", { name: "Asked" }).textContent).toContain("Say hello");
  });
});
