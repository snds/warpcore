import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderInfo, ProvidersResponse } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ProviderSettings } from "./provider-settings";

vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ refreshAliases: async () => {} }) }));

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
    provider({ id: "gemini", label: "Google AI Studio", trains: true, connected: true, rateLimited: true, aliases: [{ alias: "general", model: "gemini/gemini-3.8-flash" }] }),
    provider({ id: "openrouter", label: "OpenRouter", signIn: "openrouter", plans: ["free", "paid"], aliases: [{ alias: "general", model: "openrouter/x:free" }] }),
    provider({ id: "cloudflare", label: "Cloudflare Workers AI", needsAccountId: true, aliases: [{ alias: "general", model: "openai/@cf/openai/gpt-oss-120b" }] }),
  ],
  hidden: [{ id: "deepinfra", label: "DeepInfra" }],
  canEdit: true,
};

const row = (id: string) => within(document.querySelector(`[data-provider="${id}"]`) as HTMLElement);

describe("model providers", () => {
  it("lists every default with its state in marks, not sentences", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    await screen.findByText("Groq");
    expect(row("groq").getByText("Not connected")).toBeTruthy();
    expect(row("groq").getByText("Free")).toBeTruthy();
    expect(row("groq").queryByText("May train")).toBeNull();
    expect(row("gemini").getByText("Connected")).toBeTruthy();
    expect(row("gemini").getByText("May train")).toBeTruthy();
    expect(row("gemini").getByText("Rate-limited")).toBeTruthy();
    expect(row("openrouter").getByRole("button", { name: "Sign in with OpenRouter" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add DeepInfra back" })).toBeTruthy();
  });

  it("shows nothing to change to someone who isn't an owner", async () => {
    vi.spyOn(api, "providers").mockResolvedValue({ ...LIST, canEdit: false });
    render(<ProviderSettings />);
    await screen.findByText("Groq");
    expect(screen.queryByRole("button", { name: /Connect|Edit|Remove|Restore|Endpoint/ })).toBeNull();
  });

  it("asks for the account ID where it's needed, and sends both", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const connect = vi.spyOn(api, "connectProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect Cloudflare Workers AI" }));
    const cf = row("cloudflare");
    fireEvent.change(cf.getByLabelText("Account ID"), { target: { value: "0123456789abcdef0123456789abcdef" } });
    fireEvent.change(cf.getByLabelText("Cloudflare Workers AI API key", { exact: true }), { target: { value: "cf-token-value" } });
    fireEvent.click(cf.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(connect).toHaveBeenCalledWith("cloudflare", "cf-token-value", "0123456789abcdef0123456789abcdef"));
  });

  it("switches plan in one tap", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const edit = vi.spyOn(api, "editProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    await screen.findByText("OpenRouter");
    fireEvent.click(row("openrouter").getByRole("button", { name: "Paid" }));
    await waitFor(() => expect(edit).toHaveBeenCalledWith("openrouter", { plan: "paid" }));
  });

  it("sends only what changed when renaming and re-mapping, and an emptied alias as off", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const edit = vi.spyOn(api, "editProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Groq" }));
    const form = within(screen.getByRole("form", { name: "Edit Groq" }));
    fireEvent.change(form.getByLabelText("Name"), { target: { value: "Groq (mine)" } });
    fireEvent.change(form.getByLabelText("coding"), { target: { value: "" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(edit).toHaveBeenCalledWith("groq", { label: "Groq (mine)", models: { coding: null } }));
  });

  it("adds a custom endpoint, marked as may-train and public-only unless changed", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const add = vi.spyOn(api, "addProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Endpoint" }));
    const form = within(screen.getByRole("form", { name: "Add an endpoint" }));
    fireEvent.change(form.getByLabelText("Name"), { target: { value: "LAN box" } });
    fireEvent.change(form.getByLabelText("Base URL"), { target: { value: "https://llm.example.com/v1" } });
    fireEvent.change(form.getByLabelText("general"), { target: { value: "llama-4-scout" } });
    fireEvent.click(form.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(add).toHaveBeenCalledWith({ label: "LAN box", baseUrl: "https://llm.example.com/v1", trains: true, allowLocal: false, models: { general: "llama-4-scout" } }));
  });

  it("removes only after asking", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const remove = vi.spyOn(api, "removeProvider").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Groq" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(row("groq").getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("groq"));
  });

  it("restores the defaults", async () => {
    vi.spyOn(api, "providers").mockResolvedValue(LIST);
    const restore = vi.spyOn(api, "restoreProviders").mockResolvedValue(LIST);
    render(<ProviderSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Restore defaults" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith());
    fireEvent.click(screen.getByRole("button", { name: "Add DeepInfra back" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("deepinfra"));
  });
});
