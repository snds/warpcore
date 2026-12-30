import { isLocalModel, type AliasInfo, type ProviderInfo, type ProviderPlan, type ProvidersResponse } from "@warpcore/contracts";
import { aliasLabel } from "../../chat/auto-alias";
import { ApiFailure } from "../../chat/api";
import { modelName } from "../../chat/provenance";
import { meta } from "../../shell/format";

/** The words of the Models section (Warpcore U-22), in one place, so the list, the detail and the tests say the same. */

export const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
export const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : FALLBACK_ERROR);

export const PLAN_WORDS: Record<ProviderPlan, string> = {
  free: "Free",
  paid: "Paid",
};
export const CAPTION = "Your messages go to the provider that answers.";
export const READ_ONLY = "Only owners can change providers.";
export const TRAINS = "May learn from what you send. Never used for work in your repos.";
/** Connected on the person's own server, and asked through it. */
export const ON_SERVER = "On your server";
export const KEY_SAVED = "Saved. Never shown again.";
export const SIGN_IN_FAILED = "OpenRouter sign-in didn't finish.";
export const SIGNED_IN = "Connected OpenRouter";

/** Aliases a provider can back, when nothing listed says otherwise. */
const DEFAULT_ALIASES = ["general", "coding"];

/** The same model often backs several aliases, so group them: `general, coding` with `gpt-oss-120b`. */
export function backing(provider: ProviderInfo) {
  const byModel = new Map<string, string[]>();
  for (const { alias, model } of provider.aliases) byModel.set(model, [...(byModel.get(model) ?? []), alias]);
  return [...byModel.entries()].map(([model, aliases]) => ({
    model: modelName(model),
    aliases,
  }));
}

/** A provider's row meta: `free · general, coding · gpt-oss-120b`, then `· rate-limited`. */
export function providerMeta(provider: ProviderInfo): string {
  return meta(PLAN_WORDS[provider.plan], ...backing(provider).flatMap(({ model, aliases }) => [aliases.join(", "), model]), provider.rateLimited && "Rate-limited");
}

/** A row's name says what opening it does. Someone who isn't an owner only looks. */
export const rowName = (provider: ProviderInfo, canEdit: boolean) => (canEdit ? `${provider.connected ? "Manage" : "Connect"} ${provider.label}` : provider.label);

/** Claude's catalog id. Its models are each alias's own last answer (and all of Strongest), not stand-ins another endpoint could also be. */
export const CLAUDE = "anthropic";

/** Every alias a new endpoint could back: the usual two first, then any other a provider serves. */
export function aliasesOf(state: ProvidersResponse | null): string[] {
  if (!state) return DEFAULT_ALIASES;
  const served = state.providers.filter((p) => p.id !== CLAUDE).flatMap((p) => p.aliases.map((a) => a.alias));
  return [...new Set([...DEFAULT_ALIASES.filter((a) => served.includes(a)), ...served])];
}

/** An account ID is 32 characters, digits and a to f. */
export const ACCOUNT_ID = /^[0-9a-f]{32}$/;

/**
 * The Providers page's groups (U-22, Settings review; "ways to run", 2026-11-28): models on this
 * computer, then on your network, then paid accounts, then free cloud.
 */
export type ProviderGroup = "this" | "network" | "accounts" | "free";
export const GROUP_WORDS: Record<ProviderGroup, string> = {
  this: "On this computer",
  network: "On your network",
  accounts: "Accounts",
  free: "Free cloud",
};
export const GROUP_ORDER: ProviderGroup[] = ["this", "network", "accounts", "free"];

/** This computer itself: loopback, `localhost`, or Docker's name for the host the server runs on. */
export function isThisComputer(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || host.endsWith(".localhost") || host === "host.docker.internal" || host.startsWith("127.");
  } catch {
    return false;
  }
}

/** An address on this computer or the home network: loopback, private ranges, `.local`, or Docker's name for the host. */
export function isLocalAddress(url: string | undefined): boolean {
  if (!url) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".localhost") || host === "host.docker.internal") return true;
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

/** Which group a provider sits in: one that runs on this computer or a home address; the rest go by plan. */
export const groupOf = (provider: ProviderInfo): ProviderGroup =>
  isThisComputer(provider.baseUrl)
    ? "this"
    : provider.custom && isLocalAddress(provider.baseUrl)
      ? "network"
      : provider.plan === "paid"
        ? "accounts"
        : "free";

/** One line of the Disconnect question: what happens to a job group this provider answers. */
export type DisconnectEffect = { alias: string; icon: "arrow--right" | "laptop" | "warning"; words: string };

/**
 * What loses its answer when a provider is disconnected (U-22, Disconnect dialog): for each job group it
 * answers, who still answers it (another connected provider, or only the desktop), or that nothing does.
 */
export function disconnectEffects(provider: ProviderInfo, providers: ProviderInfo[], aliases: AliasInfo[]): DisconnectEffect[] {
  const groups = [...new Set(provider.aliases.map((a) => a.alias))];
  return groups.map((alias) => {
    const name = aliasLabel(alias);
    const others = providers.filter((p) => p.id !== provider.id && p.connected && p.aliases.some((a) => a.alias === alias)).map((p) => p.label);
    if (others.length > 0) return { alias, icon: "arrow--right", words: `${name}: ${list(others)} still ${others.length === 1 ? "answers" : "answer"}.` };
    const info = aliases.find((a) => a.alias === alias);
    if (info && isLocalModel(info.model)) return { alias, icon: "laptop", words: `${name}: only your desktop answers.` };
    if (info) return { alias, icon: "warning", words: `${name}: nothing answers until you connect another provider.` };
    return { alias, icon: "warning", words: `${name}: no other provider answers.` };
  });
}

/** "Groq", "Groq and OpenRouter", "Groq, OpenRouter and Gemini". */
export const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * A job group's chain, in the order the gateway tries it (U-22, Job groups): the desktop's own model
 * first, then each connected provider that backs the group, then its last answer. Each step is who
 * answers, and with which model.
 */
export function chainOf(info: AliasInfo, providers: ProviderInfo[]): string[] {
  const owner = (model: string) => providers.find((p) => p.connected && p.aliases.some((a) => a.alias === info.alias && a.model === model));
  const step = (model: string) => {
    const by = owner(model);
    return by ? `${by.label} ${modelName(model)}` : modelName(model);
  };
  const steps: string[] = [];
  if (isLocalModel(info.model)) steps.push(`Your desktop ${modelName(info.model)}`);
  for (const model of info.hosted ?? []) if (model !== info.fallback) steps.push(step(model));
  if (info.fallback && info.fallback !== info.model) steps.push(step(info.fallback));
  else if (!isLocalModel(info.model)) steps.push(step(info.model));
  return [...new Set(steps)];
}
