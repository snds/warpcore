import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThisComputer } from "@warpcore/contracts/this-computer";
import type { SetupHost } from "./host";
import { Models } from "./models";
import { Ready } from "./ready";
import { FAILED, helperAt, NOTHING, standInHost } from "./stand-in";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const with_ = (computer: Partial<ThisComputer> = {}, key?: string) => standInHost({ canRunHere: true }, { computer, key });
const show = (host: SetupHost) => {
  const onDone = vi.fn();
  const onFailed = vi.fn();
  render(<Models host={host.models} platform="mac" onDone={onDone} onBack={() => {}} onFailed={onFailed} />);
  return { onDone, onFailed };
};
const row = async (name: string) => within((await screen.findByText(name)).closest<HTMLElement>("[role=listitem]")!);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("setup's Models step", () => {
  it("adds what's already here and asks nothing", async () => {
    const { onDone } = show(with_());
    expect(await screen.findByText("Claude Code and Ollama were found on this Mac and are added already.")).toBeInTheDocument();
    expect((await row("Claude Code")).getByText("Added")).toBeInTheDocument();
    expect(screen.queryByText("LM Studio")).toBeNull();
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
    press("Continue");
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("starts an expired Claude Code sign-in by itself, once, but never one the person ended", async () => {
    const expired = with_({ claudeCode: { state: "expired", signInUrl: null, failed: null } });
    const again = vi.spyOn(expired.models, "signIn");
    show(expired);
    expect(await screen.findByText("Finish in your browser")).toBeInTheDocument();
    fireEvent.focus(window);
    expect(again).toHaveBeenCalledOnce();
    cleanup();

    const out = with_({ claudeCode: { state: "signed-out", signInUrl: null, failed: null } });
    const start = vi.spyOn(out.models, "signIn");
    show(out);
    const claude = await row("Claude Code");
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(claude.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Finish in your browser")).toBeInTheDocument();
  });

  it("can be skipped when nothing answers, and not continued", async () => {
    const { onDone } = show(with_(NOTHING));
    expect(await screen.findByText("Nothing that can answer was found on this Mac. Pick at least one.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    press("Install");
    expect(await screen.findByText("Installing. This takes a minute or two.")).toBeInTheDocument();
    press("Skip for now");
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("offers a Claude key only after the sign-in failed, and says when a key is wrong", async () => {
    const host = with_(FAILED, "key_rejected");
    show(host);
    fireEvent.click((await row("Claude Code")).getByRole("button", { name: "Fix" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Connect Claude" }));
    fireEvent.change(dialog.getByLabelText("Claude API key"), { target: { value: " sk-ant-x " } });
    const connect = vi.spyOn(host.models, "connect");
    fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
    expect(await dialog.findByText("That key isn't valid. Copy it again, or make a new one.")).toBeInTheDocument();
    expect(connect).toHaveBeenCalledWith("anthropic", "sk-ant-x", undefined);
    fireEvent.click(dialog.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Finish in your browser")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("connects a free cloud with a key, and then goes on", async () => {
    show(with_(NOTHING));
    fireEvent.click((await row("Groq")).getByRole("button", { name: "Connect" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Connect Groq" }));
    fireEvent.change(dialog.getByLabelText("Groq API key"), { target: { value: "gsk_x" } });
    fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
    expect(await (await row("Groq")).findByText("Added")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("shows the other clouds when asked, with a link to each one's keys and Cloudflare's account ID", async () => {
    const host = with_(NOTHING);
    const keys = vi.spyOn(host.models, "openKeys");
    const connect = vi.spyOn(host.models, "connect");
    show(host);
    await row("Groq");
    expect(screen.queryByText("DeepInfra")).toBeNull();
    press("See more");
    for (const name of ["Claude API key", "Google AI Studio", "DeepInfra"]) expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "See more" })).toBeNull();
    fireEvent.click((await row("Cloudflare Workers AI")).getByRole("button", { name: "Connect" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Connect Cloudflare Workers AI" }));
    await waitFor(() => expect(dialog.getByLabelText("Account ID")).toHaveFocus());
    fireEvent.click(dialog.getByRole("link", { name: "Get a free key from Cloudflare Workers AI" }));
    expect(keys).toHaveBeenCalledWith("cloudflare");
    fireEvent.change(dialog.getByLabelText("Cloudflare Workers AI API key"), { target: { value: "cf" } });
    expect(dialog.getByRole("button", { name: "Connect" })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("Account ID"), { target: { value: "0123456789abcdef0123456789abcdef" } });
    fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
    expect(await (await row("Cloudflare Workers AI")).findByText("Added")).toBeInTheDocument();
    expect(connect).toHaveBeenCalledWith("cloudflare", "cf", "0123456789abcdef0123456789abcdef");
  });

  it("starts Ollama, and says so when it never comes up", async () => {
    vi.useFakeTimers();
    const host = with_(FAILED);
    show(host);
    await act(() => vi.advanceTimersByTimeAsync(0));
    press("Start Ollama");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Starting", { selector: "span:not([role])" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(33_000));
    expect(screen.getByText("It didn't start. Open Ollama yourself, then come back.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start Ollama" })).toBeInTheDocument();
  });

  it("offers Try again and Skip when its server doesn't answer", async () => {
    const host = with_();
    const look = vi.spyOn(host.models, "look").mockRejectedValueOnce("no-server");
    const { onFailed } = show(host);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/were found on this Mac/)).toBeInTheDocument();
    expect(look).toHaveBeenCalledTimes(2);
    expect(onFailed.mock.calls.map(([failed]) => failed)).toEqual([true, false]);
  });

  it("signs in with ChatGPT: gets Codex first, then opens the page once by itself", async () => {
    vi.useFakeTimers();
    const host = with_(NOTHING);
    const open = vi.spyOn(host.models, "openChatGpt");
    const gpt = (over: Partial<ThisComputer["chatGpt"]>) => ({ ...computer, chatGpt: { state: "signed-out" as const, signInUrl: null, failed: null, progress: null, ...over } });
    const computer = await host.models.status();
    vi.spyOn(host.models, "chatGpt").mockResolvedValue(gpt({ state: "installing", progress: 0.42 }));
    const status = vi.spyOn(host.models, "status").mockResolvedValue(gpt({ state: "signing-in", signInUrl: "https://auth.openai.com/x" }));
    show(host);
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.click(within(screen.getByText("ChatGPT").closest<HTMLElement>("[role=listitem]")!).getByRole("button", { name: "Sign in: ChatGPT" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getAllByText("42%").length).toBeGreaterThan(0);
    expect(open).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(open).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Open the page again" })).toBeInTheDocument();
    status.mockResolvedValue({ ...gpt({ state: "ready" }), answers: true });
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByText("Signed in · your ChatGPT plan pays")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("is named on Ready", async () => {
    render(<Ready host={with_()} platform="mac" openAtLogin home="here" workspace={null} serverUrl={null} onBack={() => {}} />);
    await waitFor(() => expect(screen.getByText("Claude Code, Ollama")).toBeInTheDocument());
  });

  it("downloads the helper by itself, and never waits for it", async () => {
    vi.useFakeTimers();
    const host = with_(helperAt("getting", 412_000_000));
    const { status } = host.models;
    show(host);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText(/412 MB of 1\.3 GB/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Downloading the helper model" })).toHaveAttribute("aria-valuenow", "31");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    vi.spyOn(host.models, "status").mockImplementation(async () => ({ ...(await status()), ...helperAt("ready") }));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByText("Names chats and sorts imports, free and private")).toBeInTheDocument();
  });

  it("says why the helper is waiting, and what to do when there's no room", async () => {
    show(with_(helperAt("paused", 412_000_000)));
    expect(await screen.findByText("Can't download right now. It goes on by itself.")).toBeInTheDocument();
    cleanup();
    const host = with_(helperAt("no-space", 0, 1_700_000_000));
    const retry = vi.spyOn(host.models, "helper");
    show(host);
    const row = (await screen.findByText("Free up 1.7 GB on this Mac and it goes on by itself.")).closest<HTMLElement>("[role=listitem]")!;
    fireEvent.click(within(row).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(retry).toHaveBeenCalledOnce());
    expect(await screen.findByText(/0 MB of 1\.3 GB/)).toBeInTheDocument();
  });

  it("leaves the helper out on a computer it isn't made for", async () => {
    show(with_(helperAt("missing")));
    await screen.findByText("Claude Code");
    expect(screen.queryByText("Helper model")).toBeNull();
  });
});
