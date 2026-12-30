import { createGateway, GatewayError, type ChatMessage, type GatewayStream, type StreamOptions } from "../gateway";
import type { ProviderKey, ServerProviders } from "../providers";

export type AskProvider = (id: string, alias: string, messages: ChatMessage[], signal: AbortSignal, options?: StreamOptions) => Promise<GatewayStream>;

/**
 * Asks one of the server's providers and no other, for a person who put each at its own place in line on their
 * desktop app. The gateway's own jobs pick who answers, so this goes by the provider's deployment, with a key that
 * reaches only those. The keys are kept in memory: a new start asks for new ones, which end the old.
 */
export function createAskProvider({ url, providers, fetchFn = fetch, heard }: { url: string; providers: Pick<ServerProviders, "keyFor">; fetchFn?: typeof fetch; heard?: (model: string, headers: Headers) => void }): AskProvider {
  const keys = new Map<string, Promise<ProviderKey>>();
  const keyFor = (id: string) => {
    let key = keys.get(id);
    if (!key) {
      key = providers.keyFor(id).catch(() => {
        keys.delete(id);
        throw new GatewayError("gateway_error");
      });
      keys.set(id, key);
    }
    return key;
  };

  return async (id, alias, messages, signal, options) => {
    for (let tries = 0; ; tries++) {
      const asked = keyFor(id);
      const { key, deployments } = await asked;
      const deployment = deployments[alias];
      const stale = () => {
        if (keys.get(id) === asked) keys.delete(id);
      };
      try {
        if (!deployment) throw new GatewayError("gateway_error", 404);
        // Nobody steps in for it here: who's next is the desktop app's to say.
        return { ...(await createGateway({ url, keys: { [deployment]: key } }, fetchFn, heard).stream(deployment, messages, signal, { ...options, localOnly: true })), provider: id };
      } catch (err) {
        // Connected again since, with other models: the key is for ones that are gone.
        const gone = err instanceof GatewayError && [400, 401, 403, 404].includes(err.status ?? 0);
        if (!gone || signal.aborted) throw err;
        stale();
        if (tries > 0) throw err;
      }
    }
  };
}
