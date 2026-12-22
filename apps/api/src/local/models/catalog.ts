import type { ProviderPlan } from "@warpcore/contracts";
import providers from "../../../../../deploy/gateway/providers.json";

/** The three jobs a chat can ask for, as the server's gateway has them (deploy/gateway/aliases.json). */
export const JOBS = [
  { alias: "general", description: "Everyday questions, planning and first drafts" },
  { alias: "coding", description: "Writing, fixing and explaining code" },
  { alias: "strongest", description: "The strongest model you have" },
] as const;

type Deployment = { alias: string; model: string; inputCostPerToken?: number; outputCostPerToken?: number };
export type CloudPlan = { trains: boolean; deployments: Deployment[] };
export type CloudProvider = {
  id: string;
  label: string;
  keysUrl: string;
  /** Where a chat goes. `{accountId}` is filled in from what the person gave. */
  baseUrl: string;
  verifyUrl: string;
  verifyAuth: "bearer" | "anthropic";
  signIn: "openrouter" | null;
  needsAccountId: boolean;
  plans: Partial<Record<ProviderPlan, CloudPlan>>;
};

type Entry = {
  label: string;
  keysUrl: string;
  verifyUrl: string;
  apiBase?: string;
  verifyAuth?: string;
  signIn?: string;
  needsAccountId?: boolean;
  plans: Partial<Record<ProviderPlan, CloudPlan>>;
};

/**
 * The same cloud providers a Warpcore server offers, from the same file. A server's gateway knows each one's address;
 * here it comes from the page that checks a key, which sits beside the chat route on every one of them.
 */
export const CLOUD: CloudProvider[] = Object.entries(providers as unknown as Record<string, Entry | string>).flatMap(([id, it]) =>
  typeof it === "string"
    ? []
    : [
        {
          id,
          label: it.label,
          keysUrl: it.keysUrl,
          baseUrl: it.apiBase ?? it.verifyUrl.replace(/\/(models|key)$/, ""),
          verifyUrl: it.verifyUrl,
          verifyAuth: it.verifyAuth === "anthropic" ? "anthropic" : "bearer",
          signIn: it.signIn === "openrouter" ? "openrouter" : null,
          needsAccountId: it.needsAccountId === true,
          plans: it.plans,
        },
      ],
);

/** What the provider calls the model: the catalog's name without the gateway's own prefix. */
export const wireModel = (model: string) => model.slice(model.indexOf("/") + 1);
