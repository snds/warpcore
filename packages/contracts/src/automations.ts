import { z } from "zod";

/**
 * Automations (TH.6): a saved instruction plus a schedule. Each run leaves a record. Reminders run with no agent:
 * a run is a notice on Home. Check-ins, scheduled tasks and watches are kinds the contract already names, but the
 * server refuses them until their runners land (TH-start.md, Automations).
 */
export const AutomationKind = z.enum(["reminder", "checkin", "task", "watch"]);
export type AutomationKind = z.infer<typeof AutomationKind>;

/** The kinds the server can run today. */
export const RUNNABLE_KINDS: readonly AutomationKind[] = ["reminder", "checkin", "task"];

/** Kinds that spend money or change a repo: their first run waits for the person's OK. */
export const NEEDS_APPROVAL: readonly AutomationKind[] = ["task", "watch"];

/** "HH:MM", 24-hour, local to the schedule's time zone. */
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00.");

/** An IANA time zone the server's own Intl knows, like "America/Los_Angeles". */
const TimeZone = z
  .string()
  .min(1)
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone.");

/**
 * When it runs. `once` is one moment. The repeats run at `time` in `timeZone`: every day, on weekdays (Monday to
 * Friday), every week on `weekday` (0 is Sunday), or every month on `day` (a short month uses its last day).
 */
export const Schedule = z.discriminatedUnion("repeat", [
  z.object({ repeat: z.literal("once"), at: z.string().datetime({ offset: true }) }),
  z.object({ repeat: z.literal("daily"), time: ClockTime, timeZone: TimeZone }),
  z.object({ repeat: z.literal("weekdays"), time: ClockTime, timeZone: TimeZone }),
  z.object({ repeat: z.literal("weekly"), weekday: z.number().int().min(0).max(6), time: ClockTime, timeZone: TimeZone }),
  z.object({ repeat: z.literal("monthly"), day: z.number().int().min(1).max(31), time: ClockTime, timeZone: TimeZone }),
]);
export type Schedule = z.infer<typeof Schedule>;

const Words = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !v.includes("\u0000"), "contains a NUL character");

/**
 * What a run did. `reminded`: a reminder fired. `asked`: a check-in asked in a chat. `started`: a scheduled task started.
 * `needs_approval`: it waits for the person's OK before its first run. `failed`: it couldn't run; `message` says why.
 * `skipped`: a repeating one missed its time by over an hour, or its last task is still going, so this run didn't
 * happen; it's kept in its history, already seen (pi-desktop's no-backlog, no-overlap rules).
 */
export const RunOutcome = z.enum(["reminded", "asked", "started", "needs_approval", "failed", "skipped"]);
export type RunOutcome = z.infer<typeof RunOutcome>;

export const Automation = z.object({
  id: z.string().uuid(),
  kind: AutomationKind,
  /** The one line people read in the list, like "Re-sign the Linear app". */
  title: z.string(),
  /** The instruction: what to remind, what to ask, what to do or what to check. */
  instructions: z.string(),
  projectId: z.string().uuid().nullable(),
  schedule: Schedule,
  enabled: z.boolean(),
  /** For a scheduled task: the repo it works in, if any, and what one run may spend. */
  repo: z.string().nullable(),
  spendCapUsd: z.number().nullable(),
  /** For scheduled work a factory of its project makes, in place of one agent in a repo. */
  factoryId: z.string().uuid().nullable().default(null),
  /** Whether the person has said yes to runs that spend money or change a repo. Changing what it does asks again. */
  approved: z.boolean(),
  /** Null once a one-time automation has run, or while it's paused. */
  nextRunAt: z.string().datetime().nullable(),
  lastRunAt: z.string().datetime().nullable(),
  lastOutcome: RunOutcome.nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Automation = z.infer<typeof Automation>;

export const AutomationRun = z.object({
  id: z.string().uuid(),
  automationId: z.string().uuid(),
  kind: AutomationKind,
  title: z.string(),
  outcome: RunOutcome,
  /** The words a person sees: the reminder itself, or why a run failed. */
  message: z.string(),
  at: z.string().datetime(),
  /** The chat a check-in asked in, or a task ran from, to open it. Null for a reminder. */
  sessionId: z.string().uuid().nullable(),
  /** The task a scheduled task's run started. */
  taskId: z.string().uuid().nullable(),
  /** Set once the person has seen it, so Home stops listing it under "Needs you". */
  seenAt: z.string().datetime().nullable(),
});
export type AutomationRun = z.infer<typeof AutomationRun>;

/** POST /api/automations */
export const CreateAutomationRequest = z.object({
  kind: AutomationKind,
  title: Words(200),
  instructions: Words(10_000).optional(),
  projectId: z.string().uuid().nullable().optional(),
  schedule: Schedule,
  enabled: z.boolean().default(true),
  /** A scheduled task's https repo. Without one, it starts in an empty folder. */
  repo: z.string().trim().url().max(2048).nullable().optional(),
  spendCapUsd: z.number().min(0).max(10).nullable().optional(),
  factoryId: z.string().uuid().nullable().optional(),
});
export type CreateAutomationRequest = z.infer<typeof CreateAutomationRequest>;

/** PATCH /api/automations/:id. Only what's sent changes. */
export const UpdateAutomationRequest = z
  .object({
    title: Words(200).optional(),
    instructions: Words(10_000).optional(),
    projectId: z.string().uuid().nullable().optional(),
    schedule: Schedule.optional(),
    enabled: z.boolean().optional(),
    repo: z.string().trim().url().max(2048).nullable().optional(),
    spendCapUsd: z.number().min(0).max(10).nullable().optional(),
    factoryId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nothing to change");
export type UpdateAutomationRequest = z.infer<typeof UpdateAutomationRequest>;

/** GET /api/automations */
export const AutomationsResponse = z.object({ automations: z.array(Automation) });
export type AutomationsResponse = z.infer<typeof AutomationsResponse>;

/** GET, POST and PATCH /api/automations/:id */
export const AutomationResponse = z.object({ automation: Automation });
export type AutomationResponse = z.infer<typeof AutomationResponse>;

/** GET /api/automations/runs, newest first. `?unseen=true` lists only runs not yet seen. */
export const AutomationRunsResponse = z.object({ runs: z.array(AutomationRun) });
export type AutomationRunsResponse = z.infer<typeof AutomationRunsResponse>;

/** POST /api/automations/:id/run */
export const AutomationRunResponse = z.object({ run: AutomationRun, automation: Automation });
export type AutomationRunResponse = z.infer<typeof AutomationRunResponse>;
