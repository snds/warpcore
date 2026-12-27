import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolsHere } from "@warpcore/contracts/this-computer";
import { Setup } from "./setup";
import { NO_TOOLS, standInHost, TWO_ACCOUNTS } from "./stand-in";
import { Tools } from "./tools";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show = (tools?: ToolsHere) => {
  const host = standInHost({ canRunHere: true }, { tools });
  const onDone = vi.fn();
  const onFailed = vi.fn();
  render(<Tools host={host.tools} server={host.server} platform="mac" onDone={onDone} onBack={() => {}} onFailed={onFailed} />);
  return { host: host.tools, onDone, onFailed };
};
const row = async (name: string) => within((await screen.findByText(name)).closest<HTMLElement>("[role=listitem]")!);

describe("setup's Tools step", () => {
  it("shows what's already signed in, and asks nothing", async () => {
    const { onDone } = show();
    expect(await screen.findByText("Warpcore uses what you have. Nothing new to sign in to.")).toBeInTheDocument();
    expect((await row("ana")).getByText("14 repos, most in ~/Projects")).toBeInTheDocument();
    expect(screen.queryByText("Personal")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("tells two accounts apart, lets the person swap them, and asks only about a repo that fits neither", async () => {
    show(TWO_ACCOUNTS);
    expect((await row("ana-acme")).getByText("Work")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Swap personal and work" }));
    expect(await (await row("ana-acme")).findByText("Personal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pick account for lost/old-prototype" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "ana-acme" }));
    await waitFor(() => expect(screen.queryByText("Whose is this?")).toBeNull());
  });

  it("signs in to GitHub in the browser, with the code to type, and never holds the person up", async () => {
    vi.useFakeTimers();
    const { host } = show(NO_TOOLS);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Not on this Mac. Warpcore does everything on its own.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Type AB12-34CD on the page in your browser")).toBeInTheDocument();
    vi.spyOn(host, "status").mockResolvedValue({ ...NO_TOOLS, github: { ...NO_TOOLS.github, failed: true } });
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByText("The sign-in didn't finish")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("turns Synapse off and on", async () => {
    show();
    const use = await screen.findByRole("switch", { name: "Use Synapse" });
    expect(use).toBeChecked();
    fireEvent.click(use);
    await waitFor(() => expect(use).not.toBeChecked());
  });

  it("can be tried again, or passed, when the server doesn't answer", async () => {
    const host = standInHost({ canRunHere: true });
    vi.spyOn(host.tools, "look").mockRejectedValueOnce("no-server");
    render(<Tools host={host.tools} server={host.server} platform="mac" onDone={() => {}} onBack={() => {}} onFailed={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("ana")).toBeInTheDocument();
  });

  it("signs in to the person's own server, asks for no address until then, and Ready says so", async () => {
    render(<Setup host={standInHost({ canRunHere: true })} />);
    for (const title of ["Welcome to Warpcore", "Where your work lives", "Who answers your chats", "Your tools on this Mac"]) {
      await screen.findByRole("heading", { name: title });
      await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
      if (title !== "Your tools on this Mac") fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }
    const offer = await row("Already on your phone?");
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(offer.getByRole("button", { name: "Sign in to your server" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Server address" }), { target: { value: "warpcore.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Signed in as ana@example.com", undefined, { timeout: 4_000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("warpcore.example.com")).toBeInTheDocument();
  });

  it("is reached from Welcome with Continue alone, and leads to Ready", async () => {
    render(<Setup host={standInHost({ canRunHere: true })} />);
    for (const title of ["Welcome to Warpcore", "Where your work lives", "Who answers your chats", "Your tools on this Mac"]) {
      await screen.findByRole("heading", { name: title });
      await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }
    expect(await screen.findByRole("heading", { name: "Warpcore is ready" })).toBeInTheDocument();
    expect(await screen.findByText("Claude Code, Ollama")).toBeInTheDocument();
  });
});
