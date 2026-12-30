import type { AddProviderRequest, ConnectProviderRequest, EditProviderRequest } from "@warpcore/contracts";
import { ProvidersResponse, ScanResponse, tryOrder } from "@warpcore/contracts";

export { tryOrder };
import { z } from "zod";

/**
 * Talks to apps/provider-admin, which holds the gateway's master key so this API doesn't have to.
 * A key passes through here on its way to the gateway and is never stored, logged or returned.
 */
export type ProviderList = Omit<ProvidersResponse, "canEdit">;

export type Providers = {
  list: () => Promise<ProviderList>;
  connect: (id: string, request: ConnectProviderRequest) => Promise<ProviderList>;
  edit: (id: string, change: EditProviderRequest) => Promise<ProviderList>;
  /** Off the list and out of the gateway. A catalog provider comes back with `restore`. */
  remove: (id: string) => Promise<ProviderList>;
  /** Out of the gateway, still on the list. */
  disconnect: (id: string) => Promise<ProviderList>;
  /** One catalog provider back on the list, or, without an id, the catalog as shipped. */
  restore: (id?: string) => Promise<ProviderList>;
  add: (endpoint: AddProviderRequest) => Promise<ProviderList>;
  /** A job group's providers in the order they're tried. The gateway's deployments move; their keys stay. */
  reorder: (alias: string, providerIds: string[]) => Promise<ProviderList>;
  /** Look for computers: Ollama and LM Studio on the home network, not yet added. */
  scan: () => Promise<ScanResponse>;
  /** OpenRouter's sign-in page, for a browser to go to. The code comes back to `finishSignIn`. */
  startSignIn: (callbackUrl: string) => Promise<string>;
  finishSignIn: (state: string, code: string) => Promise<ProviderList>;
  /** Which hosted models back each alias right now. Empty if that can't be known, so it never holds up a page. */
  hostedByAlias: () => Promise<Record<string, string[]>>;
};

const ProviderKey = z.object({ key: z.string(), deployments: z.record(z.string(), z.string()) });
export type ProviderKey = z.infer<typeof ProviderKey>;
/** What only a server's gateway has. */
export type ServerProviders = Providers & {
  /** A key that reaches one connected provider and nothing else, and what the gateway calls its model for each job. */
  keyFor: (id: string) => Promise<ProviderKey>;
  /** OpenRouter's own word on what its key has left. Null: it was connected before that was kept. */
  openRouterLeft: () => Promise<unknown>;
};

export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(readonly code: "key_rejected" | "provider_unreachable" | "not_found" | "invalid" | "local_address" | "unresolvable" | "needs_key" | "unavailable") {
    super(code);
  }
}

const TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 2_000;
/** A look around the home network tries a few hundred addresses; it can take a while. */
const SCAN_TIMEOUT_MS = 45_000;
const STATUS_CACHE_MS = 30_000;

const KNOWN = new Set(["key_rejected", "provider_unreachable", "not_found", "invalid", "local_address", "unresolvable", "needs_key"]);
const List = ProvidersResponse.omit({ canEdit: true });

export function createProviders(config: { url: string; token: string }, fetchFn: typeof fetch = fetch): ServerProviders {
  let cached: { at: number; hosted: Record<string, string[]> } | null = null;

  const send = async (path: string, init: { method?: string; body?: unknown; timeout?: number } = {}): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetchFn(`${config.url}${path}`, {
        method: init.method ?? "GET",
        headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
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
    return response.json();
  };

  const list = async (path: string, init?: { method?: string; body?: unknown; timeout?: number }) => {
    const parsed = List.parse(await send(path, init));
    if (init?.method && init.method !== "GET") cached = null;
    return parsed;
  };
  const one = (id: string) => `/providers/${encodeURIComponent(id)}`;

  return {
    list: () => list("/providers"),
    connect: (id, request) => list(one(id), { method: "PUT", body: request }),
    edit: (id, change) => list(one(id), { method: "PATCH", body: change }),
    remove: (id) => list(one(id), { method: "DELETE" }),
    disconnect: (id) => list(`${one(id)}/key`, { method: "DELETE" }),
    restore: (id) => list("/providers/restore", { method: "POST", body: id === undefined ? {} : { id } }),
    add: (endpoint) => list("/providers", { method: "POST", body: endpoint }),
    reorder: (alias, providerIds) => list("/order", { method: "PUT", body: { alias, providers: providerIds } }),
    scan: async () => ScanResponse.parse(await send("/providers/scan", { method: "POST", body: {}, timeout: SCAN_TIMEOUT_MS })),
    startSignIn: async (callbackUrl) => z.object({ url: z.string().url() }).parse(await send("/sign-in/openrouter", { method: "POST", body: { callbackUrl } })).url,
    finishSignIn: (state, code) => list("/sign-in/openrouter/finish", { method: "POST", body: { state, code } }),

    keyFor: async (provider) => ProviderKey.parse(await send("/agent-keys", { method: "POST", body: { provider } })),
    openRouterLeft: async () => z.object({ data: z.unknown() }).parse(await send("/left/openrouter")).data ?? null,

    async hostedByAlias() {
      if (cached && Date.now() - cached.at < STATUS_CACHE_MS) return cached.hosted;
      const hosted: Record<string, string[]> = {};
      try {
        const { providers, order } = await list("/providers", { timeout: STATUS_TIMEOUT_MS });
        const aliases = new Set(providers.flatMap((p) => p.aliases.map((a) => a.alias)));
        for (const alias of aliases) {
          for (const provider of tryOrder(providers.filter((p) => p.connected), alias, order?.[alias] ?? [])) {
            for (const a of provider.aliases) if (a.alias === alias) (hosted[alias] ??= []).push(a.model);
          }
        }
      } catch {
        // The picker just won't name them. Replies don't depend on this.
      }
      cached = { at: Date.now(), hosted };
      return hosted;
    },
  };
}
