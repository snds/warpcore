import { z } from "zod";

/** The tool a project's chat drafts a factory with, kept on its message as `{ factory, name }` for the card. */
export const FACTORY_TOOL = "make_factory";
/** The tool it runs one with, kept as `{ run, name }`: the ids of what it makes, with commas between. */
export const FACTORY_RUN_TOOL = "run_factory";
export const MAX_FACTORY_STEPS = 8;
/** Things one ask can have made. */
export const MAX_FACTORY_THINGS = 8;
/** Who does a step: an expert's id, or the person. */
export const PERSON_STEP = "you";
/** The choice a step of the person's has when nothing else was written for it. */
export const GO_ON = "Go on";

export const FactoryState = z.enum(["draft", "kept", "declined", "replaced", "removed"]);
export type FactoryState = z.infer<typeof FactoryState>;

/** One step as it's shown. What its thread is told in full comes with it. */
export const FactoryStepShown = z.object({ id: z.string(), who: z.string(), title: z.string(), words: z.string() });
export type FactoryStepShown = z.infer<typeof FactoryStepShown>;

/** A project's steps that repeat (agent roles canvas, "Factories: steps that repeat"). */
export const Factory = z.object({ id: z.string().uuid(), projectId: z.string().uuid(), name: z.string(), state: FactoryState, steps: z.array(FactoryStepShown), /** How long one run may work before it stops and waits. Null: no limit. */ limitMinutes: z.number().int().positive().nullable().default(null) });
/** What a person can pick for it. */
export const FACTORY_LIMITS = [30, 60, 120, 240] as const;
export type Factory = z.infer<typeof Factory>;
/** GET /api/projects/:id/factories: the ones it keeps. */
export const FactoriesResponse = z.object({ factories: z.array(Factory) });
/** PUT /api/factories/:id: its name and steps as the person wants them. A step without an `id` is new. Saving one that was removed brings it back. */
export const SaveFactoryRequest = z
  .object({
    name: z.string().trim().min(1).max(80),
    steps: z.array(z.object({ id: z.string().max(100).optional(), who: z.string().max(100), title: z.string().trim().min(1).max(80), words: z.string().trim().max(8_000) }).strict()).min(2).max(MAX_FACTORY_STEPS),
    /** Left out: it stays as it was. */
    limitMinutes: z.number().int().min(1).max(10_000).nullable().optional(),
  })
  .strict();
export type SaveFactoryRequest = z.infer<typeof SaveFactoryRequest>;
export const FactoryResponse = z.object({ factory: Factory });

/** `waiting`: others are being made first. */
export const FactoryRunState = z.enum(["waiting", "working", "done", "stopped"]);
export type FactoryRunState = z.infer<typeof FactoryRunState>;
/** `needs_you`: it's the person's own step. `not_passed`: the Checker sent it back as often as it may. */
export const FactoryStepState = z.enum(["waiting", "working", "needs_you", "done", "failed", "not_passed", "stopped"]);
export type FactoryStepState = z.infer<typeof FactoryStepState>;

export const FactoryRunStep = FactoryStepShown.extend({
  state: FactoryStepState,
  /** Its thread asks the person something, apart from the steps that are the person's own. */
  asks: z.boolean(),
  /** What the person can press on a step of their own. */
  choices: z.array(z.string()),
  /** What it came to, or why it didn't. */
  result: z.string().nullable(),
  threadId: z.string().uuid().nullable(),
});
export type FactoryRunStep = z.infer<typeof FactoryRunStep>;

/** One thing going through a factory. */
export const FactoryRun = z.object({ id: z.string().uuid(), factoryId: z.string().uuid(), sessionId: z.string().uuid(), name: z.string(), subject: z.string(), state: FactoryRunState, /** Stopped because it had worked as long as it may, not by the person. */ atLimit: z.boolean().default(false), steps: z.array(FactoryRunStep) });
export type FactoryRun = z.infer<typeof FactoryRun>;
export const FactoryRunResponse = z.object({ run: FactoryRun });

/** GET /api/sessions/:id/factories: what a project's chat drafted, and what it's running. */
export const ChatFactoriesResponse = z.object({ factories: z.array(Factory), runs: z.array(FactoryRun) });

/** POST /api/factory-runs/:id/steps/:step/answer: one of the step's choices, or the person's own words, which go back to whoever made it. */
export const AnswerStepRequest = z.union([z.object({ choice: z.string().min(1).max(200) }).strict(), z.object({ words: z.string().trim().min(1).max(20_000) }).strict()]);
export type AnswerStepRequest = z.infer<typeof AnswerStepRequest>;
