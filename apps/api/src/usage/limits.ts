import { limitLevel, type AgentLimit, type AgentUsage } from "@warpcore/contracts";
import { z } from "zod";

/** What one look at an agent's limits found. A look that fails throws instead. */
export type Reading = { left: "known"; limits: AgentLimit[]; extra: AgentUsage["extra"]; credits: string | null } | { left: "none" } | { left: "unavailable" } | /** It only says with an answer, and there's been none lately. */ { left: "waiting" };

const HOUR = 60;
const DAY = 24 * HOUR;
/** 5 hours, a day, a week, a month: how an agent's window of minutes reads. */
function period(minutes: number | null | undefined): Pick<AgentLimit, "period" | "hours"> {
  if (!minutes || minutes <= 0) return { period: null, hours: null };
  if (minutes < DAY) return { period: "hours", hours: Math.max(1, Math.round(minutes / HOUR)) };
  if (minutes === DAY) return { period: "day", hours: null };
  if (minutes === 7 * DAY) return { period: "week", hours: null };
  if (minutes >= 28 * DAY && minutes <= 31 * DAY) return { period: "month", hours: null };
  return { period: "hours", hours: Math.round(minutes / HOUR) };
}

const left = (used: number) => Math.min(100, Math.max(0, 100 - used));
/** Null rather than a broken date: the agent wrote it, and it's only shown. */
function when(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const at = new Date(typeof value === "number" ? value * 1000 : value);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

const RUNS = { hours: 0, day: 1, week: 2, month: 3 } as const;
/** The one that runs out first, first. Even: the shorter one. */
export const sorted = (limits: AgentLimit[]) => limits.sort((a, b) => a.leftPercent - b.leftPercent || (a.period ? RUNS[a.period] : 4) - (b.period ? RUNS[b.period] : 4));

const Window = z.object({ utilization: z.number().nullish(), utilization_precise: z.number().nullish(), resets_at: z.string().nullish() });
const ClaudeAnswer = z.object({
  rate_limits_available: z.boolean(),
  rate_limits: z
    .object({
      five_hour: Window.nullish(),
      seven_day: Window.nullish(),
      seven_day_opus: Window.nullish(),
      seven_day_sonnet: Window.nullish(),
      model_scoped: z.array(Window.extend({ display_name: z.string() })).nullish(),
      // In hundredths of its currency, as Anthropic's own types say.
      extra_usage: z.object({ is_enabled: z.boolean(), used_credits: z.number().nullish(), monthly_limit: z.number().nullish(), currency: z.string().nullish() }).nullish(),
    })
    .nullable(),
});

/** Claude Code's answer to `get_usage`, the numbers its own /usage shows. `warned`: the limits it has said are close. */
export function fromClaude(answer: unknown, warned: ReadonlySet<string> = new Set()): Reading {
  const { rate_limits_available, rate_limits } = ClaudeAnswer.parse(answer);
  // Signed in with a key instead of a plan: there are no limits to read.
  if (!rate_limits_available) return { left: "unavailable" };
  if (!rate_limits) throw new Error("no limits in the answer");
  const limits: AgentLimit[] = [];
  const add = (id: string, minutes: number, model: string | null, it: z.infer<typeof Window> | null | undefined) => {
    const used = it?.utilization;
    if (used === null || used === undefined || (model && limits.some((other) => other.model === model))) return;
    // Used up goes by the whole number: a blocked plan can read just under 100 in the finer one.
    const leftPercent = used >= 100 ? 0 : left(it?.utilization_precise ?? used);
    limits.push({ id, ...period(minutes), model, leftPercent, dollars: null, resetsAt: when(it?.resets_at), level: limitLevel(leftPercent, warned.has(id)) });
  };
  add("five_hour", 5 * HOUR, null, rate_limits.five_hour);
  add("seven_day", 7 * DAY, null, rate_limits.seven_day);
  add("seven_day_opus", 7 * DAY, "Opus", rate_limits.seven_day_opus);
  add("seven_day_sonnet", 7 * DAY, "Sonnet", rate_limits.seven_day_sonnet);
  for (const it of rate_limits.model_scoped ?? []) add(`seven_day:${it.display_name}`, 7 * DAY, it.display_name, it);
  if (limits.length === 0) throw new Error("no limits in the answer");
  const extra = rate_limits.extra_usage;
  const usd = (cents: number | null | undefined) => (cents === null || cents === undefined || (extra?.currency ?? "USD").toUpperCase() !== "USD" ? null : Math.max(0, cents) / 100);
  return { left: "known", limits: sorted(limits), extra: extra ? { on: extra.is_enabled, spentUsd: usd(extra.used_credits), limitUsd: usd(extra.monthly_limit) } : null, credits: null };
}

const CodexWindow = z.object({ usedPercent: z.number(), windowDurationMins: z.number().nullish(), resetsAt: z.number().nullish() });
const Snapshot = z.object({
  limitId: z.string().nullish(),
  limitName: z.string().nullish(),
  primary: CodexWindow.nullish(),
  secondary: CodexWindow.nullish(),
  credits: z.object({ hasCredits: z.boolean(), balance: z.string().nullish() }).nullish(),
});
const ChatGptAnswer = z.object({ rateLimits: Snapshot, rateLimitsByLimitId: z.record(z.string(), Snapshot).nullish() });

/** Codex's answer to `account/rateLimits/read`. The plan's own limits, then any for a single model. */
export function fromChatGpt(answer: unknown): Reading {
  const { rateLimits, rateLimitsByLimitId } = ChatGptAnswer.parse(answer);
  const main = rateLimits.limitId ?? "codex";
  const snapshots = [rateLimits, ...Object.entries(rateLimitsByLimitId ?? {}).flatMap(([id, it]) => (id === main ? [] : [{ ...it, limitId: id }]))];
  const limits = snapshots.flatMap((it, at) =>
    ([it.primary, it.secondary] as const).flatMap((window, second): AgentLimit[] => {
      if (!window) return [];
      const leftPercent = left(window.usedPercent);
      const id = it.limitId ?? main;
      return [{ id: `${id}:${second ? "secondary" : "primary"}`, ...period(window.windowDurationMins), model: at === 0 ? null : (it.limitName ?? id), leftPercent, dollars: null, resetsAt: when(window.resetsAt), level: limitLevel(leftPercent) }];
    }),
  );
  if (limits.length === 0) return { left: "unavailable" };
  return { left: "known", limits: sorted(limits), extra: rateLimits.credits ? { on: rateLimits.credits.hasCredits, spentUsd: null, limitUsd: null } : null, credits: rateLimits.credits?.hasCredits ? (rateLimits.credits.balance ?? null) : null };
}

const OpenRouterAnswer = z.object({
  data: z.object({
    limit: z.number().nullable(),
    limit_remaining: z.number().nullable(),
    limit_reset: z.string().nullish(),
    free_model_daily_requests: z.object({ limit: z.number(), remaining: z.number() }).nullish(),
  }),
});

/** OpenRouter starts a key's limit again at midnight UTC, and its weeks on Monday. */
function nextReset(every: string | null | undefined, now: Date): { period: AgentLimit["period"]; resetsAt: string | null } {
  const [year, month, day] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString();
  if (every === "daily") return { period: "day", resetsAt: at(year, month, day + 1) };
  if (every === "weekly") return { period: "week", resetsAt: at(year, month, day + (((8 - now.getUTCDay()) % 7) || 7)) };
  if (every === "monthly") return { period: "month", resetsAt: at(year, month + 1, 1) };
  return { period: null, resetsAt: null };
}

/** OpenRouter's answer to GET /key: the key's own limit, or on the free plan, the day's free requests. */
export function fromOpenRouter(answer: unknown, free: boolean, now = new Date()): Reading {
  const { data } = OpenRouterAnswer.parse(answer);
  const limits: AgentLimit[] = [];
  if (data.limit !== null && data.limit > 0) {
    const remaining = Math.min(data.limit, Math.max(0, data.limit_remaining ?? 0));
    const leftPercent = (remaining / data.limit) * 100;
    limits.push({ id: "key", ...nextReset(data.limit_reset, now), hours: null, model: null, leftPercent, dollars: { left: remaining, total: data.limit }, level: limitLevel(leftPercent) });
  }
  const requests = data.free_model_daily_requests;
  if (free && requests && requests.limit > 0) {
    const leftPercent = left(100 - (requests.remaining / requests.limit) * 100);
    limits.push({ id: "free", ...nextReset("daily", now), hours: null, model: null, leftPercent, dollars: null, level: limitLevel(leftPercent) });
  }
  return limits.length ? { left: "known", limits: sorted(limits), extra: null, credits: null } : { left: "none" };
}

const Quota = z.object({
  isUnlimitedEntitlement: z.boolean(),
  entitlementRequests: z.number(),
  remainingPercentage: z.number(),
  overage: z.number().nonnegative().nullish(),
  overageAllowedWithExhaustedQuota: z.boolean(),
  resetDate: z.string().nullish(),
});
const CopilotAnswer = z.object({ quotaSnapshots: z.record(z.string(), Quota) });

/** What GitHub charges for one AI credit past the plan (docs.github.com, 2026-12). */
const COPILOT_CREDIT_USD = 0.01;

/** Copilot's answer to `account.getQuota`. Its plans start again each month. What replies outside an editor use is `premium_interactions`; completions in an editor don't matter here. */
export function fromCopilot(answer: unknown): Reading {
  const { chat, premium_interactions: premium } = CopilotAnswer.parse(answer).quotaSnapshots;
  const read = Object.entries({ premium, chat }).flatMap(([id, it]) => (it ? [{ id, ...it }] : []));
  if (read.length === 0) return { left: "unavailable" };
  const limits = read.flatMap((it): AgentLimit[] => {
    if (it.isUnlimitedEntitlement || it.entitlementRequests < 0) return [];
    const leftPercent = left(100 - it.remainingPercentage);
    return [{ id: it.id, period: "month", hours: null, model: null, leftPercent, dollars: null, resetsAt: when(it.resetDate), level: limitLevel(leftPercent) }];
  });
  // GitHub's own cap on it isn't in this answer.
  const over = read.every((it) => typeof it.overage !== "number") ? null : read.reduce((sum, it) => sum + (it.overage ?? 0), 0) * COPILOT_CREDIT_USD;
  return limits.length ? { left: "known", limits: sorted(limits), extra: { on: read.some((it) => it.overageAllowedWithExhaustedQuota), spentUsd: over, limitUsd: null }, credits: null } : { left: "none" };
}

const Cents = z.object({ val: z.number() }).nullish();
const GrokAnswer = z.object({
  config: z.object({
    creditUsagePercent: z.number().nullish(),
    currentPeriod: z.object({ type: z.string().nullish(), end: z.string().nullish() }).nullish(),
    onDemandCap: Cents,
    onDemandUsed: Cents,
    prepaidBalance: Cents,
  }),
});
const GROK_PERIODS: Record<string, AgentLimit["period"]> = { DAILY: "day", WEEKLY: "week", MONTHLY: "month" };

/** Grok Build's answer to `x.ai/billing`, the numbers its own /usage shows. Money is in cents. */
export function fromGrok(answer: unknown): Reading {
  const { config } = GrokAnswer.parse(answer);
  if (config.creditUsagePercent == null) return { left: "unavailable" };
  const leftPercent = left(config.creditUsagePercent);
  const { type, end } = config.currentPeriod ?? {};
  const cap = config.onDemandCap?.val ?? 0;
  const bought = (config.prepaidBalance?.val ?? 0) > 0;
  return {
    left: "known",
    limits: [{ id: "plan", period: GROK_PERIODS[type?.split("_").at(-1) ?? ""] ?? null, hours: null, model: null, leftPercent, dollars: null, resetsAt: when(end), level: limitLevel(leftPercent) }],
    // Money put in ahead goes too, and how much of it went isn't said, so then nobody knows what was spent.
    extra: { on: cap > 0 || bought, spentUsd: bought || !config.onDemandUsed ? null : Math.max(0, config.onDemandUsed.val) / 100, limitUsd: cap > 0 ? cap / 100 : null },
    credits: null,
  };
}
