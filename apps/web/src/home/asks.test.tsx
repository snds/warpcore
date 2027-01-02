import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASK_WAIT_MS, askPart } from "./asks";

const Full = () => <button>Allow once</button>;
const plain = <a href="/tasks/1">Reply</a>;

describe("a row that asks, on Home", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("draws in full once its code is here, and at once after that", async () => {
    const part = askPart(async () => Full);
    render(<part.Row instead={plain} />);
    expect(screen.queryByText("Reply")).toBeNull();
    await act(async () => {});
    expect(screen.getByText("Allow once")).toBeTruthy();
    cleanup();
    render(<part.Row instead={plain} />);
    expect(screen.getByText("Allow once")).toBeTruthy();
  });

  it("shows the plain row when its code can't load, and tries again on the next visit", async () => {
    const load = vi.fn<() => Promise<typeof Full>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(Full);
    const part = askPart(load);
    await part.settle();
    render(<part.Row instead={plain} />);
    expect(screen.getByText("Reply")).toBeTruthy();
    cleanup();
    await part.settle();
    await act(async () => {});
    render(<part.Row instead={plain} />);
    expect(screen.getByText("Allow once")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("stays plain when its code comes too late, so nothing moves", async () => {
    let come = (_: typeof Full) => {};
    const part = askPart(() => new Promise<typeof Full>((done) => (come = done)));
    render(<part.Row instead={plain} />);
    await act(() => vi.advanceTimersByTimeAsync(ASK_WAIT_MS));
    expect(screen.getByText("Reply")).toBeTruthy();
    await act(async () => come(Full));
    expect(screen.getByText("Reply")).toBeTruthy();
  });
});
