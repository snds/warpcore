import { z } from "zod";
import { BranchStanding } from "./this-computer";

/** A pull request that work here opened, and where it stands on GitHub now. */
export const WorkPull = z.object({
  taskId: z.string().uuid(),
  sessionId: z.string().uuid().nullable(),
  projectId: z.string().uuid(),
  number: z.number().int(),
  url: z.string().url(),
  state: BranchStanding.extract(["conflict", "failed", "ready", "checks", "open", "draft", "merged", "closed"]),
  /** Its checks passed and nothing's wrong with it, but the repo won't merge it until someone approves it. */
  waits: z.boolean().default(false),
  /** When it merged or closed. */
  endedAt: z.string().nullable(),
});
export type WorkPull = z.infer<typeof WorkPull>;

/** GET /api/pulls: the ones still open, and those that ended lately. Empty when GitHub can't be asked. */
export const WorkPulls = z.object({ pulls: z.array(WorkPull) });
export type WorkPulls = z.infer<typeof WorkPulls>;

/**
 * GET /api/tasks/:id/pull: the pull request that work opened, as its reviewer needs it. `protected` holds the files the
 * repo's CODEOWNERS gives an owner, under the heading that file lists them by; `ordinary` counts the rest.
 */
export const PullReview = z.object({
  number: z.number().int(),
  title: z.string(),
  url: z.string().url(),
  repo: z.string(),
  state: z.enum(["open", "merged", "closed"]),
  /** An owner still has to approve it as it is now. */
  waits: z.boolean(),
  /** It was opened with an owner's own account, and GitHub lets nobody approve their own. */
  own: z.boolean(),
  /** What changed since an owner last approved it, on GitHub. Null when nothing did, or nobody has. */
  changedSince: z.string().url().nullable(),
  protected: z.array(z.object({ group: z.string(), files: z.array(z.object({ path: z.string(), url: z.string().url(), additions: z.number().int(), deletions: z.number().int() })) })),
  ordinary: z.number().int(),
  checks: z.object({ state: z.enum(["passed", "running", "failed", "none"]), count: z.number().int() }),
});
export type PullReview = z.infer<typeof PullReview>;
