import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { DefaultReactSuggestionItem } from "@blocknote/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorBlockKinds } from "./editor-skin";

const kind = (title: string, group: string, subtext?: string): DefaultReactSuggestionItem => ({ title, group, subtext, onItemClick: () => {} });
const ITEMS = [kind("Heading 1", "Headings", "Top-level heading"), kind("Heading 2", "Headings"), kind("Paragraph", "Basic blocks"), kind("Diagram", "Advanced", "A flowchart or sequence, written as text")];

// cmdk measures its list; jsdom has no layout.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
Element.prototype.scrollIntoView ??= () => {};

afterEach(cleanup);

describe("the slash menu", () => {
  it("lists each kind under its group, Diagram with its line", () => {
    render(<EditorBlockKinds items={ITEMS} selectedIndex={0} loadingState="loaded" />);
    expect(screen.getAllByRole("option")).toHaveLength(4);
    expect(screen.getByText("Headings")).toBeTruthy();
    expect(screen.getByText("Advanced")).toBeTruthy();
    expect(screen.getByRole("option", { name: /Diagram/ }).textContent).toContain("A flowchart or sequence, written as text");
  });

  it("marks the kind BlockNote picked, as the keys in the text move it", () => {
    const { rerender } = render(<EditorBlockKinds items={ITEMS} selectedIndex={0} loadingState="loaded" />);
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Heading 1");
    rerender(<EditorBlockKinds items={ITEMS} selectedIndex={3} loadingState="loaded" />);
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Diagram");
  });

  it("hands a clicked kind back to BlockNote", () => {
    const picked = vi.fn();
    render(<EditorBlockKinds items={ITEMS} selectedIndex={0} loadingState="loaded" onItemClick={picked} />);
    fireEvent.click(screen.getByRole("option", { name: /Paragraph/ }));
    expect(picked).toHaveBeenCalledWith(ITEMS[2]);
  });

  it("says so when no kind matches what was typed", () => {
    render(<EditorBlockKinds items={[]} selectedIndex={undefined} loadingState="loaded" />);
    expect(screen.getByText("No block by that name.")).toBeTruthy();
  });
});
