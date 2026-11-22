import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ARTIFACT_WAIT_MS, ArtifactFrame } from "./artifact-frame";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("an artifact whose host is down (T4.9)", () => {
  it("says so with Try again instead of staying empty, and Try again puts the frame back", () => {
    vi.useFakeTimers();
    render(<ArtifactFrame html="<p>hi</p>" title="Chart" origin="https://artifacts.example" />);
    expect(screen.getByTestId("artifact-frame")).toBeTruthy();
    act(() => vi.advanceTimersByTime(ARTIFACT_WAIT_MS - 1));
    expect(screen.queryByText("Artifact unavailable")).toBeNull();
    act(() => vi.advanceTimersByTime(2));
    expect(screen.getByText("Artifact unavailable")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByTestId("artifact-frame")).toBeTruthy();
  });
});
