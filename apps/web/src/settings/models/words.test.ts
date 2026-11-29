import type { ProviderInfo, ProvidersResponse } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import type { AliasInfo } from "@warpcore/contracts";
import { aliasesOf, CLAUDE, disconnectEffects, groupOf, isLocalAddress } from "./words";

const provider = (id: string, aliases: string[]): ProviderInfo =>
  ({ id, label: id, keysUrl: "", connected: false, plan: "paid", plans: ["paid"], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false, aliases: aliases.map((alias) => ({ alias, model: `${id}/m` })) }) as ProviderInfo;

describe("aliasesOf", () => {
  it("offers a new endpoint only what a hosted stand-in can back, never Claude's own Strongest", () => {
    const state = { providers: [provider(CLAUDE, ["general", "coding", "strongest"]), provider("groq", ["general", "coding"])], hidden: [], canEdit: true } as ProvidersResponse;
    expect(aliasesOf(state)).toEqual(["general", "coding"]);
  });
});

describe("groupOf", () => {
  it("puts an endpoint you added on this computer or the home network in its group, and the rest by plan", () => {
    const custom = (baseUrl: string) => ({ ...provider("pc", ["general"]), custom: true, plan: "free", baseUrl }) as ProviderInfo;
    expect(groupOf(custom("http://10.42.1.20:11434/v1"))).toBe("network");
    expect(groupOf(custom("http://host.docker.internal:1234/v1"))).toBe("this");
    expect(groupOf(custom("http://localhost:11434/v1"))).toBe("this");
    expect(groupOf(custom("https://api.example.com/v1"))).toBe("free");
    expect(groupOf(provider(CLAUDE, ["strongest"]))).toBe("accounts");
    expect(groupOf({ ...provider("groq", ["general"]), plan: "free" } as ProviderInfo)).toBe("free");
  });

  it("only calls loopback, private ranges, .local and Docker's host name local", () => {
    for (const url of ["http://localhost:11434", "http://127.0.0.1:8080", "http://192.168.1.4", "http://172.20.0.3", "http://voyager.local:1234", "http://[::1]:11434", "http://100.101.5.6"])
      expect(isLocalAddress(url), url).toBe(true);
    for (const url of ["https://api.groq.com", "http://172.32.0.1", "http://8.8.8.8", "not a url", undefined]) expect(isLocalAddress(url), String(url)).toBe(false);
  });
});

describe("disconnectEffects", () => {
  const on = (id: string, aliases: string[]) => ({ ...provider(id, aliases), connected: true }) as ProviderInfo;
  const alias = (name: string, model: string): AliasInfo => ({ alias: name, description: "", model, fallback: "claude" });

  it("says who still answers each group, or that only the desktop or nothing does", () => {
    const claude = on(CLAUDE, ["general", "coding", "strongest"]);
    const all = [claude, on("groq", ["general"]), on("openrouter", ["general"]), provider("gemini", ["coding"])];
    const known = [alias("general", "ollama/qwen"), alias("coding", "ollama/coder"), alias("strongest", "claude-opus")];
    expect(disconnectEffects(claude, all, known)).toEqual([
      { alias: "general", icon: "arrow--right", words: "General: groq and openrouter still answer." },
      { alias: "coding", icon: "laptop", words: "Coding: only your desktop answers." },
      { alias: "strongest", icon: "warning", words: "Strongest: nothing answers until you connect another provider." },
    ]);
  });

  it("says less when the groups haven't loaded", () => {
    const groq = on("groq", ["general"]);
    expect(disconnectEffects(groq, [groq], [])).toEqual([{ alias: "general", icon: "warning", words: "General: no other provider answers." }]);
  });
});
