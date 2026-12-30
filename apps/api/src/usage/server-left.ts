import type { ProviderInfo, Spend } from "@warpcore/contracts";
import { limitLevel, type AgentLimit } from "@warpcore/contracts";
import { fromOpenRouter, sorted, type Reading } from "./limits";

const DAY_MS = 24 * 60 * 60_000;

/** What the server's own daily cap leaves. The gateway stops every paid provider at it, so it's a limit of each. */
export function fromCap(spend: Spend | null): AgentLimit | null {
  if (!spend || spend.capUsd <= 0) return null;
  const left = Math.max(0, spend.capUsd - spend.todayUsd);
  const leftPercent = (left / spend.capUsd) * 100;
  return { id: "server-cap", period: "day", hours: null, model: null, leftPercent, dollars: { left, total: spend.capUsd }, resetsAt: null, level: limitLevel(leftPercent) };
}

/**
 * Groq says how many of the day's requests are left, for the model that answered, in every answer's headers
 * (console.groq.com/docs/rate-limits). The gateway passes them on with its own prefix.
 */
export function fromHeaders(model: string, headers: Headers): AgentLimit | null {
  const number = (name: string) => {
    const text = headers.get(`llm_provider-x-ratelimit-${name}-requests`);
    return text !== null && /^\d+$/.test(text) ? Number(text) : null;
  };
  const [total, left] = [number("limit"), number("remaining")];
  if (!total || left === null) return null;
  const leftPercent = Math.min(100, (left / total) * 100);
  return { id: `requests:${model}`, period: "day", hours: null, model: model.split("/").at(-1)!, leftPercent, dollars: null, resetsAt: null, level: limitLevel(leftPercent) };
}

/** What's left on each of a server's providers. Its gateway holds the keys, so this goes by what the gateway can say. */
export function createServerLeft({ openRouter, spend, now = Date.now }: { openRouter: () => Promise<unknown>; spend: () => Promise<Spend | null>; now?: () => number }) {
  const groq = new Map<string, { at: number; limit: AgentLimit }>();
  return {
    heard(model: string, headers: Headers): void {
      if (!model.startsWith("groq/")) return;
      const limit = fromHeaders(model, headers);
      if (limit) groq.set(model, { at: now(), limit });
    },

    /** How to ask what's left on one. Null: nobody can say. */
    of(it: Pick<ProviderInfo, "id" | "plan">): (() => Promise<Reading>) | null {
      if (it.id === "groq")
        return async () => {
          const limits = [...groq.values()].filter((said) => now() - said.at < DAY_MS).map((said) => said.limit);
          return limits.length ? { left: "known", limits: sorted(limits), extra: null, credits: null } : { left: "waiting" };
        };
      if (it.id !== "openrouter" && it.plan !== "paid") return null;
      return async () => {
        const cap = it.plan === "paid" ? fromCap(await spend()) : null;
        const said = it.id === "openrouter" ? await openRouter() : null;
        const own = said ? fromOpenRouter({ data: said }, it.plan === "free") : null;
        const limits = [...(own?.left === "known" ? own.limits : []), ...(cap ? [cap] : [])];
        if (limits.length) return { left: "known", limits: sorted(limits), extra: null, credits: null };
        return own ?? { left: "unavailable" };
      };
    },
  };
}
export type ServerLeft = ReturnType<typeof createServerLeft>;
