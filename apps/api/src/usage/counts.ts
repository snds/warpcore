import type { UsedTokens } from "@warpcore/contracts";
import { gte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { usageCounts } from "../db/schema";
import type { Gateway, GatewayStream, Usage } from "../gateway";

/** A quarter of an hour, so midnight falls between two in every time zone. */
const SLICE_MS = 15 * 60_000;

export type Used = { provider: string; model: string; inputTokens: number; outputTokens: number; costUsd: number | null };
export type Total = { provider: string; model: string; today: UsedTokens; week: UsedTokens };

/** Every token Warpcore uses, counted by provider and model. Numbers only, never whose or what about. */
export function createUsageCounts(db: Db, now: () => number = Date.now) {
  return {
    async add(it: Used): Promise<void> {
      const cost = it.costUsd?.toFixed(6) ?? null;
      await db
        .insert(usageCounts)
        .values({ slice: new Date(Math.floor(now() / SLICE_MS) * SLICE_MS), provider: it.provider, model: it.model, inputTokens: it.inputTokens, outputTokens: it.outputTokens, costUsd: cost })
        .onConflictDoUpdate({
          target: [usageCounts.slice, usageCounts.provider, usageCounts.model],
          set: {
            inputTokens: sql`${usageCounts.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${usageCounts.outputTokens} + excluded.output_tokens`,
            // A call nobody gave a price for leaves the known part standing.
            costUsd: sql`case when ${usageCounts.costUsd} is null then excluded.cost_usd else ${usageCounts.costUsd} + coalesce(excluded.cost_usd, 0) end`,
          },
        });
    },

    /** What each provider's work has cost since then, where anyone says. */
    async costs(from: Date): Promise<Map<string, number>> {
      const rows = await db
        .select({ provider: usageCounts.provider, cost: sql<string | null>`sum(${usageCounts.costUsd})` })
        .from(usageCounts)
        .where(gte(usageCounts.slice, from))
        .groupBy(usageCounts.provider);
      return new Map(rows.flatMap((it) => (it.cost === null ? [] : [[it.provider, Number(it.cost)] as const])));
    },

    /** This week by provider and model, most used first. */
    async totals(todayFrom: Date, weekFrom: Date): Promise<Total[]> {
      const today = sql`filter (where ${usageCounts.slice} >= ${todayFrom.toISOString()}::timestamptz)`;
      const rows = await db
        .select({
          provider: usageCounts.provider,
          model: usageCounts.model,
          weekIn: sql<string>`sum(${usageCounts.inputTokens})`,
          weekOut: sql<string>`sum(${usageCounts.outputTokens})`,
          weekCost: sql<string | null>`sum(${usageCounts.costUsd})`,
          todayIn: sql<string | null>`sum(${usageCounts.inputTokens}) ${today}`,
          todayOut: sql<string | null>`sum(${usageCounts.outputTokens}) ${today}`,
          todayCost: sql<string | null>`sum(${usageCounts.costUsd}) ${today}`,
        })
        .from(usageCounts)
        .where(gte(usageCounts.slice, weekFrom))
        .groupBy(usageCounts.provider, usageCounts.model)
        .orderBy(sql`sum(${usageCounts.inputTokens} + ${usageCounts.outputTokens}) desc`, usageCounts.model);
      const used = (input: string | null, output: string | null, cost: string | null): UsedTokens => ({ inputTokens: Number(input ?? 0), outputTokens: Number(output ?? 0), costUsd: cost === null ? null : Number(cost) });
      return rows.map((it) => ({ provider: it.provider, model: it.model, today: used(it.todayIn, it.todayOut, it.todayCost), week: used(it.weekIn, it.weekOut, it.weekCost) }));
    },
  };
}
export type UsageCounts = ReturnType<typeof createUsageCounts>;

/** The provider a model's name starts with, as in `openrouter/qwen/qwen3`. */
const providerOf = (model: string) => (model.includes("/") ? model.slice(0, model.indexOf("/")) : null);

/** The gateway, with what every call used passed on: chat replies, names, summaries and the rest. */
export function countedGateway(gateway: Gateway, add: (used: Used) => void): Gateway {
  return {
    ...gateway,
    async stream(alias, messages, signal, options): Promise<GatewayStream> {
      const opened = await gateway.stream(alias, messages, signal, options);
      const provider = opened.provider ?? providerOf(opened.model);
      // The helper that comes with Warpcore isn't an agent the person has.
      if (!provider) return opened;
      async function* chunks() {
        let last: Usage | null = null;
        try {
          for await (const chunk of opened.chunks) {
            if ("usage" in chunk) last = chunk.usage;
            yield chunk;
          }
        } finally {
          if (last && (last.inputTokens || last.outputTokens)) {
            const model = opened.model.startsWith(`${provider}/`) ? opened.model.slice(provider!.length + 1) : opened.model;
            add({ provider: provider!, model, inputTokens: last.inputTokens ?? 0, outputTokens: last.outputTokens ?? 0, costUsd: last.costUsd ?? last.estimatedUsd ?? null });
          }
        }
      }
      return { ...opened, chunks: chunks() };
    },
  };
}
