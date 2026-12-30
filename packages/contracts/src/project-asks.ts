import { z } from "zod";
import { Question } from "./question-shape";

// What projects ask of each other for a goal they share.
export * from "./goals";
// And the steps a project repeats.
export * from "./factories";

/** How something one project asked of another stands. The last five are ends. */
export const ProjectAskState = z.enum(["draft", "sent", "working", "needs_you", "answered", "cant", "no_answer", "declined", "taken_back"]);
export type ProjectAskState = z.infer<typeof ProjectAskState>;
export const OPEN_ASK_STATES = ["draft", "sent", "working", "needs_you"] as const satisfies readonly ProjectAskState[];
export const isAskOpen = (state: ProjectAskState) => (OPEN_ASK_STATES as readonly string[]).includes(state);

const Named = z.object({ id: z.string().uuid(), name: z.string() });

/** Something a chat asked of another project, as its card draws it (coordination canvas, "States"). */
export const ProjectAsk = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  to: Named,
  words: z.string(),
  state: ProjectAskState,
  /** What came back, or why nothing did. */
  answer: z.string().nullable(),
  /** The other project's chat, once it was sent there. */
  chatId: z.string().uuid().nullable(),
  /** What the other project needs to know from the person to go on, and the chat that asks it. */
  question: Question.extend({ callId: z.string(), sessionId: z.string().uuid() }).nullable(),
  /** The projects it asked in turn to answer this. */
  via: z.array(z.string()),
  updatedAt: z.string(),
});
export type ProjectAsk = z.infer<typeof ProjectAsk>;
export const ProjectAsksResponse = z.object({ asks: z.array(ProjectAsk) });
export const ProjectAskResponse = z.object({ ask: ProjectAsk });

/** POST /api/project-asks/:id/allow. `always` lets the two projects ask each other without asking the person. */
export const AllowAskRequest = z.object({ always: z.boolean().optional(), words: z.string().trim().min(1).max(20_000).optional() }).strict();
export type AllowAskRequest = z.infer<typeof AllowAskRequest>;

/** Whether two projects may ask each other. It holds for both directions. */
export const AskEachOther = z.enum(["always", "ask", "never"]);
export type AskEachOther = z.infer<typeof AskEachOther>;

/** GET /api/projects/:id/links: every project this one can work with, and what each may do. */
export const ProjectLink = z.object({
  project: Named,
  asks: AskEachOther,
  /** Its chats may read this project's notes. */
  reads: z.boolean(),
});
export type ProjectLink = z.infer<typeof ProjectLink>;
export const ProjectLinksResponse = z.object({ links: z.array(ProjectLink) });
/** PUT /api/projects/:id/links/:other. */
export const ChangeLinkRequest = z.object({ asks: AskEachOther.optional(), reads: z.boolean().optional() }).strict();
export type ChangeLinkRequest = z.infer<typeof ChangeLinkRequest>;

/** An expert the person added, beside the ones Warpcore comes with (experts.ts). Its id goes where theirs do. */
export const OwnExpert = z.object({
  id: z.string().uuid(),
  name: z.string(),
  /** What's its own, in a line: how a project's chat knows when to pick it. */
  covers: z.string(),
  /** How it works, in the person's words. Empty: only what it covers. */
  words: z.string(),
  /** Skills in the person's workspace it was made from, the broadest first. None for one the person wrote. */
  skills: z.array(z.string()).default([]),
  /** Can't be picked any more. Kept, so chats it was in charge of still say its name. */
  removed: z.boolean(),
});
export type OwnExpert = z.infer<typeof OwnExpert>;
export const OwnExpertsResponse = z.object({ experts: z.array(OwnExpert) });
export const OwnExpertResponse = z.object({ expert: OwnExpert });
export const MAX_OWN_EXPERTS = 20;
/** A project's chat adds one. Kept on its message as `{ expert, name }`, once it has. */
export const ADD_EXPERT_TOOL = "add_expert";
/** POST /api/experts, and PUT /api/experts/:id, which also brings back a removed one. */
export const SaveExpertRequest = z.object({ name: z.string().trim().min(1).max(40), covers: z.string().trim().min(1).max(200), words: z.string().trim().max(8_000) }).strict();
export type SaveExpertRequest = z.infer<typeof SaveExpertRequest>;
