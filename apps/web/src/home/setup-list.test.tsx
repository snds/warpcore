import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@warpcore/contracts";
import { forgetSetupProjects, SETUP_KEY, SetupList, setupSteps } from "./setup-list";

const project = (over: Partial<Project> = {}): Project =>
  ({ id: "00000000-0000-4000-8000-0000000000c1", name: "Warpcore", folder: "warpcore", unsorted: false, partition: "personal", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", archived: false, ...over }) as Project;

const answer = (projects: Project[]) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ projects }), { status: 200, headers: { "content-type": "application/json" } }));

beforeEach(() => {
  localStorage.removeItem(SETUP_KEY);
  forgetSetupProjects();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("G10: the setup steps", () => {
  it("tick themselves from what the projects say", () => {
    expect(setupSteps([], { phone: false, standalone: false })).toMatchObject({ project: false, repo: false, linear: false, install: null });
    const done = setupSteps([project({ repos: [{ remote: "git@x:y.git", baseRef: "main" }] as Project["repos"], linear: true })], { phone: true, standalone: true });
    expect(done).toMatchObject({ project: true, repo: true, linear: true, install: true });
  });
});

describe("G10: the setup list on Home", () => {
  it("shows what's left once the projects are read, and Hide keeps it gone", async () => {
    answer([]);
    render(<SetupList />);
    expect(await screen.findByRole("region", { name: "Set up Warpcore" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New project" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("region", { name: "Set up Warpcore" })).toBeNull();
    expect(localStorage.getItem(SETUP_KEY)).toBe("hidden");
  });

  it("goes once every step is done", async () => {
    const fetched = answer([project({ repos: [{ remote: "git@x:y.git", baseRef: "main" }] as Project["repos"], linear: true })]);
    render(<SetupList />);
    await vi.waitFor(() => expect(fetched).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Set up Warpcore" })).toBeNull();
  });
});
