import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixWords } from "./fix-words";
import { closeOffer, openSynapse, openWorkspaceItem, PATIENCE_MS, SYNAPSE_UPKEEP, synapsePlace, useOfferedItem } from "./open-item";

const ITEM = { kind: "proposals", title: "4 fixes to review", link: "sy-app://health?tab=fixes" };
let clicked: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.getAttribute("href")!);
  });
});
afterEach(() => {
  act(() => closeOffer());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("opening one of Synapse's items", () => {
  it("goes straight to the item, and offers nothing once Synapse comes forward", async () => {
    const { result } = renderHook(() => useOfferedItem());
    const done = openWorkspaceItem(ITEM);
    window.dispatchEvent(new Event("blur"));
    await act(() => done);
    expect(clicked).toEqual([ITEM.link]);
    act(() => void vi.advanceTimersByTime(PATIENCE_MS * 2));
    expect(result.current).toBeNull();
  });

  it("offers a fix here when the desktop app says Synapse isn't installed", async () => {
    const { result } = renderHook(() => useOfferedItem());
    const done = openWorkspaceItem(ITEM);
    window.dispatchEvent(new Event("warpcore:synapse-missing"));
    await act(() => done);
    expect(result.current).toEqual(ITEM);
  });

  it("takes nothing happening in a browser as no Synapse", async () => {
    const opened = openSynapse(ITEM.link);
    vi.advanceTimersByTime(PATIENCE_MS);
    expect(await opened).toBe(false);
  });

  it("never tries on a phone", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(await openSynapse(ITEM.link)).toBe(false);
    expect(clicked).toEqual([]);
  });

  it("opens upkeep for an item with no link, or a link that isn't Synapse's", async () => {
    for (const link of [null, "https://example.com"]) {
      const done = openWorkspaceItem({ ...ITEM, link });
      window.dispatchEvent(new Event("warpcore:synapse-opened"));
      await act(() => done);
    }
    expect(clicked).toEqual([SYNAPSE_UPKEEP, SYNAPSE_UPKEEP]);
  });
});

it("names the page a link opens, so the button can say where it goes", () => {
  expect(synapsePlace("sy-app://health")).toBe("Checks in Synapse");
  expect(synapsePlace("sy-app://health?tab=fixes")).toBe("Fixes in Synapse");
  expect(synapsePlace("sy-app://harnesses?tab=review")).toBe("Harnesses in Synapse");
  expect(synapsePlace("sy-app://settings?section=access")).toBe("Settings in Synapse");
  // A page it doesn't know by name, and no link at all: only the app.
  expect(synapsePlace("sy-app://health?tab=digest")).toBe("Synapse");
  expect(synapsePlace(null)).toBe("Synapse");
});

describe("the chat's request when Synapse isn't here", () => {
  it("asks for Synapse's kind of fix, and for a yes before any change", () => {
    const words = fixWords({ kind: "checks", title: "9 checks need a fix" }, "brain");
    expect(words.split("\n")[0]).toBe("Fix the problems in my workspace");
    expect(words).toContain('"9 checks need a fix"');
    expect(words).toContain("Before changing anything");
    expect(words).toContain('called "brain"');
  });

  it("says what an item of another kind is about", () => {
    expect(fixWords({ kind: "backup", title: "Backup failed", detail: "Check the disk" })).toContain('"Backup failed" (Check the disk)');
  });
});
