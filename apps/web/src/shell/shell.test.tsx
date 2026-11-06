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
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Conversation"]);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("has one place, active, in the pivot", () => {
    setViewport(1440, 900);
    render(<Shell />);
    const places = screen.getByRole("navigation", { name: "Places" });
    expect(within(places).getByRole("button", { name: "Conversations" })).toHaveAttribute("aria-current", "page");
    expect(within(places).queryByRole("button", { name: "Canvas" })).toBeNull();
    expect(within(places).queryByRole("button", { name: "Tasks" })).toBeNull();
  });

  it("has nothing floating over a phone's content while there's nowhere else to go", () => {
    setViewport(390, 844);
    render(<Shell />);
    expect(screen.queryByRole("navigation", { name: "Places" })).toBeNull();
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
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
