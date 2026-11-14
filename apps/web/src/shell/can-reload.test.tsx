import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { canReloadNow, holdReload, reloadHolds, useReloadHold } from "./can-reload";

afterEach(() => {
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
});

describe("canReloadNow", () => {
  it("says yes when nothing is in the way", () => {
    expect(canReloadNow()).toBe(true);
    expect(reloadHolds()).toEqual([]);
  });

  it("says no while something holds work, and yes again once it lets go", () => {
    let streaming = true;
    const release = holdReload(() => (streaming ? "a reply is being written" : null));
    expect(canReloadNow()).toBe(false);
    expect(reloadHolds()).toEqual(["a reply is being written"]);
    streaming = false;
    expect(canReloadNow()).toBe(true);
    streaming = true;
    release();
    expect(canReloadNow()).toBe(true);
  });

  it("treats a hold that throws as held", () => {
    const release = holdReload(() => {
      throw new Error("no storage");
    });
    expect(canReloadNow()).toBe(false);
    release();
  });

  it("says no while someone is typing in a field", () => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.focus();
    expect(canReloadNow()).toBe(false);
    box.blur();
    expect(canReloadNow()).toBe(true);
  });

  it("says no with a dialog open", () => {
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    expect(reloadHolds()).toEqual(["a dialog is open"]);
  });

  it("says no with an editor on the page, focused or not: a live doc's edits may not have reached the server", () => {
    const editor = document.body.appendChild(document.createElement("div"));
    editor.setAttribute("contenteditable", "true");
    expect(reloadHolds()).toEqual(["an editor is open"]);
    // A doc that's only being read holds nothing.
    editor.setAttribute("contenteditable", "false");
    expect(canReloadNow()).toBe(true);
  });

  it("says no on Settings and Spend, whose forms are saved nowhere", () => {
    window.history.replaceState(null, "", "/settings/providers");
    expect(canReloadNow()).toBe(false);
    window.history.replaceState(null, "", "/spend");
    expect(canReloadNow()).toBe(false);
    window.history.replaceState(null, "", "/c/settings-of-mine");
    expect(canReloadNow()).toBe(true);
  });
});

describe("useReloadHold", () => {
  function Holds({ held }: { held: boolean }) {
    useReloadHold("an upload is running", held);
    return null;
  }

  it("holds while it's told to, and lets go when it changes or leaves the screen", () => {
    const view = render(<Holds held />);
    expect(reloadHolds()).toEqual(["an upload is running"]);
    view.rerender(<Holds held={false} />);
    expect(canReloadNow()).toBe(true);
    view.rerender(<Holds held />);
    expect(canReloadNow()).toBe(false);
    view.unmount();
    expect(canReloadNow()).toBe(true);
  });
});
