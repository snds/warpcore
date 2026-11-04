import { z } from "zod";

/** GET /api/health — liveness only; says nothing about the caller. */
export const HealthResponse = z.object({
  status: z.literal("ok"),
  service: z.literal("warpcore-api"),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/**
 * The viewer, as Cloudflare Access proved them. The API builds this from a verified
 * Access token, never from anything the browser sends on its own.
 */
export const Identity = z.object({
  email: z.string().email(),
  /** Access's stable subject id for this person. */
  sub: z.string().min(1),
});
export type Identity = z.infer<typeof Identity>;

/** GET /api/me */
export const MeResponse = z.object({ identity: Identity });
export type MeResponse = z.infer<typeof MeResponse>;

/** Every error the API returns has this shape, so the app can show one kind of message. */
export const ApiError = z.object({
  error: z.object({
    code: z.enum(["unauthenticated", "forbidden", "not_found", "invalid_request", "internal"]),
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** Postgres can't store a NUL character in text, so it never gets that far. */
const storableText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => !v.includes("\u0000"), "contains a NUL character");

export const Partition = z.enum(["personal", "work"]);
export type Partition = z.infer<typeof Partition>;

/** A conversation. `lastSeq` is the number of its newest message. */
export const Session = z.object({
  id: z.string().uuid(),
  title: z.string().nullable(),
  projectTag: z.string().nullable(),
  partition: Partition,
  lastSeq: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Session = z.infer<typeof Session>;

/** POST /api/sessions. A session's partition is set here and never changes. */
export const CreateSessionRequest = z.object({
  title: storableText(200).optional(),
  projectTag: storableText(100).optional(),
  partition: Partition.default("personal"),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

export const ToolCall = z.object({
  id: z.string(),
  name: z.string(),
  /** The model's arguments as it wrote them, which isn't always valid JSON. */
  arguments: z.string(),
});
export type ToolCall = z.infer<typeof ToolCall>;

/** One turn. The alias is what was asked for; the model is what answered. */
export const Message = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  /** 1, 2, 3… within the session. */
  seq: z.number().int().positive(),
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string(),
  toolCalls: z.array(ToolCall).nullable(),
  toolCallId: z.string().nullable(),
  alias: z.string().nullable(),
  model: z.string().nullable(),
  routing: z.string().nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  /** Decimal text, so a cost never picks up floating-point error. */
  costUsd: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .nullable(),
  createdAt: z.string().datetime(),
});
export type Message = z.infer<typeof Message>;

/** POST /api/sessions/:id/messages. A person's turn: everything else about it is the server's to record. */
export const SendMessageRequest = z.object({
  content: storableText(200_000),
  alias: storableText(100).optional(),
});
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;

/** GET /api/sessions/:id/messages */
export const MessagesQuery = z.object({
  /** The last `seq` the device saw. */
  after: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type MessagesQuery = z.infer<typeof MessagesQuery>;
