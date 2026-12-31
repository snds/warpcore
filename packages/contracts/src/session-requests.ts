import { z } from "zod";
import { AddedKind } from "./chat-integration";
import { EXPERTS } from "./experts";
import { LineNote, storableText } from "./index";
import { TaskRepo } from "./tasks";

/** What only the API checks, and comments. On its own, so the web app doesn't download it to start. */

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
    /** Puts a tool or skill in this chat, or takes it out again. */
    add: z.object({ kind: AddedKind, id: z.string().min(1).max(2048), name: storableText(200) }).strict().optional(),
    takeOut: z.object({ kind: AddedKind, id: z.string().min(1).max(2048) }).strict().optional(),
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

/**
 * Comments a person leaves on what a chat makes. One stays a note only they see until it's sent, and then it's a
 * message in the chat too. What it's on is a kind of place, so design mode's can join: a layer, a spot, some words.
 */
export const CommentPlace = z.discriminatedUnion("kind", [LineNote.extend({ kind: z.literal("line") })]);
export type CommentPlace = z.infer<typeof CommentPlace>;

const Body = storableText(20_000).refine((it) => it.trim() !== "", "needs words");

export const Comment = z.object({
  id: z.string().uuid(),
  place: CommentPlace,
  body: z.string(),
  /** The message that sent it. Null: a note. */
  messageId: z.string().uuid().nullable(),
  resolved: z.boolean(),
  createdAt: z.string().datetime(),
});
export type Comment = z.infer<typeof Comment>;
export const CommentsResponse = z.object({ comments: z.array(Comment) });

/** POST /api/sessions/:id/comments: a note. */
export const NewNote = z.object({ place: CommentPlace, body: Body }).strict();
export type NewNote = z.infer<typeof NewNote>;
/** PATCH /api/sessions/:id/comments/:comment. Only a note's words can change. */
export const CommentChange = z.object({ body: Body.optional(), resolved: z.boolean().optional() }).strict();
export type CommentChange = z.infer<typeof CommentChange>;

/** Several notes as one message, each with its place. The line's own words are a file's, so they stay on one line, in code. */
export const notesAsMessage = (notes: readonly Pick<Comment, "place" | "body">[]): string =>
  notes.map(({ place, body }) => `${place.path}, line ${place.line}${place.side === "old" ? " (taken out)" : ""}: \`${place.code.trim().replace(/[`\r\n]+/g, " ").slice(0, 200)}\`\n${body.trim()}`).join("\n\n");
