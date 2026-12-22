import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceProject } from "@warpcore/contracts/this-computer";
import { ViewerProvider } from "../shell/status";
import { forgetSetupProjects } from "./setup-list";
import { OFFER_KEY, WorkspaceOffer } from "./workspace-offer";

const found = (name: string, over: Partial<WorkspaceProject> = {}): WorkspaceProject => ({ folder: `07-projects/${name}`, name, repo: { name: `ana/${name}`, folder: `~/Projects/${name}` }, notes: true, work: false, ...over });
const FOUR = [found("warpcore"), found("synapse"), found("home-server", { repo: null }), found("portal", { work: true })];

let asked: string[] | null = null;
const server = (projects: WorkspaceProject[], add = 200) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (init?.method === "POST") {
      asked = JSON.parse(String(init.body)).folders;
      return Response.json(add === 200 ? { projects: [] } : { error: { code: "internal", message: "no" } }, { status: add });
    }
    if (url.includes("/this-computer/projects")) return Response.json({ projects });
    if (url.includes("/connectors")) return Response.json({ connectors: [], apps: [] });
    if (url.includes("/imports")) return Response.json({ imports: [] });
    return Response.json({ projects: [] });
  });
const show = () =>
  render(
    <ViewerProvider value="you@this-computer.local">
      <WorkspaceOffer />
    </ViewerProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  forgetSetupProjects();
  asked = null;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Home's offer of a workspace's projects", () => {
  it("adds them all in one step, then Get started takes its place", async () => {
    server(FOUR);
    show();
    expect(await screen.findByRole("heading", { name: "Your workspace has 4 projects" })).toBeInTheDocument();
    expect(screen.getByText("Repo in ~/Projects/warpcore · Notes found")).toBeInTheDocument();
    expect(screen.queryByText("portal")).toBeNull();
    expect(screen.queryByRole("region", { name: "Get started" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add 4 projects" }));
    expect(await screen.findByRole("region", { name: "Get started" })).toBeInTheDocument();
    expect(asked).toHaveLength(4);
    expect(localStorage.getItem(OFFER_KEY)).toBe("done");
  });

  it("adds only the ones left ticked, and marks a work project", async () => {
    server(FOUR);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Show all 4" }));
    expect(screen.getByText("Work")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "synapse" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 3 projects" }));
    await waitFor(() => expect(asked).toEqual(["07-projects/warpcore", "07-projects/home-server", "07-projects/portal"]));
  });

  it("Pick later keeps a row in Get started that brings it back", async () => {
    server(FOUR);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Pick later" }));
    expect(await screen.findByText("Add your workspace's projects")).toBeInTheDocument();
    expect(screen.queryByText("Make a project")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("button", { name: "Add 4 projects" })).toBeInTheDocument();
  });

  it("says when adding fails, and can be tried again", async () => {
    server(FOUR, 500);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add 4 projects" }));
    expect(await screen.findByText("They weren't all added")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 4 projects" })).toBeEnabled();
  });

  it("shows Get started alone when there's nothing to offer", async () => {
    server([]);
    show();
    expect(await screen.findByText("Make a project")).toBeInTheDocument();
    expect(screen.getByText("The code a project is about.")).toBeInTheDocument();
  });
});
