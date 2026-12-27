import { z } from "zod";

const Id = z.string().uuid();

/** What a budget is for. `helpers`: agents a chat starts to help it. */
export const BudgetUse = z.enum(["chats", "automations", "helpers"]);
export type BudgetUse = z.infer<typeof BudgetUse>;

/** How far work may go on one agent. */
export const Budget = z
  .object({
    id: Id,
    name: z.string().trim().min(1).max(60),
    /** The provider's id, as in `AgentUsage`. */
    agentId: z.string().min(1).max(100),
    /** Stop when this share of the plan is left. Null: use all of it. */
    keepPercent: z.number().int().min(0).max(100).nullable(),
    /**
     * What the person pays once the plan itself is used up, as a budget of its own: "Claude, past the plan". It needs a
     * limit: `capUsd` a month, or `keepCredits` where the agent sells credits.
     */
    pastPlan: z.boolean().default(false),
    /** Stop when Warpcore's work on this agent has cost this much in `capEvery`, by any budget. Past the plan: what the agent says was spent there this month, anywhere. Null: no cap. */
    capUsd: z.number().positive().max(10_000).nullable(),
    /** `week` starts on Monday, `month` on the 1st. */
    capEvery: z.enum(["week", "month"]).default("week"),
    /** Stop when this many bought credits are left. */
    keepCredits: z.number().nonnegative().nullable().default(null),
    /** Empty, with no projects either: anything. The closest one counts: a project's own, then one for a kind of work, then the agent's. */
    uses: z.array(BudgetUse).max(3),
    projectIds: z.array(Id).max(100),
    /** Never taken over to by itself: when the one before it stops, the person is asked. For what costs money, or a smaller model. */
    asksFirst: z.boolean(),
  })
  .strict()
  .refine((it) => !it.pastPlan || it.capUsd !== null || it.keepCredits !== null, "paid use past a plan needs a limit");
export type Budget = z.infer<typeof Budget>;

/**
 * GET and PUT /api/budgets. A PUT replaces all of it. A GET holds one for every connected agent, and an order for every
 * job, so what comes back can be changed and sent as it is.
 */
export const Budgets = z
  .object({
    budgets: z.array(Budget).max(50),
    /** For each alias, budgets in the order they're tried. One that's left out comes last. */
    order: z.record(z.string().max(100), z.array(Id).max(50)),
  })
  .strict()
  .refine(({ budgets }) => new Set(budgets.map((it) => it.id)).size === budgets.length, "two budgets share an id");
export type Budgets = z.infer<typeof Budgets>;

/**
 * Why a budget stopped.
 * - `kept`: what's left is the share it keeps.
 * - `used-up`: the agent's own limit is reached.
 * - `would-cost`: the same, and going on would be paid extra use.
 * - `cap`: its dollars are spent, or its credits are down to what it keeps.
 * - `paid-off`: past the plan, and paid use is switched off at the agent.
 * - `signed-out`: the agent isn't connected.
 */
export const BudgetStop = z.enum(["kept", "used-up", "would-cost", "cap", "paid-off", "signed-out"]);
export type BudgetStop = z.infer<typeof BudgetStop>;

export const BudgetPaused = z.object({
  /** The first one that covers this work. */
  budget: Budget,
  why: BudgetStop,
  /** When it has room again, if anyone says. */
  until: z.iso.datetime().nullable(),
  /** The ones with room, to go on with once the person picks: send its id as `budgetId` with the reply. */
  goOn: z.array(Budget),
});
export type BudgetPaused = z.infer<typeof BudgetPaused>;

/** GET /api/budgets/next: for a chat that may not exist yet. `budgetId`: what's picked there. */
export const NextBudgetQuery = z.object({ alias: z.string().min(1).max(100), projectId: Id.optional(), budgetId: Id.optional(), repo: z.enum(["true", "false"]).optional() });

/** GET /api/budgets/next, and GET /api/sessions/:id/budget?alias=…: what the chat's next reply would use. Both null: no budget covers it. */
export const ChatBudget = z.object({
  budget: Budget.nullable(),
  paused: BudgetPaused.nullable(),
  /** Agents that can do this work, to pick from. */
  agents: z.array(z.string()).default([]),
});
export type ChatBudget = z.infer<typeof ChatBudget>;
