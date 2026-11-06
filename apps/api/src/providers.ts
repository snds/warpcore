import type { ProviderInfo } from "@warpcore/contracts";
import { ProvidersResponse } from "@warpcore/contracts";

/**
 * Talks to apps/provider-admin, which holds the gateway's master key so this API doesn't have to.
 * A key passes through here on its way to the gateway and is never stored, logged or returned.
 */
export type Providers = {
  list: () => Promise<ProviderInfo[]>;
  connect: (id: string, apiKey: string) => Promise<ProviderInfo[]>;
  remove: (id: string) => Promise<ProviderInfo[]>;
  /** Which hosted models back each alias right now. Empty if that can't be known, so it never holds up a page. */
  hostedByAlias: () => Promise<Record<string, string[]>>;
};

export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(readonly code: "key_rejected" | "provider_unreachable" | "not_found" | "invalid" | "unavailable") {
    super(code);
  }
}

const TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 2_000;
const STATUS_CACHE_MS = 30_000;

const KNOWN = new Set(["key_rejected", "provider_unreachable", "not_found", "invalid"]);

export function createProviders(config: { url: string; token: string }, fetchFn: typeof fetch = fetch): Providers {
  let cached: { at: number; hosted: Record<string, string[]> } | null = null;

  const call = async (path: string, init: { method?: string; body?: string; timeout?: number } = {}): Promise<ProviderInfo[]> => {
    let response: Response;
    try {
      response = await fetchFn(`${config.url}${path}`, {
        method: init.method ?? "GET",
        headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
        body: init.body,
        signal: AbortSignal.timeout(init.timeout ?? TIMEOUT_MS),
      });
    } catch {
      throw new ProviderError("unavailable");
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      const code = body?.error;
      throw new ProviderError(code && KNOWN.has(code) ? (code as ProviderError["code"]) : "unavailable");
    }
    return ProvidersResponse.parse(await response.json()).providers;
  };

  const changed = (providers: ProviderInfo[]) => {
    cached = null;
    return providers;
  };

  return {
    list: () => call("/providers"),
    connect: async (id, apiKey) => changed(await call(`/providers/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ apiKey }) })),
    remove: async (id) => changed(await call(`/providers/${encodeURIComponent(id)}`, { method: "DELETE" })),

    async hostedByAlias() {
      if (cached && Date.now() - cached.at < STATUS_CACHE_MS) return cached.hosted;
      const hosted: Record<string, string[]> = {};
      try {
        for (const provider of await call("/providers", { timeout: STATUS_TIMEOUT_MS })) {
          if (!provider.connected) continue;
          for (const { alias, model } of provider.aliases) (hosted[alias] ??= []).push(model);
        }
      } catch {
        // The picker just won't name them. Replies don't depend on this.
      }
      cached = { at: Date.now(), hosted };
      return hosted;
    },
  };
}
