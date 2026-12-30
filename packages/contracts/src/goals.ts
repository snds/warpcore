import { z } from "zod";

/** The tool a project's chat plans a shared goal with, kept on its message as `{ goal, title }` for the card. */
export const GOAL_TOOL = "propose_goal";
/** The tool it offers one more part with, kept as `{ goal, part, project }`. */
export const GOAL_ADD_TOOL = "add_to_goal";
export const MAX_GOAL_PARTS = 8;

export const GoalState = z.enum(["draft", "working", "done", "stopped", "declined"]);
export type GoalState = z.infer<typeof GoalState>;
/** The first two aren't on the list: one waits for the person's OK to join it, the other didn't get it. */
export const GoalPartState = z.enum(["offered", "left_out", "waiting", "working", "done", "failed", "stopped"]);
export type GoalPartState = z.infer<typeof GoalPartState>;

const Named = z.object({ id: z.string().uuid(), name: z.string() });

/** One project's part of a shared goal, as its line on the card. */
export const GoalPart = z.object({
  id: z.string().uuid(),
  project: Named,
  title: z.string(),
  words: z.string(),
  state: GoalPartState,
  /** Something in it waits on the person. */
  needsYou: z.boolean(),
  /** The projects it waits for, while it does. */
  waitsFor: z.array(z.string()),
  /** What it came to, or why it didn't. */
  result: z.string().nullable(),
  /** The chat or thread it's done in, once there is one. */
  chatId: z.string().uuid().nullable(),
});
export type GoalPart = z.infer<typeof GoalPart>;

/** A goal several projects share, led by one (agent roles canvas, "A goal that spans projects"). */
export const Goal = z.object({ id: z.string().uuid(), sessionId: z.string().uuid(), lead: Named, title: z.string(), state: GoalState, parts: z.array(GoalPart) });
export type Goal = z.infer<typeof Goal>;
export const GoalsResponse = z.object({ goals: z.array(Goal) });
export const GoalResponse = z.object({ goal: Goal });
