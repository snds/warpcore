import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../chat/api";
import type { UndoToast } from "../shell/toasts";
import { RiskBars, SourceSettings } from "./source-settings";

// The shell's toasts are tested in the browser (e2e/notices.e2e.ts, e2e/sources.e2e.ts). Here: what
// Settings offers in one, and what Undo and the end of its time do.
const offered: UndoToast[] = [];
vi.mock("../shell/toasts", () => ({ useUndoToast: () => (undo: UndoToast) => void offered.push(undo) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  offered.length = 0;
});

const source = { id: "11111111-1111-4111-8111-111111111111", name: "Work GitLab", url: "https://gitlab.example.com/", projects: ["client"], keyHeader: "PRIVATE-TOKEN", createdAt: new Date(0).toISOString() };

describe("risk bars", () => {
  it("say the risk to a screen reader, and fill to match", () => {
    render(<RiskBars risk={2} />);
    const bars = screen.getByRole("img", { name: "Medium risk" });
    expect(bars.dataset.risk).toBe("2");
  });
});

describe("download sources", () => {
  it("lists npm first, then each source, with what raises its risk", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [source], keysAllowed: true });
    render(<SourceSettings />);
    expect(await screen.findByText("Work GitLab")).toBeTruthy();
    expect(screen.getByText("npm registry")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Higher risk" })).toBeTruthy();
    expect(screen.getByText("Your key")).toBeTruthy();
    expect(screen.getByText("Whole host")).toBeTruthy();
    expect(screen.getByText("client")).toBeTruthy();
  });

  it("previews the risk while adding, and sends the key only in the body", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [], keysAllowed: true });
    const create = vi.spyOn(api, "createSource").mockResolvedValue(source);
    render(<SourceSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a source" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Archives" } });
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "https://codeload.github.com/snds" } });
    const form = within(screen.getByRole("form", { name: "Add a source" }));
    expect(form.getByRole("img", { name: "Low risk" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a key" }));
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "secret-value" } });
    expect(form.getByRole("img", { name: "Medium risk" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]?.[0]).toEqual({ name: "Archives", url: "https://codeload.github.com/snds", projects: [], key: { header: "Authorization", value: "secret-value" } });
  });

  it("offers no key when the server can't keep one", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [], keysAllowed: false });
    render(<SourceSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a source" }));
    expect(screen.queryByRole("button", { name: "Add a key" })).toBeNull();
  });

  it("removes one at once, and Undo in its toast keeps it, without ever asking the server", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [source], keysAllowed: true });
    const remove = vi.spyOn(api, "removeSource").mockResolvedValue(undefined);
    render(<SourceSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Work GitLab" }));
    expect(screen.queryByText("Work GitLab")).toBeNull();
    // The toast names it, and takes the focus Remove had.
    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatchObject({ what: "Removed Work GitLab", takeFocus: true });
    act(() => offered[0]!.undo());
    expect(screen.getByText("Work GitLab")).toBeVisible();
    expect(remove).not.toHaveBeenCalled();
  });

  it("removes it on the server once Undo has passed", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [source], keysAllowed: true });
    const remove = vi.spyOn(api, "removeSource").mockResolvedValue(undefined);
    render(<SourceSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Work GitLab" }));
    expect(remove).not.toHaveBeenCalled();
    await act(async () => offered[0]!.done?.());
    expect(remove).toHaveBeenCalledWith(source.id);
  });

  it("leaving Settings while Undo waits keeps both: Undo still works, and the removal waits for its time", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [source], keysAllowed: true });
    const remove = vi.spyOn(api, "removeSource").mockResolvedValue(undefined);
    const first = render(<SourceSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Work GitLab" }));
    first.unmount();
    expect(remove).not.toHaveBeenCalled();
    // Back in Settings before the time is up: the row is still away.
    render(<SourceSettings />);
    expect(await screen.findByText("npm registry")).toBeVisible();
    expect(screen.queryByText("Work GitLab")).toBeNull();
    await act(async () => offered[0]!.done?.());
    expect(remove).toHaveBeenCalledWith(source.id);
  });
});
