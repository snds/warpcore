import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { modKey, useShellKeys, type ShellKeyActions } from "./keys";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Keys({ actions }: { actions: ShellKeyActions }) {
  useShellKeys(actions);
  return (
    <>
      <button>Somewhere</button>
      <input aria-label="A field" />
      <div contentEditable suppressContentEditableWarning aria-label="A doc" tabIndex={0} />
      <div role="dialog" aria-label="A layer">
        <button>In a layer</button>
      </div>
      <div
        aria-label="An editor"
        tabIndex={0}
        onKeyDown={(event) => {
          // An editor with a use of its own for the key, as a doc has for Cmd + K (it makes a link).
          if (event.key === "k") event.preventDefault();
        }}
      />
    </>
  );
}
const setup = () => {
  const actions = { settings: vi.fn(), chatList: vi.fn(), commands: vi.fn(), panel: vi.fn(), search: vi.fn(), keysList: vi.fn() };
  render(<Keys actions={actions} />);
  return actions;
};

describe("the keys that work from anywhere", () => {
  it("Cmd or Ctrl + K opens the command menu, whatever has focus", () => {
    const actions = setup();
    fireEvent.keyDown(screen.getByRole("button", { name: "Somewhere" }), { key: "k", ctrlKey: true });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "A field" }), { key: "k", metaKey: true });
    fireEvent.keyDown(screen.getByRole("button", { name: "In a layer" }), { key: "K", ctrlKey: true });
    expect(actions.commands).toHaveBeenCalledTimes(3);
    // Not with Shift or Alt, which are other shortcuts, and not K alone.
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true, altKey: true });
    fireEvent.keyDown(document.body, { key: "k" });
    expect(actions.commands).toHaveBeenCalledTimes(3);
  });

  it("Cmd or Ctrl + period shows or hides the chat's context panel, even from a field, and not with Shift", () => {
    const actions = setup();
    fireEvent.keyDown(screen.getByRole("button", { name: "Somewhere" }), { key: ".", metaKey: true });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "A field" }), { key: ".", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: ".", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: "." });
    expect(actions.panel).toHaveBeenCalledTimes(2);
  });

  it("leaves alone a key that something on the page has already used", () => {
    const actions = setup();
    fireEvent.keyDown(screen.getByLabelText("An editor"), { key: "k", ctrlKey: true });
    expect(actions.commands).not.toHaveBeenCalled();
  });

  it("in a doc, Cmd or Ctrl + K makes a link only of selected text, and is the command menu otherwise (Warpcore 5)", () => {
    const actions = setup();
    const doc = screen.getByLabelText("A doc");
    doc.textContent = "Some words";
    // The editor takes the key for itself, as BlockNote does.
    doc.addEventListener("keydown", (event) => event.key === "k" && event.preventDefault());
    window.getSelection()!.collapse(doc.firstChild!, 2);
    fireEvent.keyDown(doc, { key: "k", metaKey: true });
    expect(actions.commands).toHaveBeenCalledTimes(1);
    window.getSelection()!.setBaseAndExtent(doc.firstChild!, 0, doc.firstChild!, 4);
    fireEvent.keyDown(doc, { key: "k", metaKey: true });
    expect(actions.commands).toHaveBeenCalledTimes(1);
    window.getSelection()!.removeAllRanges();
  });

  it("/ goes to Search and ? opens the keys list, and the browser doesn't get the key", () => {
    const actions = setup();
    const slash = fireEvent.keyDown(screen.getByRole("button", { name: "Somewhere" }), { key: "/" });
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(actions.search).toHaveBeenCalledTimes(1);
    expect(actions.keysList).toHaveBeenCalledTimes(1);
    // fireEvent answers false when the key was taken.
    expect(slash).toBe(false);
  });

  it("/ and ? are letters in a field or a doc, and a layer keeps its own keys", () => {
    const actions = setup();
    for (const where of [screen.getByRole("textbox", { name: "A field" }), screen.getByLabelText("A doc"), screen.getByRole("button", { name: "In a layer" })]) {
      expect(fireEvent.keyDown(where, { key: "/" })).toBe(true);
      fireEvent.keyDown(where, { key: "?", shiftKey: true });
    }
    expect(actions.search).not.toHaveBeenCalled();
    expect(actions.keysList).not.toHaveBeenCalled();
  });

  it("still opens Settings and the chat list", () => {
    const actions = setup();
    fireEvent.keyDown(document.body, { key: ",", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "\\", metaKey: true });
    expect(actions.settings).toHaveBeenCalledTimes(1);
    expect(actions.chatList).toHaveBeenCalledTimes(1);
  });
});

describe("the name of the key shortcuts are held with", () => {
  it.each([
    ["MacIntel", "Cmd"],
    ["iPad", "Cmd"],
    ["Win32", "Ctrl"],
    ["Linux x86_64", "Ctrl"],
  ])("on %s it is %s", (platform, key) => {
    vi.stubGlobal("navigator", { platform });
    expect(modKey()).toBe(key);
  });
});
