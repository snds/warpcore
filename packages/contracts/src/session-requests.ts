import { z } from "zod";
import { EXPERTS } from "./experts";
import { storableText } from "./index";
import { TaskRepo } from "./tasks";

/** What only the API checks. On its own, so the web app doesn't download it. */

/** PATCH /api/sessions/:id. Partition isn't here, because it never changes. */
export const UpdateSessionRequest = z
  .object({
    title: storableText(200).optional(),
    projectTag: storableText(100).nullable().optional(),
    /** Moves the conversation into a project, or out of every project with null (D17). Its tasks and docs follow. */
    projectId: z.string().uuid().nullable().optional(),
    /** Null takes the repo off the chat, so its messages get a model's reply again. */
    repo: TaskRepo.nullable().optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    /** The budget this chat uses. Null: the first that covers it. */
    budgetId: z.string().uuid().nullable().optional(),
    /** Who's in charge from here on. One of Warpcore's own, or one the person added. Null: nobody in particular. */
    expert: z.union([z.enum(EXPERTS.map((it) => it.id)), z.string().uuid()]).nullable().optional(),
    /** Leaves an integration out of this chat, or takes it back in. */
    integration: z.object({ id: z.string().min(1).max(64), out: z.boolean() }).strict().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nothing to change");
export type UpdateSessionRequest = z.infer<typeof UpdateSessionRequest>;

/** POST /api/sessions/:id/replies. Answers the session's newest message. */
export const StartReplyRequest = z.object({
  alias: storableText(100),
  /** Continue: pick up a reply that was cut off, keeping what it had written, instead of answering again. */
  resume: z.boolean().optional(),
  /** Go on with this budget, for this reply only: what the person picked when theirs stopped. */
  budgetId: z.string().uuid().optional(),
});
export type StartReplyRequest = z.infer<typeof StartReplyRequest>;

/** GET /api/sessions */
export const SessionsQuery = z.object({
  archived: z.enum(["true", "false"]).optional(),
});

/** GET /api/sessions/search */
export const SearchQuery = z.object({
  q: storableText(200),
});

/** pi-desktop's rewrite-my-prompt. */
export const RewriteRequest = z.object({ draft: z.string().trim().min(1).max(8_000), alias: z.string().min(1).max(100) }).strict();
export type RewriteRequest = z.infer<typeof RewriteRequest>;
