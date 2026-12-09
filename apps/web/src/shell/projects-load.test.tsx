import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectsChanged, useProjectsLoad } from "./projects";

// The Projects page and a project's page say when projects couldn't load (screen briefs SCR-projects, SCR-project).
describe("reading the projects", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says the read failed, then clears it when Try again succeeds", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(new Response(JSON.stringify({ projects: [] })));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useProjectsLoad([]));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.projects).toEqual([]);
    act(() => projectsChanged());
    await waitFor(() => expect(result.current.failed).toBe(false));
  });

  it("counts a refused answer as a failure, not as no projects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 500 })));
    const { result } = renderHook(() => useProjectsLoad([]));
    await waitFor(() => expect(result.current.failed).toBe(true));
  });
});
