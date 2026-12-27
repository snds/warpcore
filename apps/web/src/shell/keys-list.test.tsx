import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KeysList } from "./keys-list";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const list = () => screen.getByRole("dialog", { name: "Keyboard shortcuts" });
const group = (name: string) => within(list()).getByRole("region", { name });
/** Each row of a group: its keys, then what they do. */
const rows = (name: string) => within(group(name)).getAllByRole("group").map((row) => [[...row.querySelectorAll("kbd[data-slot=kbd]")].map((key) => key.textContent).join(" "), row.querySelector("[data-slot=field-row-value]")?.textContent ?? ""]);

describe("the keys list", () => {
  it("is named Keyboard shortcuts under Keys, with the keys in four groups", () => {
    vi.stubGlobal("navigator", { platform: "Linux x86_64" });
    render(<KeysList open onOpenChange={() => {}} />);
    expect(list()).toHaveTextContent("Keys");
    expect(within(list()).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Everywhere", "Chat", "Tasks", "Library"]);
    expect(rows("Everywhere")).toEqual([
      ["/", "Search"],
      ["Ctrl K", "Commands and search"],
      ["Ctrl ,", "Settings"],
      ["Ctrl \\", "Show or hide the sidebar"],
      ["?", "This list"],
      ["Esc", "Close the top layer"],
      ["Menu Shift F10", "A row's menu"],
    ]);
    expect(rows("Chat")).toEqual([
      ["Ctrl .", "Show or hide the panel"],
      ["Enter", "Send"],
      ["Shift Enter", "New line"],
    ]);
    expect(rows("Tasks")).toEqual([
      ["Y", "Allow once"],
      ["N", "Deny"],
      ["3", "Always allow"],
      ["Ctrl Enter", "Plan"],
    ]);
    expect(rows("Library")).toEqual([
      ["/", "Block menu"],
      ["Ctrl Enter", "Send a comment"],
    ]);
    // The two ways to a row's menu, and where a doc's own key works, are said in words.
    expect(within(group("Everywhere")).getByRole("group", { name: /Menu\s*or\s*Shift\s*F10/ })).toBeInTheDocument();
    expect(within(group("Library")).getByRole("group", { name: /in a doc/ })).toBeInTheDocument();
  });

  it("shows ⌘ on a Mac, named Command (Warpcore 5)", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    render(<KeysList open onOpenChange={() => {}} />);
    // What shows is ⌘; a screen reader hears "Command".
    expect(rows("Everywhere")[1]).toEqual(["⌘Command K", "Commands and search"]);
    expect(rows("Tasks")[3]).toEqual(["⌘Command Enter", "Plan"]);
    const key = within(group("Everywhere")).getAllByRole("group")[1]!.querySelector("kbd[data-slot=kbd]")!;
    expect(key.querySelector('[aria-hidden="true"]')).toHaveTextContent("⌘");
    expect(key.querySelector(".sr-only")).toHaveTextContent("Command");
  });

  it("has no primary action: only its close button", () => {
    render(<KeysList open onOpenChange={() => {}} />);
    expect(within(list()).getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["Close"]);
  });
});
