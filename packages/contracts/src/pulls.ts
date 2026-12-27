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
  /** When it merged or closed. */
  endedAt: z.string().nullable(),
});
export type WorkPull = z.infer<typeof WorkPull>;

/** GET /api/pulls: the ones still open, and those that ended lately. Empty when GitHub can't be asked. */
export const WorkPulls = z.object({ pulls: z.array(WorkPull) });
export type WorkPulls = z.infer<typeof WorkPulls>;
