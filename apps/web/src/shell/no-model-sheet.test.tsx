import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderInfo } from "@warpcore/contracts";
import { api } from "../chat/api";
import { NoModelSheet, quickest } from "./no-model-sheet";

const provider = (id: string, over: Partial<ProviderInfo> = {}) => ({ id, label: id, connected: false, custom: false, plan: "free", signIn: null, needsAccountId: false, aliases: [], ...over }) as unknown as ProviderInfo;
const ALL = [provider("Anthropic", { plan: "paid" }), provider("Groq"), provider("Cloudflare", { needsAccountId: true }), provider("OpenRouter", { signIn: "openrouter" }), provider("Mine", { custom: true }), provider("Mistral", { connected: true })];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("no model yet, on a phone", () => {
  it("offers a sign-in first, then what's free with one key", () => {
    expect(quickest(ALL).map((it) => it.id)).toEqual(["OpenRouter", "Groq"]);
  });

  it("opens the one picked, and Later only closes it", async () => {
    vi.spyOn(api, "providers").mockResolvedValue({ providers: ALL, hidden: [], canEdit: true });
    const [onLater, onLeave] = [vi.fn(), vi.fn()];
    render(<NoModelSheet onLater={onLater} onLeave={onLeave} />);
    const list = await screen.findByRole("list", { name: "Connect one" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(onLater).toHaveBeenCalledOnce();
    fireEvent.click(within(list).getByText("Groq"));
    expect(onLeave).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe("/settings/models/Groq");
  });
});
