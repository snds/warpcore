import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { Shell } from "./shell";

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ identity: { email: "sean@example.com", sub: "u1" } }), { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Shell", () => {
  it.each([
    ["ultrawide", 5120, 2160],
    ["laptop", 1440, 900],
    ["iPad", 1180, 820],
    ["phone", 390, 844],
  ])("shows the conversation alone on a %s, with nothing to resize", (_, width, height) => {
    setViewport(width, height);
    render(<Shell />);
    // The toasts have a region of their own, empty until there is something to undo.
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")).filter((l) => !l?.startsWith("Notifications"))).toEqual(["Conversation"]);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("has two places in the pivot, with one active", () => {
    setViewport(1440, 900);
    render(<Shell />);
    const places = screen.getByRole("navigation", { name: "Places" });
    expect(within(places).getByRole("button", { name: "Conversations" })).toHaveAttribute("aria-current", "page");
    expect(within(places).getByRole("button", { name: "Library" })).not.toHaveAttribute("aria-current");
    expect(within(places).queryByRole("button", { name: "Canvas" })).toBeNull();
  });

  it("puts the places in the capsule on a phone", () => {
    setViewport(390, 844);
    render(<Shell />);
    const places = screen.getByRole("navigation", { name: "Places" });
    expect(places.getAttribute("data-slot")).toBe("app-frame-nav");
    expect(within(places).getByRole("button", { name: "Library" })).toBeInTheDocument();
  });

  it("shows the signed-in viewer from the API", async () => {
    setViewport(1440, 900);
    render(<Shell />);
    expect(await screen.findByText("sean@example.com")).toBeInTheDocument();
  });

  it("says when nobody is signed in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    setViewport(1440, 900);
    render(<Shell />);
    expect(await screen.findByText("Not signed in")).toBeInTheDocument();
  });
});
