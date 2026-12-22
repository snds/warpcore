import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Setup } from "./setup";
import { standInHost } from "./stand-in";

afterEach(cleanup);

const rail = () => within(screen.getByRole("navigation", { name: "Setup steps" }));
const type = (words: string) => fireEvent.change(screen.getByRole("textbox", { name: "Server address" }), { target: { value: words } });

describe("the setup window", () => {
  it("connects to a server: checks it, keeps it, and opens Warpcore", async () => {
    const host = standInHost();
    const save = vi.spyOn(host, "save");
    const finish = vi.spyOn(host, "finish");
    render(<Setup host={host} />);
    const on = await screen.findByRole("button", { name: "Continue" });
    expect(on).toBeDisabled();
    type("warpcore.example.com");
    fireEvent.click(on);
    const title = await screen.findByRole("heading", { name: "Warpcore is ready" });
    await waitFor(() => expect(title).toHaveFocus());
    expect(save).toHaveBeenCalledWith({ home: "server", serverUrl: "https://warpcore.example.com" });
    expect(screen.getByText("warpcore.example.com")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Warpcore" }));
    await waitFor(() => expect(finish).toHaveBeenCalledOnce());
  });

  it("says what's wrong with a server in the field, marks the step, and clears both on a change", async () => {
    render(<Setup host={standInHost({}, { server: { ok: false, why: "not-warpcore" } })} />);
    await screen.findByRole("button", { name: "Continue" });
    type("example.com");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/it isn't Warpcore/)).toBeInTheDocument();
    expect(rail().getAllByRole("listitem")[0]).toHaveTextContent("Welcome, needs a fix");
    type("example.org");
    expect(screen.queryByText(/it isn't Warpcore/)).toBeNull();
    expect(rail().getAllByRole("listitem")[0]).toHaveTextContent(/^Welcome$/);
  });

  it("goes Back by the button and by the rail, with the address still there", async () => {
    render(<Setup host={standInHost({ home: "server", serverUrl: "https://warpcore.example.com/" })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Warpcore is ready" });
    fireEvent.click(rail().getByRole("button", { name: "Welcome, done" }));
    expect(screen.getByRole("textbox", { name: "Server address" })).toHaveValue("https://warpcore.example.com/");
  });

  it("offers this computer only when the build can run there, and then names all five steps", async () => {
    const { unmount } = render(<Setup host={standInHost()} />);
    expect(await screen.findByRole("radio", { name: "Set up on this computer" })).toHaveAttribute("aria-disabled", "true");
    unmount();
    render(<Setup host={standInHost({ canRunHere: true })} />);
    await screen.findByRole("radio", { name: "Set up on this computer" });
    expect(rail().getAllByRole("listitem").map((it) => it.textContent)).toEqual(["Welcome", "Workspace", "Models", "Tools", "Ready"]);
  });

  it("shows the whole report first, says what was taken out, and keeps the note when the browser doesn't open", async () => {
    const host = standInHost();
    const report = vi.spyOn(host, "report").mockRejectedValueOnce(new Error("no browser"));
    render(<Setup host={host} />);
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Report a problem" }));
    expect(await dialog.findByText("[key removed]")).toBeInTheDocument();
    const note = dialog.getByRole("textbox", { name: /What were you doing/ });
    fireEvent.change(note, { target: { value: "Setting up" } });
    fireEvent.click(dialog.getByRole("button", { name: "Open issue" }));
    expect(await dialog.findByText("Your browser didn't open.")).toBeInTheDocument();
    expect(note).toHaveValue("Setting up");
    fireEvent.click(dialog.getByRole("button", { name: "Open issue" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(report).toHaveBeenLastCalledWith("Setting up");
  });

  it("offers Try again and a report when the computer doesn't answer", async () => {
    const host = standInHost();
    vi.spyOn(host, "status").mockRejectedValueOnce(new Error("no"));
    render(<Setup host={host} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Welcome to Warpcore" })).toBeInTheDocument();
  });
});
