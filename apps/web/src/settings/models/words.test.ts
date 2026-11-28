import type { ProviderInfo, ProvidersResponse } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { aliasesOf, CLAUDE } from "./words";

const provider = (id: string, aliases: string[]): ProviderInfo =>
  ({ id, label: id, keysUrl: "", connected: false, plan: "paid", plans: ["paid"], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false, aliases: aliases.map((alias) => ({ alias, model: `${id}/m` })) }) as ProviderInfo;

describe("aliasesOf", () => {
  it("offers a new endpoint only what a hosted stand-in can back, never Claude's own Strongest", () => {
    const state = { providers: [provider(CLAUDE, ["general", "coding", "strongest"]), provider("groq", ["general", "coding"])], hidden: [], canEdit: true } as ProvidersResponse;
    expect(aliasesOf(state)).toEqual(["general", "coding"]);
  });
});
