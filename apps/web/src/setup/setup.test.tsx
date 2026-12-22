import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Setup } from "./setup";
import type { SetupHost } from "./host";
import { FOUND, standInHost } from "./stand-in";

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
    await waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith(true));
  });

  it("opens at login only as the switch says, off to start when Synapse opens then", async () => {
    const host = standInHost({ canRunHere: true, openAtLogin: false });
    const finish = vi.spyOn(host, "finish");
    render(<Setup host={host} />);
    for (let step = 0; step < 4; step++) {
      await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      await waitFor(() => expect(screen.queryByRole("button", { name: "Continue" })?.getAttribute("aria-busy") ?? null).not.toBe("true"));
      await new Promise((r) => setTimeout(r, 20));
    }
    const at = await screen.findByRole("switch", { name: "Open Warpcore at login" });
    expect(at).not.toBeChecked();
    fireEvent.click(at);
    fireEvent.click(screen.getByRole("button", { name: "Open Warpcore" }));
    await waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith(true));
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

describe("the Workspace step", () => {
  const start = async (host: SetupHost) => {
    render(<Setup host={host} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Where your work lives" });
  };
  const here = (answers: Parameters<typeof standInHost>[1] = {}, platform: "mac" | "windows" = "mac") => standInHost({ canRunHere: true, platform }, answers);
  const on = () => screen.getByRole("button", { name: "Continue" });

  it("asks once by itself, then shows what it found with the best one picked and each one's whole path", async () => {
    const host = here();
    const ask = vi.spyOn(host, "allowFolders");
    const save = vi.spyOn(host, "saveWorkspace");
    await start(host);
    const best = await screen.findByRole("radio", { name: "Documents › workspace" });
    expect(ask).toHaveBeenCalledOnce();
    expect(best).toBeChecked();
    expect(best).toHaveAccessibleDescription(/14 projects · 9 skills · also used by Synapse.*Best match/);
    for (const it of FOUND) expect(screen.getByText(it.path)).toHaveClass("type-code-inline");
    fireEvent.click(screen.getByRole("radio", { name: "iCloud Drive › workspace-old" }));
    fireEvent.click(on());
    await waitFor(() => expect(save).toHaveBeenCalledWith(FOUND[1]!.path));
    await waitFor(() => expect(rail().getAllByRole("listitem")[1]).toHaveTextContent("Workspace, done"));
  });

  it("brings the request back when it was closed", async () => {
    const host = here();
    vi.spyOn(host, "allowFolders").mockResolvedValueOnce(false);
    const find = vi.spyOn(host, "findWorkspaces");
    await start(host);
    expect(screen.getByRole("heading", { name: "Allow Warpcore to read your filesystem" })).toBeInTheDocument();
    expect(on()).toBeDisabled();
    await waitFor(() => expect(find).not.toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Show the request again" }));
    expect(await screen.findByRole("radio", { name: "Documents › workspace" })).toBeChecked();
  });

  it("names the place that wasn't allowed, and asks again only when told to", async () => {
    const host = here({ closed: ["Desktop"] });
    const allow = vi.spyOn(host, "allowFolders");
    await start(host);
    expect(await screen.findByText("Desktop wasn't allowed.")).toBeInTheDocument();
    expect(on()).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await waitFor(() => expect(allow).toHaveBeenCalledTimes(2));
  });

  it("downloads a workspace that's still in the cloud before going on, and says when some didn't come", async () => {
    const host = here({ away: 120 });
    const fetched = vi.spyOn(host, "fetch").mockResolvedValueOnce({ files: 860, away: 3 });
    await start(host);
    expect(await screen.findByText("Documents › workspace isn't all on this Mac yet.")).toBeInTheDocument();
    expect(on()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(await screen.findByText("3 files didn't download.")).toBeInTheDocument();
    expect(rail().getAllByRole("listitem")[1]).toHaveTextContent("Workspace, needs a fix");
    fetched.mockResolvedValueOnce({ files: 860, away: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(on()).toBeEnabled());
  });

  it("makes a new one when there is none, and says what's wrong with a name in its field", async () => {
    const host = here({ found: [] });
    const create = vi.spyOn(host, "createWorkspace").mockResolvedValueOnce({ ok: false, why: "not-empty" });
    const save = vi.spyOn(host, "saveWorkspace");
    await start(host);
    expect(await screen.findByRole("radio", { name: "Start a new workspace" })).toBeChecked();
    fireEvent.click(on());
    expect(await screen.findByText("/Users/ana/Documents/workspace")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText(/isn't empty/)).toBeInTheDocument();
    expect(rail().getAllByRole("listitem")[1]).toHaveTextContent("Workspace, needs a fix");
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "mine" } });
    expect(screen.queryByText(/isn't empty/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("/Users/ana/Documents/mine"));
    expect(create).toHaveBeenLastCalledWith({ parent: "/Users/ana/Documents", name: "mine" });
    fireEvent.click(await screen.findByRole("button", { name: "Workspace, done" }));
    expect(screen.getByRole("radio", { name: "Documents › mine" })).toHaveAccessibleDescription(/^No projects yet · 6 skills/);
  });

  it("takes a folder the person picks, and starts a new one in a folder that isn't a workspace", async () => {
    const host = here({}, "windows");
    const picked = { ...FOUND[1]!, path: "D:\\work", label: ["work"] };
    const choose = vi.spyOn(host, "chooseFolder").mockResolvedValueOnce({ path: picked.path, found: picked });
    await start(host);
    fireEvent.click(await screen.findByRole("button", { name: "Choose another folder…" }));
    expect(await screen.findByRole("radio", { name: "work" })).toBeChecked();
    choose.mockResolvedValueOnce({ path: "D:\\empty", found: null });
    fireEvent.click(screen.getByRole("button", { name: "Choose another folder…" }));
    expect(await screen.findByText("D:\\empty\\workspace")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("radio", { name: "work" })).toBeChecked();
  });

  it("says so when the pick can't be used, and stays", async () => {
    const host = here();
    vi.spyOn(host, "saveWorkspace").mockRejectedValueOnce(new Error("gone"));
    await start(host);
    await screen.findByRole("radio", { name: "Documents › workspace" });
    fireEvent.click(on());
    expect(await screen.findByText("That folder couldn't be used.")).toBeInTheDocument();
  });
});
