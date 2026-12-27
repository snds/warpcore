import { createHash } from "node:crypto";
import type { AgentUsage, Usage } from "@warpcore/contracts";
import { Budgets, type Budget, type BudgetPaused, type BudgetStop, type BudgetUse, type ChatBudget } from "@warpcore/contracts/budgets";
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

/** How closely a budget fits some work. One for this project beats one for automations, and both beat the agent's own. */
const fit = (budget: Budget, { projectId }: Work) => (projectId !== null && budget.projectIds.includes(projectId) ? 2 : budget.uses.length > 0 ? 1 : 0);
/** Paid use past a plan is in line on its own, so it never stands in for the plan. */
const line = (it: Pick<Budget, "agentId" | "pastPlan">) => `${it.agentId}${it.pastPlan ? "+" : ""}`;
const plain = (it: Budget) => !it.pastPlan && it.uses.length === 0 && it.projectIds.length === 0;

/** An agent that can be asked now. */
export type Asked = { id: string; name: string };

/** The id of the budget an agent has before anyone sets one: the same each time, so an order can hold it. */
export function ownId(agentId: string): string {
  const hex = createHash("sha256").update(`budget:${agentId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * What's kept, with a budget for every agent that can be asked. Without this, limiting one agent would leave out all the
 * others, and one connected later would never be used. New ones go in where Settings has them, before paid use past a plan.
 */
export function complete({ budgets, order }: Budgets, agents: Asked[], orderOf: (alias: string) => string[], aliases: readonly string[]): Budgets {
  const added = agents
    .filter((agent) => !budgets.some((it) => it.agentId === agent.id && plain(it)))
    .map((agent): Budget => ({ id: ownId(agent.id), name: agent.name.slice(0, 60), agentId: agent.id, keepPercent: null, pastPlan: false, capUsd: null, capEvery: "week", keepCredits: null, uses: [], projectIds: [], asksFirst: false }));
  const all = [...budgets, ...added];
  const filled = aliases.map((alias): [string, string[]] => {
    const kept = order[alias] ?? [];
    const inSettings = orderOf(alias);
    const rest = all.filter((it) => !kept.includes(it.id) && (plain(it) || it.pastPlan));
    const at = (it: Budget) => (inSettings.indexOf(it.agentId) + 1 || inSettings.length + 1) + (it.pastPlan ? 1_000 : 0);
    const past = (id: string) => all.find((it) => it.id === id)?.pastPlan ?? false;
    const news = rest.sort((a, b) => at(a) - at(b));
    // Whatever stands last in the person's order as paid use past a plan stays last.
    let end = kept.length;
    while (end > 0 && past(kept[end - 1]!)) end--;
    return [alias, [...kept.slice(0, end), ...news.filter((it) => !it.pastPlan).map((it) => it.id), ...kept.slice(end), ...news.filter((it) => it.pastPlan).map((it) => it.id)]];
  });
  return { budgets: all, order: { ...order, ...Object.fromEntries(filled) } };
}

type Can = (agentId: string, alias: string, repo: boolean) => boolean;

/**
 * Who does a piece of work: the first budget that covers it and has room. Going on to a later one is by itself, unless
 * that one asks first. Null: no budget covers it, so the order in Settings decides, as without budgets.
 */
export function choose({ budgets, order }: Budgets, usage: Usage, work: Work, can: Can): Choice | null {
  const picked = budgets.find((it) => it.id === work.picked);
  // Picking an agent keeps to its closest limit: it isn't a way around the one set for this project.
  const covering = budgets.filter((it) => covers(it, work));
  const closest = (it: Budget) => covering.every((other) => line(other) !== line(it) || fit(other, work) <= fit(it, work));
  const mine = picked && (covers(picked, work) ? covering.find((it) => line(it) === line(picked) && closest(it)) : picked);
  const ranks = order[work.alias] ?? [];
  const place = (it: Budget) => {
    if (it === mine) return -1;
    // A limit for one kind of work stands where its agent does.
    const at = [it, ...budgets.filter((other) => line(other) === line(it))].map((other) => ranks.indexOf(other.id)).find((rank) => rank >= 0);
    return at ?? budgets.length;
  };
  const stopped = (it: Budget) => stopOf(it, usage.agents.find((agent) => agent.id === it.agentId), usage.weekFrom);
  const inLine = budgets
    .filter((it) => it === mine || (covering.includes(it) && closest(it)))
    // Before the plan is used up there's nothing past it: the agent would take what's left of the plan, which may be kept.
    .filter((it) => {
      const agent = usage.agents.find((agent) => agent.id === it.agentId);
      return !it.pastPlan || !agent || usedUp(agent);
    })
    // An agent with no model for this job can't take it. One that's signed out has none either, and says so instead.
    .filter((it) => can(it.agentId, work.alias, work.repo ?? false) || stopped(it)?.why === "signed-out")
    .sort((a, b) => place(a) - place(b));
  const [first] = inLine;
  if (!first) return null;
  const stop = stopped(first);
  const room = inLine.filter((it) => stopped(it) === null);
  // The first one never asks: the person put it there. After it, only those that don't ask take over.
  const agents = room.filter((it) => it === first || !it.asksFirst);
  if (agents[0]) return { budget: agents[0], agents: [...new Set(agents.map((it) => it.agentId))], pastPlan: agents.filter((it) => it.pastPlan).map((it) => it.agentId) };
  return { paused: { budget: first, ...stop!, goOn: room } };
}

export function createBudgets({ db, usage, can, agents, order, aliases, reorder }: { db: Db; usage: () => Promise<Usage>; can: Can; /** Those that can be asked now. */ agents: () => Asked[]; /** Who answers for a job, as Settings has it. */ order: (alias: string) => string[]; aliases: readonly string[]; /** Keeps Settings' order the same as the budgets', for what no budget has a say in. */ reorder?: (alias: string, agents: string[]) => Promise<unknown> }) {
  const filled = (value: Budgets) => complete(value, agents(), order, aliases);
  const kept = async (ownerSub: string): Promise<Budgets> => {
    const [row] = await db.select({ value: table.value }).from(table).where(eq(table.ownerSub, ownerSub));
    return row ? Budgets.parse(row.value) : { budgets: [], order: {} };
  };
  /** What a run was started for, and with. Kept only while Warpcore runs: after that it goes by the chat's own budget. */
  const notes = new Map<string, { use: BudgetUse; picked: string | null }>();
  const paying = new Map<string, string[]>();
  return {
    /** Every agent's, those nobody has changed too. */
    get: async (ownerSub: string): Promise<Budgets> => filled(await kept(ownerSub)),
    note: (taskId: string, it: { use: BudgetUse; picked: string | null }) => void notes.set(taskId, it),
    allow: (taskId: string, agents: string[]) => void paying.set(taskId, agents),
    /** Whether a run may go on past an agent's plan. */
    mayPay: (taskId: string, agentId: string) => paying.get(taskId)?.includes(agentId) ?? false,
    noted: (taskId: string) => notes.get(taskId) ?? { use: "chats" as const, picked: null },
    async put(ownerSub: string, value: Budgets): Promise<Budgets> {
      const ids = new Set(value.budgets.map((it) => it.id));
      const next: Budgets = { budgets: value.budgets, order: Object.fromEntries(Object.entries(value.order).map(([alias, order]) => [alias, [...new Set(order)].filter((id) => ids.has(id))])) };
      await db.insert(table).values({ ownerSub, value: next }).onConflictDoUpdate({ target: table.ownerSub, set: { value: next, updatedAt: new Date() } });
      const whole = filled(next);
      for (const alias of aliases) {
        const now = order(alias);
        const theirs = [...new Set((whole.order[alias] ?? []).flatMap((id) => whole.budgets.find((it) => it.id === id && !it.pastPlan)?.agentId ?? []))].filter((id) => now.includes(id));
        if (theirs.join() !== now.join()) await reorder?.(alias, theirs);
      }
      return whole;
    },
    async choose(ownerSub: string, work: Work): Promise<Choice | null> {
      const mine = await kept(ownerSub);
      // Nothing set up: nothing to look at either, so a reply starts as fast as before.
      return mine.budgets.length === 0 ? null : choose(filled(mine), await usage(), work, can);
    },
    /** What work would use, to show before it's asked for. With nothing set nothing stops, so then it's who's asked first. */
    async next(ownerSub: string, work: Work): Promise<ChatBudget> {
      const mine = await kept(ownerSub);
      const choice = choose(filled(mine), await usage(), work, can);
      const able = agents().map((it) => it.id).filter((id) => can(id, work.alias, work.repo ?? false));
      if (!choice) return { budget: null, paused: null, agents: able };
      if (!("paused" in choice)) return { budget: choice.budget, paused: null, agents: able };
      return mine.budgets.length === 0 ? { budget: choice.paused.budget, paused: null, agents: able } : { budget: null, paused: choice.paused, agents: able };
    },
  };
}
export type BudgetService = ReturnType<typeof createBudgets>;
