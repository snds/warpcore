import { z } from "zod";

/** Close to the end of a limit, and nearly out of it: the share that's left. The agent's own warning also counts as low. */
export const LOW_AT = 20;
export const NEARLY_OUT_AT = 5;

/** `ok`: plenty left. `low`: yellow. `out`: red, nearly or fully used up. */
export const LimitLevel = z.enum(["ok", "low", "out"]);
export type LimitLevel = z.infer<typeof LimitLevel>;

export const limitLevel = (leftPercent: number, warned = false): LimitLevel => (leftPercent <= NEARLY_OUT_AT ? "out" : warned || leftPercent <= LOW_AT ? "low" : "ok");

/** One limit an agent reports. A plan has several, a key has one at most. */
export const AgentLimit = z.object({
  id: z.string(),
  /** How long the limit runs before it starts again. Null: the agent doesn't say, or it never does. */
  period: z.enum(["hours", "day", "week", "month"]).nullable(),
  /** For `hours`: how many. */
  hours: z.number().positive().nullable(),
  /** The one kind of model it covers, such as "Opus". Null: all of them. */
  model: z.string().nullable(),
  /** 0 to 100, everywhere the person uses this agent, not only in Warpcore. */
  leftPercent: z.number().min(0).max(100),
  /** A key's limit in dollars. Null for a plan, which only shares a percent. */
  dollars: z.object({ left: z.number().nonnegative(), total: z.number().positive() }).nullable(),
  resetsAt: z.iso.datetime().nullable(),
  level: LimitLevel,
});
export type AgentLimit = z.infer<typeof AgentLimit>;

/**
 * Where what's left stands.
 * - `known`: `limits` holds it.
 * - `none`: no limit applies. It's free, or its key has none set.
 * - `waiting`: nothing read yet.
 * - `stale`: the last look failed. `limits` holds what was read at `checkedAt`.
 * - `unavailable`: the agent never shares it.
 * - `signed-out`: it can't be read until the person signs in again.
 */
export const LeftState = z.enum(["known", "none", "waiting", "stale", "unavailable", "signed-out"]);
export type LeftState = z.infer<typeof LeftState>;

/** Work done in Warpcore. Null cost: nobody says what it would be. */
export const UsedTokens = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
});
export type UsedTokens = z.infer<typeof UsedTokens>;

export const AgentUsage = z.object({
  /** The provider's id in Settings › Models. */
  id: z.string(),
  name: z.string(),
  /** `plan`: a subscription pays. `key`: each call is billed, or free on a free plan. `local`: it runs on this computer. */
  kind: z.enum(["plan", "key", "local"]),
  /** `charged`: the real price. `estimate`: say "about", since it's what a key would have cost, or list price. */
  cost: z.enum(["charged", "estimate"]),
  left: LeftState,
  /** The one that runs out first comes first. */
  limits: z.array(AgentLimit),
  checkedAt: z.iso.datetime().nullable(),
  /** Paid use after the plan's own limits, this month, in and outside Warpcore. Null: the agent doesn't say. `limitUsd`: the most the person allows it there. */
  extra: z.object({ on: z.boolean(), spentUsd: z.number().nonnegative().nullable(), limitUsd: z.number().nonnegative().nullable() }).nullable(),
  /** Bought credits left, in dollars or the agent's own unit, as it writes them. */
  credits: z.string().nullable(),
  /** The agent's own page with the number, for when Warpcore can't show it. */
  usageUrl: z.url().nullable(),
  used: z.object({ today: UsedTokens, week: UsedTokens, monthUsd: z.number().nonnegative().nullable() }),
  /** This week, most used first. */
  models: z.array(z.object({ model: z.string(), today: UsedTokens, week: UsedTokens })),
});
export type AgentUsage = z.infer<typeof AgentUsage>;

/** GET /api/usage. Every connected agent, and any with work this week. */
export const Usage = z.object({
  /** When `today` and `week` began: midnight, and midnight on Monday, on this computer's clock. */
  todayFrom: z.iso.datetime(),
  weekFrom: z.iso.datetime(),
  agents: z.array(AgentUsage),
});
export type Usage = z.infer<typeof Usage>;
