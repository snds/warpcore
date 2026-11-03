import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Shell } from "./shell";

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ identity: { email: "sean@example.com", sub: "u1" } }), { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const regions = () => screen.queryAllByRole("region").map((r) => r.getAttribute("data-slot"));

describe("Shell", () => {
  it("shows all three slots on the ultrawide", () => {
    setViewport(5120, 2160);
    render(<Shell />);
    expect(regions()).toEqual(["conversation", "canvas", "tasks"]);
  });

  it("shows one slot and bottom tabs on a phone, and switches on tap", () => {
    setViewport(390, 844);
    render(<Shell />);
    expect(regions()).toEqual(["conversation"]);
    fireEvent.click(screen.getByRole("button", { name: "Tasks" }));
    expect(regions()).toEqual(["tasks"]);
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
