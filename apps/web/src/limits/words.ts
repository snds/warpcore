import type { AgentLimit, AgentUsage, UsedTokens } from "@warpcore/contracts";
import type { Budget, BudgetPaused, BudgetUse } from "@warpcore/contracts/budgets";
import { clockTime, counted, meta } from "../shell/format";

/**
 * What an agent has left, in its own unit. Units never mix: a plan shares a percent, a key has dollars, and some have
 * credits. "About" marks a price nobody charged. What isn't known is said, never guessed.
 */

const DAY = 86_400_000;
const DATE = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" });
const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long" });

/** `$5`, `$3.80`, and `$0.42`. */
export const money = (usd: number) => (Number.isInteger(usd) ? `$${usd.toLocaleString("en-US")}` : `$${usd.toFixed(2)}`);
/** `840K`, `4.2M`: how much work, never a limit. */
export const tokens = (n: number) => (n >= 999_500 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : `${n}`);

/** `at 3:00 PM` today, `Monday, 9:00 AM` this week, then the date. */
export function when(at: string, now = Date.now()): string {
  const then = new Date(at);
  if (then.toDateString() === new Date(now).toDateString()) return `at ${clockTime(then)}`;
  return then.getTime() - now < 6.5 * DAY ? `${WEEKDAY.format(then)}, ${clockTime(then)}` : DATE.format(then);
}
/** The same after "until": `3:00 PM`, `Monday`. */
export function until(at: string, now = Date.now()): string {
  return when(at, now).replace(/^at /, "").replace(/, .*$/, "");
}

/** Two providers go by "Claude" here: the plan through Claude Code, and the key. */
export const agentName = ({ id, name }: Pick<AgentUsage, "id" | "name">) => (id === "anthropic" && name === "Claude" ? "Claude API" : name);
export const lineName = (budget: Pick<Budget, "pastPlan">, agent: Pick<AgentUsage, "id" | "name">) => (budget.pastPlan ? `${agentName(agent)}, past the plan` : agentName(agent));

export type Left = {
  /** `61% left, stops at 10%`, `$3.80/$5`. */
  value: string;
  /** Not known, so said quietly. */
  quiet?: boolean;
  /** Without a number there's no bar. */
  percent?: number;
  level?: "ok" | "low" | "out";
  stopAt?: number;
  caption?: string;
};

const PERIOD: Record<NonNullable<AgentLimit["period"]>, string> = { hours: "", day: "Today", week: "This week", month: "This month" };
/** `5 hours`, `This week`, `Opus, this week`. */
export function periodWords({ period, hours, model }: Pick<AgentLimit, "period" | "hours" | "model">): string {
  const span = period === "hours" ? (hours ? counted(hours, "hour") : "") : period ? PERIOD[period] : "";
  return model ? [model, span.toLowerCase()].filter(Boolean).join(", ") : span;
}

const amount = ({ dollars, leftPercent }: AgentLimit) => (dollars ? `${money(dollars.left)}/${money(dollars.total)}` : leftPercent <= 0 ? "Used up" : `${Math.max(1, Math.round(leftPercent))}% left`);

/** One of the agent's own limits. */
export function limitLeft(limit: AgentLimit, stopAt: number | null = null, now = Date.now()): Left {
  const stops = stopAt !== null && stopAt > 0 && limit.leftPercent > 0;
  return {
    value: stops ? `${amount(limit)}, stops at ${stopAt}%` : amount(limit),
    percent: limit.leftPercent,
    level: limit.level,
    ...(stops && { stopAt }),
    ...(limit.resetsAt && { caption: `Resets ${when(limit.resetsAt, now)}` }),
  };
}

/** What's left of dollars the person set themselves, from what Warpcore counted or the agent says was spent. */
function capLeft(cap: number, spent: number | null, about: boolean, every: Budget["capEvery"]): Left {
  if (spent === null) return { value: "Unavailable", quiet: true, caption: `Stops at ${money(cap)} a ${every}` };
  const left = Math.max(0, cap - spent);
  const percent = (left / cap) * 100;
  return { value: `${about ? "About " : ""}${money(Number(left.toFixed(2)))}/${money(cap)}`, percent, level: percent <= 5 ? "out" : percent <= 20 ? "low" : "ok", caption: `This ${every}` };
}

/** What's left for one row: an agent within its limit, or what's paid past its plan. */
export function leftOf(agent: AgentUsage | undefined, budget?: Budget, now = Date.now()): Left {
  if (!agent || agent.left === "signed-out") return { value: "You're signed out" };
  if (budget?.pastPlan) {
    if (agent.extra && !agent.extra.on) return { value: `Turned off in ${agentName(agent)}` };
    if (budget.keepCredits !== null) return agent.credits === null ? { value: "Unavailable", quiet: true } : { value: `${agent.credits} credits left, stops at ${budget.keepCredits}` };
    return capLeft(budget.capUsd!, agent.extra?.spentUsd ?? null, false, "month");
  }
  if (budget?.capUsd != null) return capLeft(budget.capUsd, (budget.capEvery === "month" ? agent.used.monthUsd : agent.used.week.costUsd) ?? 0, agent.cost === "estimate", budget.capEvery);
  // The one that runs out first, without those on one kind of model: they leave the others going.
  const first = agent.limits.find((it) => it.model === null) ?? agent.limits[0];
  if (first && (agent.left === "known" || agent.left === "stale")) {
    const left = limitLeft(first, budget?.keepPercent, now);
    return agent.left === "stale" && agent.checkedAt ? { ...left, quiet: true, caption: `Checked at ${clockTime(agent.checkedAt)}` } : left;
  }
  if (agent.left === "waiting") return { value: "Shows after your first chat", quiet: true };
  if (agent.left === "none") return { value: agent.kind === "local" ? "Free" : "No limit" };
  return { value: "Unavailable", quiet: true };
}

/** `$2.10`, or `about $13` when nobody charged it. */
export const cost = ({ costUsd }: UsedTokens, how: AgentUsage["cost"]) => (costUsd === null || costUsd === 0 ? null : `${how === "estimate" ? "about " : ""}${costUsd < 0.01 ? "under $0.01" : money(Number(costUsd.toFixed(2)))}`);
/** `4.2M tokens · about $13`. */
export function usedWords(used: UsedTokens, how: AgentUsage["cost"]): string {
  const all = used.inputTokens + used.outputTokens;
  return all === 0 ? "Nothing yet" : meta(`${tokens(all)} tokens`, cost(used, how));
}

export const USE_WORDS: Record<BudgetUse, string> = { chats: "Chats", automations: "Automations", helpers: "Helpers" };

/** Where a limit stops, in a few words: `Stops at 10% left`, `$20 a month`. */
export function stopWords(it: Pick<Budget, "keepPercent" | "capUsd" | "capEvery" | "keepCredits">): string {
  if (it.capUsd !== null) return `${money(it.capUsd)} a ${it.capEvery}`;
  if (it.keepCredits !== null) return `Stops at ${it.keepCredits} credits left`;
  return it.keepPercent ? `Stops at ${it.keepPercent}% left` : "No limit";
}

/** Why a chat's agent stopped, as a title: what's true, and until when. */
export function pausedWords({ why, until: till, budget }: Pick<BudgetPaused, "why" | "until" | "budget">, name: string, now = Date.now()): string {
  const back = till ? ` until ${until(till, now)}` : "";
  if (why === "signed-out") return `You're signed out of ${name}`;
  if (why === "paid-off") return `Use past the plan is off in ${name}`;
  if (why === "used-up" || why === "would-cost") return `${name} is used up${back}`;
  return `${name} reached your limit${back || (budget.keepPercent ? ` of ${budget.keepPercent}% left` : "")}`;
}
