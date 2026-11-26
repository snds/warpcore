import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutomationRun } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useReminders } from "./reminders";

afterEach(() => vi.restoreAllMocks());

const run: AutomationRun = {
  id: "00000000-0000-4000-8000-0000000000a1",
  automationId: "00000000-0000-4000-8000-0000000000b1",
  kind: "reminder",
  title: "Check the chili",
  outcome: "reminded",
  message: "Check the chili",
  at: "2026-11-27T17:00:00.000Z",
  sessionId: null,
  taskId: null,
  seenAt: null,
};

describe("useReminders (TH.6)", () => {
  it("keeps a cleared reminder hidden when a read that left earlier still lists it", async () => {
    const reads = vi.spyOn(api, "automationRuns").mockResolvedValue([run]);
    vi.spyOn(api, "seenAutomationRun").mockResolvedValue(undefined);
    const { result } = renderHook(() => useReminders());
    await waitFor(() => expect(result.current.runs).toHaveLength(1));
    act(() => result.current.dismiss(run.id));
    expect(result.current.runs).toHaveLength(0);
    // The person comes back to the page: a read still lists it, as the server hadn't marked it yet.
    await act(async () => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
    expect(result.current.runs).toHaveLength(0);
  });

  it("brings it back if marking it seen fails", async () => {
    vi.spyOn(api, "automationRuns").mockResolvedValue([run]);
    vi.spyOn(api, "seenAutomationRun").mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useReminders());
    await waitFor(() => expect(result.current.runs).toHaveLength(1));
    act(() => result.current.dismiss(run.id));
    await waitFor(() => expect(result.current.runs).toHaveLength(1));
  });
});
