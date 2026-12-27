import { z } from "zod";
import { TaskRepo } from "./tasks";

/** A chat's repo, to look through beside the chat. Everything here only reads. */

/** GET /api/sessions/:id/files: every file in its repo, by path. `more`: too many to list, so some are missing. */
export const RepoFiles = z.object({ repo: TaskRepo, files: z.array(z.string()), more: z.boolean() });
export type RepoFiles = z.infer<typeof RepoFiles>;

/**
 * GET /api/sessions/:id/files/text?path= and GET /api/tasks/:id/files/text?path= (as it was when the work started).
 * Null for one that can't be shown: a picture, one that's too large, or one that isn't there.
 */
export const RepoFileText = z.object({ text: z.string().nullable() });
export type RepoFileText = z.infer<typeof RepoFileText>;

/** GET /api/tasks/:id/latest-fix: what changed since the changes before these. Null when that can't be known. */
export const LatestFix = z.object({ diff: z.string().nullable() });
export type LatestFix = z.infer<typeof LatestFix>;
