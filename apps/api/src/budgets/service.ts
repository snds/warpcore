import type { AgentUsage, Usage } from "@warpcore/contracts";
import { Budgets, type Budget, type BudgetPaused, type BudgetStop, type BudgetUse } from "@warpcore/contracts/budgets";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { budgets as table } from "../db/schema";

export type Work = { alias: string; use: BudgetUse; projectId: string | null; /** The chat's own pick. */ picked: string | null; /** In a copy of a repo, which fewer agents can do. */ repo?: boolean };
/** `agents`: who may be asked, in order. `pastPlan`: the ones of them that may go on once the person pays past the plan. */
export type Choice = { budget: Budget; agents: string[]; pastPlan: string[] } | { paused: BudgetPaused };

type Stop = { why: BudgetStop; until: string | null };

const nextMonth = (now = new Date()) => new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();

/** The plan's own limits, without one kind of model's, that are fully used. */
const usedUp = (agent: AgentUsage) => agent.limits.some((it) => it.model === null && it.leftPercent <= 0);

/** Paid use past the plan goes by the agent's own count of it, and stops when that can't be read: nobody would know what it costs. */
function pastPlanStop(budget: Budget, { extra, credits }: AgentUsage): Stop | null {
  if (extra && !extra.on) return { why: "paid-off", until: null };
  if (budget.capUsd !== null && (extra?.spentUsd ?? Infinity) >= budget.capUsd) return { why: "cap", until: extra?.spentUsd == null ? null : nextMonth() };
  const left = credits === null ? NaN : Number(credits);
  if (budget.keepCredits !== null && !(left > budget.keepCredits)) return { why: "cap", until: null };
  return null;
}

/** Whether a budget has room, from what its agent last said. Null: it does, or nobody can say that it doesn't. */
export function stopOf(budget: Budget, agent: AgentUsage | undefined, weekFrom: string): Stop | null {
  if (!agent || agent.left === "signed-out") return { why: "signed-out", until: null };
  if (budget.pastPlan) return pastPlanStop(budget, agent);
  if (budget.capUsd !== null && ((budget.capEvery === "month" ? agent.used.monthUsd : agent.used.week.costUsd) ?? 0) >= budget.capUsd) {
    const next = new Date(weekFrom);
    next.setDate(next.getDate() + 7);
    return { why: "cap", until: budget.capEvery === "month" ? nextMonth() : next.toISOString() };
  }
  // A limit on one kind of model leaves the others going, so only the agent's own count.
  const limits = agent.limits.filter((it) => it.model === null);
  const keep = budget.keepPercent ?? 0;
  const reached = limits.filter((it) => it.leftPercent <= keep);
  if (reached.length === 0) return null;
  const usedUp = reached.some((it) => it.leftPercent <= 0);
  // Room again only once every reached limit has started over.
  const until = reached.some((it) => it.resetsAt === null) ? null : reached.map((it) => it.resetsAt!).sort().at(-1)!;
  return { why: !usedUp ? "kept" : agent.extra?.on ? "would-cost" : "used-up", until };
}

const covers = (budget: Budget, { use, projectId }: Work) =>
  (budget.uses.length === 0 && budget.projectIds.length === 0) || budget.uses.includes(use) || (projectId !== null && budget.projectIds.includes(projectId));

type Can = (agentId: string, alias: string, repo: boolean) => boolean;

/**
 * Who does a piece of work: the first budget that covers it and has room. Going on to a later one is by itself, unless
 * that one asks first. Null: no budget covers it, so the order in Settings decides, as without budgets.
 */
export function choose({ budgets, order }: Budgets, usage: Usage, work: Work, can: Can): Choice | null {
  const place = (it: Budget) => {
    const at = (order[work.alias] ?? []).indexOf(it.id);
    return it.id === work.picked ? -1 : at < 0 ? budgets.length : at;
  };
  const stopped = (it: Budget) => stopOf(it, usage.agents.find((agent) => agent.id === it.agentId), usage.weekFrom);
  const line = budgets
    .filter((it) => it.id === work.picked || covers(it, work))
    // Before the plan is used up there's nothing past it: the agent would take what's left of the plan, which may be kept.
    .filter((it) => {
      const agent = usage.agents.find((agent) => agent.id === it.agentId);
      return !it.pastPlan || !agent || usedUp(agent);
    })
    // An agent with no model for this job can't take it. One that's signed out has none either, and says so instead.
    .filter((it) => can(it.agentId, work.alias, work.repo ?? false) || stopped(it)?.why === "signed-out")
    .sort((a, b) => place(a) - place(b));
  const [first] = line;
  if (!first) return null;
  const stop = stopped(first);
  const room = line.filter((it) => stopped(it) === null);
  // The first one never asks: the person put it there. After it, only those that don't ask take over.
  const agents = room.filter((it) => it === first || !it.asksFirst);
  if (agents[0]) return { budget: agents[0], agents: [...new Set(agents.map((it) => it.agentId))], pastPlan: agents.filter((it) => it.pastPlan).map((it) => it.agentId) };
  return { paused: { budget: first, ...stop!, goOn: room } };
}

export function createBudgets({ db, usage, can }: { db: Db; usage: () => Promise<Usage>; can: Can }) {
  const get = async (ownerSub: string): Promise<Budgets> => {
    const [row] = await db.select({ value: table.value }).from(table).where(eq(table.ownerSub, ownerSub));
    return row ? Budgets.parse(row.value) : { budgets: [], order: {} };
  };
  /** What a run was started for, and with. Kept only while Warpcore runs: after that it goes by the chat's own budget. */
  const notes = new Map<string, { use: BudgetUse; picked: string | null }>();
  const paying = new Map<string, string[]>();
  return {
    get,
    note: (taskId: string, it: { use: BudgetUse; picked: string | null }) => void notes.set(taskId, it),
    allow: (taskId: string, agents: string[]) => void paying.set(taskId, agents),
    /** Whether a run may go on past an agent's plan. */
    mayPay: (taskId: string, agentId: string) => paying.get(taskId)?.includes(agentId) ?? false,
    noted: (taskId: string) => notes.get(taskId) ?? { use: "chats" as const, picked: null },
    async put(ownerSub: string, value: Budgets): Promise<Budgets> {
      const ids = new Set(value.budgets.map((it) => it.id));
      const kept: Budgets = { budgets: value.budgets, order: Object.fromEntries(Object.entries(value.order).map(([alias, order]) => [alias, [...new Set(order)].filter((id) => ids.has(id))])) };
      await db.insert(table).values({ ownerSub, value: kept }).onConflictDoUpdate({ target: table.ownerSub, set: { value: kept, updatedAt: new Date() } });
      return kept;
    },
    async choose(ownerSub: string, work: Work): Promise<Choice | null> {
      const mine = await get(ownerSub);
      // Nothing set up: nothing to look at either, so a reply starts as fast as before.
      return mine.budgets.length === 0 ? null : choose(mine, await usage(), work, can);
    },
  };
}
export type BudgetService = ReturnType<typeof createBudgets>;
