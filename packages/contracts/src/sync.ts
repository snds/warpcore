import { z } from "zod";
import { Answered, MessageSource, LineNote, Partition, ProviderPlan, SessionKind, ThreadLink, ToolCall } from "./index";
import { AgentUsage } from "./usage";

/** How the desktop app and the person's server keep the same chats. Kept apart so the web app never downloads it. */

const noNul = (v: string) => !v.includes("\u0000");
const When = z.string().datetime();
const App = z.enum(["claude", "claude-code", "codex"]);

/** A chat as the other side needs to know it, without its messages. `updatedAt` moves only when something is said or taken back. */
export const ChatHead = z.object({
  id: z.string().uuid(),
  title: z.string().max(1_000).refine(noNul).nullable(),
  namedBy: z.enum(["person", "auto"]).nullable(),
  kind: SessionKind,
  /** A project of the side that says it. */
  projectId: z.string().uuid().nullable(),
  partition: Partition,
  lastSeq: z.number().int().nonnegative(),
  createdAt: When,
  updatedAt: When,
  pinned: z.boolean(),
  archived: z.boolean(),
  imported: z.object({ source: App, sourceId: z.string().max(200).nullable(), url: z.string().max(2_000).nullable(), brief: z.string().refine(noNul).nullable() }).nullable(),
});
export type ChatHead = z.infer<typeof ChatHead>;

/** A message with everything both sides keep of it. */
export const ChatMessage = z.object({
  id: z.string().uuid(),
  seq: z.number().int().positive(),
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string().refine(noNul),
  status: z.enum(["complete", "interrupted", "cancelled"]),
  toolCalls: z.array(ToolCall).nullable(),
  toolCallId: z.string().nullable(),
  alias: z.string().nullable(),
  model: z.string().nullable(),
  routing: z.string().nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  costUsd: z.string().regex(/^\d+(\.\d+)?$/).nullable(),
  sources: z.array(MessageSource).nullable(),
  replyToId: z.string().uuid().nullable(),
  replyExcerpt: z.string().nullable(),
  suggestions: z.array(z.string()).nullable(),
  // One side may be older than this.
  about: LineNote.nullable().default(null),
  threads: z.array(ThreadLink).nullable().default(null),
  answered: Answered.nullable().default(null),
  importedFrom: App.nullable(),
  createdAt: When,
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** GET /api/sync/chats: every chat, with none left out, so one that's missing was deleted. `busy`: a reply is being written. */
export const ChatHeadsResponse = z.object({ chats: z.array(ChatHead.extend({ busy: z.boolean() })) });
export type ChatHeadsResponse = z.infer<typeof ChatHeadsResponse>;

/** GET /api/sync/chats/:id/marks: which message is where, to find how far two sides agree. */
export const ChatMarksResponse = z.object({ marks: z.array(z.object({ id: z.string().uuid(), seq: z.number().int().positive() })) });

/** GET /api/sync/chats/:id/messages?after=: the next ones, up to about 2 MB. `more`: ask again after the last. */
export const ChatMessagesResponse = z.object({ messages: z.array(ChatMessage), more: z.boolean() });

/**
 * PUT /api/sync/chats/:id: this chat, with these messages in place of all it has after `after`. A long one comes in
 * pieces, and only the last (`more` false) counts as said. `expect` is when the chat last changed as the sender saw
 * it, or null for one that's new there: anything else is a conflict, and nothing is written.
 */
export const PutChatRequest = z
  .object({ chat: ChatHead, after: z.number().int().nonnegative(), messages: z.array(ChatMessage).max(2_000), more: z.boolean(), expect: When.nullable() })
  .strict()
  .refine((v) => v.messages.every((it, i) => it.seq > (v.messages[i - 1]?.seq ?? v.after) && it.seq <= v.chat.lastSeq), "messages go in order");
export type PutChatRequest = z.infer<typeof PutChatRequest>;

/** One provider connected on a server, and what's left on it. */
export const ServerAgent = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  label: z.string().max(80),
  plan: ProviderPlan,
  /** It may train on what it reads. */
  trains: z.boolean(),
  aliases: z.array(z.object({ alias: z.string().max(60), model: z.string().max(200) })).max(40),
  usageUrl: z.url().nullable(),
  ...AgentUsage.pick({ left: true, limits: true, extra: true, credits: true }).shape,
});
export type ServerAgent = z.infer<typeof ServerAgent>;

/** The agents connected on a server, as the person's desktop app may ask them. */
export const ServerAgents = z.object({
  /** Each on its own. Missing from a server that can only be asked by job. */
  agents: z.array(ServerAgent).max(60).optional(),
  // The rest is for a desktop app from before `agents`, which shows them as one.
  /** Who's connected there, by name. */
  names: z.array(z.string().max(80)).max(60),
  /** One of them may train on what it reads. */
  trains: z.boolean(),
  aliases: z.array(z.object({ alias: z.string().max(60), model: z.string().max(200) })).max(40),
});
export type ServerAgents = z.infer<typeof ServerAgents>;

const Call = z.object({ id: z.string().max(200), name: z.string().max(200), arguments: z.string() });
/** One prompt for the server's agents. Nothing of it is kept there but the count of what it used. */
export const AskServerAgent = z
  .object({
    alias: z.string().max(60),
    /** The one to ask. Missing: the server picks. */
    agent: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
    messages: z
      .array(
        z.discriminatedUnion("role", [
          z.object({ role: z.enum(["system", "user"]), content: z.string() }),
          z.object({ role: z.literal("assistant"), content: z.string(), toolCalls: z.array(Call).optional() }),
          z.object({ role: z.literal("tool"), toolCallId: z.string().max(200), content: z.string() }),
        ]),
      )
      .min(1)
      .max(5_000),
    thinking: z.literal(false).optional(),
    tools: z.array(z.object({ name: z.string().max(200), description: z.string(), parameters: z.record(z.string(), z.unknown()) })).max(200).optional(),
  })
  .strict();
export type AskServerAgent = z.infer<typeof AskServerAgent>;

/** The answer, a line at a time: who answers, then what they say, then the end or what went wrong. */
export const ServerAgentPiece = z.union([
  z.object({ model: z.string(), routing: z.enum(["primary", "fallback"]) }),
  z.object({ text: z.string() }),
  z.object({ usage: z.object({ inputTokens: z.number().nullable(), outputTokens: z.number().nullable(), costUsd: z.number().nullable(), estimatedUsd: z.number().optional() }) }),
  z.object({ toolCalls: z.array(Call) }),
  z.object({ done: z.literal(true) }),
  z.object({ failed: z.enum(["budget_exceeded", "gateway_error", "unreachable", "offline"]) }),
]);
export type ServerAgentPiece = z.infer<typeof ServerAgentPiece>;

/**
 * A person's own choices, kept the same on their devices: how Warpcore looks and behaves, and later how code mode is set
 * up. One flat list, each under a name like `app/theme`, so two devices that changed different things both get their way.
 */
export const Choices = z.record(z.string().min(1).max(300).refine(noNul), z.string().max(200_000).refine(noNul));
export type Choices = z.infer<typeof Choices>;
export const ChoiceDevice = z.object({ id: z.string().min(8).max(64), name: z.string().trim().min(1).max(60), kind: z.enum(["computer", "phone", "tablet"]) });
export type ChoiceDevice = z.infer<typeof ChoiceDevice>;
/**
 * PUT /api/sync/choices: `mine` is what a device has now, and `base` what it was last answered, which says what changed
 * there since. A name it doesn't know stays in both as it was. The answer is what everyone has now.
 */
export const JoinChoicesRequest = z.object({ device: ChoiceDevice, base: Choices, mine: Choices });
export const ChoicesResponse = z.object({ choices: Choices });
/** What one change did, each name with its value before and after. Null: it wasn't there. */
export const ChoiceChange = z.object({ id: z.string(), at: When, device: z.string(), changes: z.record(z.string(), z.tuple([z.string().nullable(), z.string().nullable()])) });
export type ChoiceChange = z.infer<typeof ChoiceChange>;
/** GET /api/sync/choices: the devices, and every change kept, both the latest first. `here`: which one the desktop app's computer is. */
export const ChoicesKept = z.object({ here: z.string().nullable().optional(), devices: z.array(ChoiceDevice.extend({ at: When })), changes: z.array(ChoiceChange) });
export type ChoicesKept = z.infer<typeof ChoicesKept>;
/** POST /api/sync/choices/back: everything as it was right after that change. */
export const ChoicesBackRequest = z.object({ to: z.string().max(64), device: ChoiceDevice });
