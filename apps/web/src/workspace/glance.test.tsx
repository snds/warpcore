import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceOnHome, WorkspacePage } from "./glance";

const answer = (glance: unknown) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(JSON.stringify({ glance }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

const GLANCE = {
  app: "Synapse",
  workspace: "brain",
  locked: false,
  state: { dot: "urgent", words: "Needs a fix" },
  forYou: [
    {
      tone: "urgent",
      kind: "signin",
      title: "Linear sign-in ends soon",
      detail: "Reconnect on a computer",
      endsAt: Date.UTC(2026, 11, 25, 12) / 1000,
    },
    {
      tone: "review",
      kind: "proposals",
      count: 2,
      title: "2 fixes to review",
      detail: "Drafted by Synapse",
    },
  ],
  handled: 3,
  devices: [
    { name: "Voyager-2", phone: false, this: true },
    { name: "iPhone", phone: true, this: false },
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Synapse tray design G13: the Workspace section", () => {
  it("adds Synapse's items and its Workspace row to Home", async () => {
    answer(GLANCE);
    render(<WorkspaceOnHome />);
    expect(await screen.findByText("2 fixes to review")).toBeTruthy();
    expect(screen.getByText(/Linear sign-in ends Dec 2[45]/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Needs a fix/ }).getAttribute("href"),
    ).toBe("/workspace");
  });

  it("shows the state, what was handled, and the devices", async () => {
    answer(GLANCE);
    render(<WorkspacePage />);
    expect(await screen.findByText("Handled 3 things")).toBeTruthy();
    expect(screen.getByText("Voyager-2")).toBeTruthy();
    expect(screen.getByText("Phone")).toBeTruthy();
  });

  it("says Synapse isn't connected when there's no glance", async () => {
    answer(null);
    render(<WorkspacePage />);
    expect(await screen.findByText("Synapse isn't connected")).toBeTruthy();
  });
});
