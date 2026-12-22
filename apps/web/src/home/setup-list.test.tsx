import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@warpcore/contracts";
import { forgetSetupProjects, SetupList, setupSteps } from "./setup-list";
import { SETUP_KEY } from "./setup-answered";
import { CONNECTORS_CHANGED } from "../shell/ftu-setup";

const project = (over: Partial<Project> = {}): Project =>
  ({ id: "00000000-0000-4000-8000-0000000000c1", name: "Warpcore", folder: "warpcore", unsorted: false, partition: "personal", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", archived: false, ...over }) as Project;

// A remote the projects contract accepts.
const REPO = { remote: "https://github.com/snds/warpcore.git", baseRef: "main" } as NonNullable<Project["repos"]>[number];
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const linearIs = (state: string) => ({ connectors: [{ id: "linear", name: "Linear", usedBy: "", state, expiresAt: null, daysLeft: null }], apps: [] });
/** The server: projects, and Linear's sign-in. Both can change between reads. */
const server = { projects: [] as Project[], linear: "needs_signin" };
const answer = (projects: Project[]) => {
  server.projects = projects;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input instanceof Request ? input.url : input).includes("/connectors") ? json(linearIs(server.linear)) : json({ projects: server.projects }),
  );
};

beforeEach(() => {
  server.linear = "needs_signin";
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
    const done = setupSteps([project({ repos: [{ remote: "git@x:y.git", baseRef: "main" }] as Project["repos"], })], { phone: true, standalone: true, linearSignedIn: true });
    expect(done).toMatchObject({ project: true, repo: true, linear: true, install: true });
  });
});

describe("G10: the setup list on Home", () => {
  it("shows what's left once the projects are read, and Hide keeps it gone", async () => {
    answer([]);
    render(<SetupList />);
    expect(await screen.findByRole("region", { name: "Get started" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New project" })).toBeTruthy();
    // It goes on a project, so it waits for one.
    expect(screen.queryByText("Add a repo")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("region", { name: "Get started" })).toBeNull();
    expect(localStorage.getItem(SETUP_KEY)).toBe("hidden");
  });

  it("ticks Connect Linear from the sign-in in Settings, live, without a project using it yet", async () => {
    answer([project({ repos: [REPO] })]);
    render(<SetupList />);
    expect(await screen.findByRole("link", { name: "Connect Linear" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Connect Linear" }).getAttribute("href")).toBe("/settings/connectors");
    server.linear = "connected";
    await new Promise((r) => setTimeout(r, 600));
    window.dispatchEvent(new Event(CONNECTORS_CHANGED));
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: "Get started" })?.textContent ?? null).toBeNull());
    // Finished is for good.
    expect(localStorage.getItem(SETUP_KEY)).toBe("done");
  });

  it("checks again when the window comes back, for a change made elsewhere", async () => {
    answer([]);
    render(<SetupList />);
    expect(await screen.findByRole("button", { name: "New project" })).toBeTruthy();
    server.projects = [project({})];
    await new Promise((r) => setTimeout(r, 600));
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "New project" })).toBeNull());
    expect(screen.getByRole("region", { name: "Get started" })).toBeTruthy();
  });

  it("doesn't take a project's own Linear setting, on from the start, for a sign-in", async () => {
    answer([project({ repos: [REPO], linear: true })]);
    render(<SetupList />);
    expect(await screen.findByRole("link", { name: "Connect Linear" })).toBeTruthy();
  });

  it("goes once every step is done", async () => {
    server.linear = "connected";
    const fetched = answer([project({ repos: [REPO], linear: true })]);
    render(<SetupList />);
    await vi.waitFor(() => expect(fetched).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("region", { name: "Get started" })).toBeNull();
    expect(localStorage.getItem(SETUP_KEY)).toBe("done");
  });
});
