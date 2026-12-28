import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AliasInfo, ProviderInfo, ProvidersResponse } from "@warpcore/contracts";
import { ViewerProvider } from "../../shell/status";
import { api } from "../../chat/api";
import { navigate } from "../../shell/navigation";
import { ProviderSettings } from "./provider-settings";
import { resetProviders } from "./providers-store";
import { providerMeta } from "./words";

const conversation = vi.hoisted(() => ({ aliases: [] as AliasInfo[] }));
vi.mock("../../chat/conversation-state", () => ({
  useConversation: () => ({ refreshAliases: async () => {}, aliases: conversation.aliases }),
}));

beforeEach(() => {
  conversation.aliases = [];
  resetProviders();
  window.history.replaceState(null, "", "/settings/models");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const provider = (over: Partial<ProviderInfo>): ProviderInfo => ({
  id: "groq",
  label: "Groq",
  keysUrl: "https://console.groq.com/keys",
  connected: false,
  aliases: [
    { alias: "general", model: "groq/openai/gpt-oss-120b" },
    { alias: "coding", model: "groq/qwen/qwen3.8-27b" },
  ],
  plan: "free",
  plans: ["free"],
  trains: false,
  rateLimited: false,
  signIn: null,
  needsAccountId: false,
  custom: false,
  ...over,
});

const LIST: ProvidersResponse = {
  providers: [
    provider({}),
    provider({
      id: "gemini",
      label: "Google AI Studio",
      trains: true,
      connected: true,
      rateLimited: true,
      plans: ["free", "paid"],
      aliases: [{ alias: "general", model: "gemini/gemini-3.8-flash" }],
    }),
    provider({
      id: "openrouter",
      label: "OpenRouter",
      signIn: "openrouter",
      plans: ["free", "paid"],
      aliases: [{ alias: "general", model: "openrouter/x:free" }],
    }),
    provider({
      id: "cloudflare",
      label: "Cloudflare Workers AI",
      needsAccountId: true,
      aliases: [{ alias: "general", model: "openai/@cf/openai/gpt-oss-120b" }],
    }),
  ],
  hidden: [{ id: "deepinfra", label: "DeepInfra" }],
  canEdit: true,
};

const row = (id: string) => within(document.querySelector(`[data-provider="${id}"]`) as HTMLElement);

/** Opens a provider's detail at its own address, as its row does. */
async function detail(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
  return within(await screen.findByRole("dialog"));
}

describe("the Providers section", () => {
  it("lists every provider as a row: its name as written, plan and models as meta, a status badge, and what opening it does", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    expect(await screen.findByRole("button", { name: "Connect Groq" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Manage Google AI Studio" })).toBeTruthy();
    expect(screen.getByText("Your messages go to the provider that answers.")).toBeTruthy();
    expect(row("groq").getByText("Not connected")).toBeTruthy();
    expect(row("groq").getByText("Free · general · openai/gpt-oss-120b · coding · qwen/qwen3.8-27b")).toBeTruthy();
    expect(row("groq").queryByText("May train on prompts. Tasks never use it.")).toBeNull();
    expect(row("gemini").getByText("Connected")).toBeTruthy();
    expect(row("gemini").getByText("May train on prompts. Tasks never use it.")).toBeTruthy();
    expect(providerMeta(LIST.providers[1]!)).toBe("Free · general · gemini-3.8-flash · Rate-limited");
    expect(screen.getByRole("heading", { name: /Removed/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add back DeepInfra" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add provider" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restore defaults" })).toBeTruthy();
  });

  it("groups the rows: this computer, your network, then accounts, then free cloud, and leaves out a group with nothing in it", async () => {
    const pc = provider({ id: "custom-pc", label: "Enterprise PC", custom: true, baseUrl: "http://10.42.1.20:11434/v1" });
    const claude = provider({ id: "anthropic", label: "Claude", plan: "paid", plans: ["paid"], connected: true });
    vi.spyOn(api, "providers").mockResolvedValue({ ...LIST, providers: [...LIST.providers, claude, pc] });
    render(<ProviderSettings />);
    await screen.findByRole("button", { name: "Connect Groq" });
    const groups = [...document.querySelectorAll("[data-provider-group]")].map((g) => g.getAttribute("data-provider-group"));
    expect(groups).toEqual(["network", "accounts", "free"]);
    const inGroup = (g: string) => [...document.querySelectorAll(`[data-provider-group="${g}"] [data-provider]`)].map((r) => r.getAttribute("data-provider"));
    expect(inGroup("network")).toEqual(["custom-pc"]);
    expect(inGroup("accounts")).toEqual(["anthropic"]);
    expect(inGroup("free")).toEqual(["groq", "gemini", "openrouter", "cloudflare"]);
    expect(screen.getByRole("heading", { name: "On your network" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "On this computer" })).toBeNull();
    cleanup();
    resetProviders();
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    await screen.findByRole("button", { name: "Connect Groq" });
    expect(screen.queryByRole("heading", { name: "On your network" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Accounts" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Free cloud" })).toBeTruthy();
  });

  it("shows each job group's chain: the desktop first, then connected providers, then its last answer", async () => {
    conversation.aliases = [
      { alias: "general", description: "", model: "ollama/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted: ["gemini/gemini-3.8-flash", "anthropic/claude-haiku-5-5"] },
      { alias: "strongest", description: "", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
    ];
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    expect(await screen.findByRole("heading", { name: "Job groups" })).toBeTruthy();
    const group = (id: string) => within(document.querySelector(`[data-job-group="${id}"]`) as HTMLElement);
    expect(group("general").getByText("Your desktop qwen3.6:35b, then Google AI Studio gemini-3.8-flash, then claude-haiku-5-5")).toBeTruthy();
    expect(group("strongest").getByText("claude-opus-5-5")).toBeTruthy();
  });

  it("puts a job group's providers in a new order, and keeps one that may train after the rest", async () => {
    conversation.aliases = [{ alias: "general", description: "", model: "ollama/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" }];
    const connected: ProvidersResponse = {
      ...LIST,
      providers: [
        provider({ id: "groq", label: "Groq", connected: true }),
        provider({ id: "cloudflare", label: "Cloudflare Workers AI", connected: true, plan: "paid", aliases: [{ alias: "general", model: "openai/@cf/x" }] }),
        provider({ id: "gemini", label: "Google AI Studio", connected: true, trains: true, aliases: [{ alias: "general", model: "gemini/flash" }] }),
      ],
    };
    vi.spyOn(api, "providers").mockResolvedValue(connected);
    const reorder = vi.spyOn(api, "reorderJobGroup").mockResolvedValue({ ...connected, order: { general: ["cloudflare", "groq", "gemini"] } });
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit General" }));
    const dialog = within(await screen.findByRole("dialog"));
    // Free before paid until someone moves them; the one that may train is last and can't move up past the line.
    const names = () => [...document.querySelectorAll("[data-order-row]")].map((r) => r.getAttribute("data-order-row"));
    expect(names()).toEqual(["groq", "cloudflare", "gemini"]);
    expect((dialog.getByRole("button", { name: "Try Google AI Studio sooner" }) as HTMLButtonElement).disabled).toBe(true);
    expect((dialog.getByRole("button", { name: "Try Groq sooner" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dialog.getByRole("button", { name: "Try Cloudflare Workers AI sooner" }));
    await waitFor(() => expect(reorder).toHaveBeenCalledWith("general", ["cloudflare", "groq", "gemini"]));
    await waitFor(() => expect(names()).toEqual(["cloudflare", "groq", "gemini"]));
    // Back to free before paid.
    fireEvent.click(dialog.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(reorder).toHaveBeenLastCalledWith("general", []));
  });

  it("doesn't open a job group with nothing to put in order", async () => {
    conversation.aliases = [{ alias: "general", description: "", model: "ollama/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" }];
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    await screen.findByRole("heading", { name: "Job groups" });
    expect(screen.queryByRole("button", { name: "Edit General" })).toBeNull();
  });

  it("shows the helper model under Built in, locked, on the desktop's own model", async () => {
    conversation.aliases = [{ alias: "general", description: "", model: "ollama/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" }];
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    expect(await screen.findByRole("heading", { name: "Built in" })).toBeTruthy();
    const helper = within(document.querySelector("[data-helper-model]") as HTMLElement);
    expect(helper.getByText("Helper model")).toBeTruthy();
    expect(helper.getByText("On your desktop")).toBeTruthy();
    expect(helper.getByText(/qwen3\.6:35b\. Never sent to the cloud\./)).toBeTruthy();
    // Nothing to edit or disconnect.
    expect(helper.queryByRole("button")).toBeNull();
  });

  it("says the helper isn't set up without a model on a computer", async () => {
    conversation.aliases = [{ alias: "general", description: "", model: "anthropic/claude-haiku-5-5", fallback: "anthropic/claude-haiku-5-5" }];
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const helper = within(
      await waitFor(() => {
        const row = document.querySelector("[data-helper-model]");
        expect(row).toBeTruthy();
        return row as HTMLElement;
      }),
    );
    expect(helper.getByText("Not set up")).toBeTruthy();
  });

  it("shows the app's own helper on one computer, and goes back to downloading once there's room", async () => {
    conversation.aliases = [];
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const now = (state: string, got: number, short: number) => ({ claudeCode: { state: "ready", signInUrl: null, failed: null }, chatGpt: { state: "off", signInUrl: null, failed: null, progress: null }, copilot: { state: "off", signInUrl: null, failed: null, progress: null }, grok: { state: "off", signInUrl: null, failed: null, progress: null }, apps: [], helper: { state, got, size: 1_300_000_000, short }, answers: true, canKeepKeys: true });
    const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => Response.json(String(url).endsWith("/helper") ? now("getting", 650_000_000, 0) : now("no-space", 0, 900_000_000)));
    render(
      <ViewerProvider value="you@this-computer.local">
        <ProviderSettings />
      </ViewerProvider>,
    );
    expect(await screen.findByText(/Free up 900 MB/)).toBeTruthy();
    fireEvent.click(within(document.querySelector("[data-helper-model]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("50%")).toBeTruthy();
    expect(fetched.mock.calls.some(([url, init]) => String(url).endsWith("/this-computer/helper") && init?.method === "POST")).toBe(true);
  });

  it("leaves Job groups out until the groups have loaded", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    await screen.findByRole("button", { name: "Connect Groq" });
    expect(screen.queryByRole("heading", { name: "Job groups" })).toBeNull();
  });

  it("opens read only for someone who isn't an owner, and says why", async () => {
    vi.spyOn(api, "providers").mockResolvedValue({ ...LIST, canEdit: false });
    render(<ProviderSettings />);
    const dialog = await detail("Groq");
    expect(screen.getAllByText("Only owners can change providers.").length).toBeGreaterThan(0);
    expect(
      dialog.queryByRole("button", {
        name: /^(Connect|Remove|Save|Disconnect|Paste a key)$/,
      }),
    ).toBeNull();
    expect(dialog.getAllByRole("button", { name: "Close" })).toHaveLength(1);
    expect(
      screen.queryByRole("button", {
        name: /Add provider|Restore defaults|back$/,
      }),
    ).toBeNull();
  });

  it("asks for the account ID where it's needed, says what is missing on the fields, and sends both", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const connect = vi.spyOn(api, "connectProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Connect Cloudflare Workers AI");
    expect(dialog.getByText("Providers · Free")).toBeTruthy();
    expect(dialog.getByRole("link", { name: "Get a free key from Cloudflare Workers AI" }).closest("p")!.textContent).toBe("Get a free key from Cloudflare Workers AI, then paste it here with your account ID.");
    expect(dialog.queryByText("Enter your Cloudflare Workers AI API key.")).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
    expect(dialog.getByText("Enter your Cloudflare Workers AI API key.")).toBeTruthy();
    expect(connect).not.toHaveBeenCalled();
    fireEvent.change(dialog.getByLabelText("Cloudflare Workers AI API key", { exact: true }), { target: { value: "cf-token-value" } });
    expect(dialog.getByText("Enter the account ID: 32 characters, 0 to 9 and a to f.")).toBeTruthy();
    fireEvent.change(dialog.getByLabelText("Account ID"), {
      target: { value: "0123456789abcdef0123456789abcdef" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(connect).toHaveBeenCalledWith("cloudflare", "cf-token-value", "0123456789abcdef0123456789abcdef"));
  });

  it("keeps a refused key in the box, with the server's reason", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const { ApiFailure } = await import("../../chat/api");
    vi.spyOn(api, "connectProvider").mockRejectedValue(new ApiFailure(422, "The provider refused that key."));
    render(<ProviderSettings />);
    const dialog = await detail("Connect Groq");
    fireEvent.change(dialog.getByLabelText("Groq API key", { exact: true }), {
      target: { value: "bad-key" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
    expect(await dialog.findByText("The provider refused that key.")).toBeTruthy();
    expect(
      (
        dialog.getByLabelText("Groq API key", {
          exact: true,
        }) as HTMLInputElement
      ).value,
    ).toBe("bad-key");
  });

  it("offers OpenRouter's sign-in first, and Paste a key makes Connect the primary", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Connect OpenRouter");
    expect(dialog.getByText("You approve on OpenRouter's site and come straight back.")).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Sign in with OpenRouter" })).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Connect" })).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Paste a key" }));
    expect(dialog.getByLabelText("OpenRouter API key", { exact: true })).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Connect" })).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Sign in with OpenRouter" })).toBeNull();
  });

  it("switches plan in one tap, silently", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const edit = vi.spyOn(api, "editProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Manage Google AI Studio");
    expect(dialog.getByText("Saved. Never shown again.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("radio", { name: "Paid" }));
    await waitFor(() => expect(edit).toHaveBeenCalledWith("gemini", { plan: "paid" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("sends only what changed when renaming and re-mapping, and an emptied alias as off", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const edit = vi.spyOn(api, "editProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Connect Groq");
    fireEvent.click(dialog.getByRole("button", { name: "Change name and models" }));
    fireEvent.change(dialog.getByLabelText("Name"), {
      target: { value: "Groq (mine)" },
    });
    fireEvent.change(dialog.getByLabelText("coding"), {
      target: { value: "" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(edit).toHaveBeenCalledWith("groq", {
        label: "Groq (mine)",
        models: { coding: null },
      }),
    );
  });

  it("Save with nothing changed just closes", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const edit = vi.spyOn(api, "editProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Manage Google AI Studio");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(edit).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/settings/models");
  });

  it("asks before Disconnect, with focus on Cancel and the verb on the yes", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const disconnect = vi.spyOn(api, "disconnectProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Manage Google AI Studio");
    fireEvent.click(dialog.getByRole("button", { name: "Disconnect" }));
    const question = await screen.findByRole("alertdialog", { name: "Disconnect Google AI Studio?" }).catch(() => screen.findByRole("dialog", { name: "Disconnect Google AI Studio?" }));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
    // Gemini answers General only, and nothing else connected does.
    expect(within(question).getByRole("list", { name: "What changes" })).toBeTruthy();
    expect(within(question).getByText("General: no other provider answers.")).toBeTruthy();
    expect(disconnect).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(disconnect).toHaveBeenCalledWith("gemini"));
  });

  it("removes only after asking", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const remove = vi.spyOn(api, "removeProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Connect Groq");
    fireEvent.click(dialog.getByRole("button", { name: "Remove" }));
    const question = await screen.findByText("Its key goes too. You can add it back later.");
    expect(remove).not.toHaveBeenCalled();
    const box = question.closest('[role="dialog"], [role="alertdialog"]') as HTMLElement;
    fireEvent.click(within(box).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("groq"));
  });

  it("asks before throwing away a typed key, and never keeps it", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    const dialog = await detail("Connect Groq");
    fireEvent.change(dialog.getByLabelText("Groq API key", { exact: true }), {
      target: { value: "typed-key" },
    });
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    expect(await screen.findByText("Discard changes?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByLabelText("Groq API key", { exact: true })).toBeNull());
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain("typed-key");
  });

  it("Add provider picks from every kind: connect a catalog one, add back a removed one, or type a computer's address", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const restore = vi.spyOn(api, "restoreProviders").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add provider" }));
    const picker = within(await screen.findByRole("dialog", { name: "Add a provider" }));
    // Not connected ones, then removed ones, then the two you type in. Connected ones aren't offered.
    const rows = [...document.querySelectorAll("[data-add-provider]")].map((r) => r.getAttribute("data-add-provider"));
    expect(rows).toEqual(["groq", "openrouter", "cloudflare", "deepinfra", "look", "computer", "address"]);
    expect(picker.getByText("Free · Sign in")).toBeTruthy();
    expect(picker.getByText("Free · Key and account ID")).toBeTruthy();
    fireEvent.click(picker.getByRole("button", { name: /^Groq/ }));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/models/groq"));
    expect(screen.queryByRole("dialog", { name: "Add a provider" })).toBeNull();

    cleanup();
    resetProviders();
    window.history.replaceState(null, "", "/settings/models");
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add provider" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Add a provider" })).getByRole("button", { name: /^DeepInfra/ }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("deepinfra"));

    cleanup();
    resetProviders();
    window.history.replaceState(null, "", "/settings/models");
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add provider" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Add a provider" })).getByRole("button", { name: /^A computer, by its address/ }));
    const form = within(await screen.findByRole("form", { name: "Add a computer" }));
    expect((form.getByLabelText("Base URL") as HTMLInputElement).value).toBe("http://");
    expect(form.getByRole("switch", { name: "May train on prompts" }).getAttribute("aria-checked")).toBe("false");
    expect(form.getByRole("switch", { name: "Allow local network" }).getAttribute("aria-checked")).toBe("true");
  });

  it("looks for computers, and fills the form with the one picked; nothing found offers the address form", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const scan = vi.spyOn(api, "scanForComputers").mockResolvedValue({ found: [{ host: "192.168.1.20", kind: "ollama", baseUrl: "http://192.168.1.20:11434/v1", models: ["llama3.1:8b", "qwen2.5-coder:7b"] }] });
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add provider" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Add a provider" })).getByRole("button", { name: /^Look for computers/ }));
    const looking = within(await screen.findByRole("dialog", { name: "Look for computers" }));
    fireEvent.click(await looking.findByRole("button", { name: /^Ollama on 192\.168\.1\.20/ }));
    const form = within(await screen.findByRole("form", { name: "Add a computer" }));
    expect((form.getByLabelText("Name") as HTMLInputElement).value).toBe("Ollama on 192.168.1.20");
    expect((form.getByLabelText("Base URL") as HTMLInputElement).value).toBe("http://192.168.1.20:11434/v1");
    expect([...document.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"))).toEqual(["llama3.1:8b", "qwen2.5-coder:7b"]);
    expect(scan).toHaveBeenCalledTimes(1);

    cleanup();
    resetProviders();
    scan.mockResolvedValue({ found: [] });
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add provider" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Add a provider" })).getByRole("button", { name: /^Look for computers/ }));
    expect(await screen.findByText("No computers found")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add by address" }));
    expect(await screen.findByRole("form", { name: "Add a computer" })).toBeTruthy();
  });

  it("adds a custom endpoint, marked as may-train and public-only unless changed", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const add = vi.spyOn(api, "addProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Add provider" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Any OpenAI-compatible address/ }));
    const form = within(await screen.findByRole("form", { name: "Add endpoint" }));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    for (const words of ["Enter a name.", "Enter an http or https address.", "Enter a model here or below."]) expect(form.getByText(words)).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
    fireEvent.change(form.getByLabelText("Name"), {
      target: { value: "LAN box" },
    });
    fireEvent.change(form.getByLabelText("Base URL"), {
      target: { value: "https://llm.example.com/v1" },
    });
    fireEvent.change(form.getByLabelText("general"), {
      target: { value: "llama-4-scout" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({
        label: "LAN box",
        baseUrl: "https://llm.example.com/v1",
        trains: true,
        allowLocal: false,
        models: { general: "llama-4-scout" },
      }),
    );
  });

  it("restores the defaults, and adds one back, at once", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const restore = vi.spyOn(api, "restoreProviders").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Restore defaults" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith());
    await waitFor(() => expect(screen.getByRole("button", { name: "Add back DeepInfra" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add back DeepInfra" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("deepinfra"));
  });

  it("says when the list can't load, and offers another go", async () => {
    const { ApiFailure } = await import("../../chat/api");
    const load = vi.spyOn(api, "providers").mockRejectedValueOnce(new ApiFailure(503, "Providers can't be changed right now.")).mockResolvedValue(LIST);
    render(<ProviderSettings />);
    expect(await screen.findByText("Providers can't be changed right now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Connect Groq" })).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("an address for a provider that isn't listed goes back to the list", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    await screen.findByRole("button", { name: "Connect Groq" });
    act(() => navigate("/settings/models/nobody"));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/models"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
