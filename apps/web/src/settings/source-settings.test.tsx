import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UndoToaster } from "../shell/undo";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../chat/api";
import { RiskBars, SourceSettings } from "./source-settings";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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

  const withToasts = () =>
    render(
      <>
        <SourceSettings />
        <UndoToaster />
      </>,
    );

  it("removes one at once, and Undo keeps it, without ever asking the server", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [source], keysAllowed: true });
    const remove = vi.spyOn(api, "removeSource").mockResolvedValue(undefined);
    withToasts();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Work GitLab" }));
    expect(screen.queryByText("Work GitLab")).toBeNull();
    expect(await screen.findByText("Removed Work GitLab")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Work GitLab")).toBeVisible();
    act(() => void toast.dismiss());
    await act(async () => {});
    expect(remove).not.toHaveBeenCalled();
  });

  it("removes it on the server once Undo has passed", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [source], keysAllowed: true });
    const remove = vi.spyOn(api, "removeSource").mockResolvedValue(undefined);
    withToasts();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Work GitLab" }));
    await screen.findByText("Removed Work GitLab");
    expect(remove).not.toHaveBeenCalled();
    act(() => void toast.dismiss());
    await waitFor(() => expect(remove).toHaveBeenCalledWith(source.id));
  });
});
