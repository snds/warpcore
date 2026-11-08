import { z } from "zod";

/** dec-02. The daily cap covers everything, and each alias on its own; the task cap covers one task. */
export const SPEND_CAP_LIMITS = {
  dailyUsd: { max: 50, default: 10 },
  taskUsd: { max: 10, default: 2 },
} as const;
/** Warn here. At 1 the gateway refuses anything that costs money. */
export const SPEND_WARN_AT = 0.8;

const capUsd = (max: number) =>
  z
    .number()
    .min(0)
    .max(max)
    .refine((v) => Math.round(v * 100) === v * 100, "whole cents");

/** GET and PUT /api/spend/caps. */
export const SpendCaps = z.object({
  dailyUsd: capUsd(SPEND_CAP_LIMITS.dailyUsd.max),
  taskUsd: capUsd(SPEND_CAP_LIMITS.taskUsd.max),
});
export type SpendCaps = z.infer<typeof SpendCaps>;

/** `paused`: the gateway refuses paid calls until midnight UTC. Free local models still answer. */
export const SpendState = z.enum(["ok", "warning", "paused"]);
export type SpendState = z.infer<typeof SpendState>;

export function spendState(todayUsd: number, capUsd: number): SpendState {
  if (todayUsd >= capUsd) return "paused";
  return todayUsd >= capUsd * SPEND_WARN_AT ? "warning" : "ok";
}

export const AliasSpend = z.object({
  alias: z.string(),
  todayUsd: z.number().nonnegative(),
  capUsd: z.number().nonnegative(),
  state: SpendState,
});
export type AliasSpend = z.infer<typeof AliasSpend>;

/** GET /api/spend. Today's gateway spend against the overall daily cap, and each alias's against its own. */
export const Spend = z.object({
  todayUsd: z.number().nonnegative(),
  capUsd: z.number().nonnegative(),
  /** From 80% of the cap, paused included. */
  warning: z.boolean(),
  state: SpendState.default("ok"),
  aliases: z.array(AliasSpend).default([]),
});
export type Spend = z.infer<typeof Spend>;
