import { z } from "zod";
import { BrainItemId } from "./citation";
import { BrainBacklink, BrainLink, BrainNote, BrainProposal, BrainSuggestion, ContextAnswer } from "./brain";

/**
 * "Your own" brain over the wire (T2.5, D20): someone's own workspace system answers the `BrainProvider` calls
 * as a small web service. Warpcore's server is the only caller. Each call is `POST <base>/v1/<call>` with a JSON body
 * and `Authorization: Bearer <token>`; `GET <base>/v1/about` says what the service is and whether it takes changes.
 *
 * Everything a service sends back is checked against these schemas before Warpcore uses it, so a service that
 * answers oddly is refused, never trusted. The shape is documented for people in docs/brain/your-own.md.
 */

export const BRAIN_WIRE_VERSION = 1;

/** `GET /v1/about`. `writes: false` is a read-only brain: Warpcore hides Accept and Undo, and never proposes. */
export const BrainAbout = z.object({
  name: z.string().min(1).max(80),
  version: z.literal(BRAIN_WIRE_VERSION),
  writes: z.boolean(),
  /** It answers `links`, `backlinks` and `suggest`. Left out or false, Warpcore works them out from `notes`. */
  links: z.boolean().optional(),
  /** It answers `rename`. Left out or false, Warpcore never offers to rename a note. */
  rename: z.boolean().optional(),
});
export type BrainAbout = z.infer<typeof BrainAbout>;

/**
 * Sent with every call: whose brain this is, as an opaque id (a hash, never an email), and the project's folder name
 * beside its id when there is one, so a service can lay projects out as folders the way Warpcore does (D17).
 */
const Scope = { person: z.string().min(1).max(64) };
const Project = { projectId: z.string().nullable(), projectFolder: z.string().nullable().optional() };

/** Each call's request body and its answer. Every answer's body is JSON. */
export const BRAIN_WIRE = {
  context: {
    request: z.object({ ...Scope, ...Project, question: z.string(), items: z.array(BrainItemId).optional(), limit: z.number().int().positive().optional() }),
    response: ContextAnswer,
  },
  notes: { request: z.object({ ...Scope, ...Project }), response: z.object({ notes: z.array(BrainNote) }) },
  nameItem: { request: z.object({ ...Scope, ...Project, path: z.string() }), response: z.object({ itemId: BrainItemId }) },
  resolve: { request: z.object({ ...Scope, itemId: BrainItemId }), response: z.object({ note: BrainNote.nullable() }) },
  links: { request: z.object({ ...Scope, itemId: BrainItemId }), response: z.object({ links: z.array(BrainLink) }) },
  backlinks: { request: z.object({ ...Scope, itemId: BrainItemId }), response: z.object({ backlinks: z.array(BrainBacklink) }) },
  suggest: { request: z.object({ ...Scope, ...Project, prefix: z.string() }), response: z.object({ suggestions: z.array(BrainSuggestion) }) },
  propose: { request: z.object({ ...Scope, ...Project, path: z.string(), after: z.string() }), response: z.object({ proposal: BrainProposal }) },
  rename: { request: z.object({ ...Scope, itemId: BrainItemId, path: z.string() }), response: z.object({ proposal: BrainProposal }) },
  proposals: { request: z.object({ ...Scope, ...Project }), response: z.object({ proposals: z.array(BrainProposal) }) },
  apply: { request: z.object({ ...Scope, proposalId: z.string() }), response: z.object({ note: BrainNote }) },
  undo: { request: z.object({ ...Scope, proposalId: z.string() }), response: z.object({ note: BrainNote.nullable() }) },
} as const;
export type BrainWireCall = keyof typeof BRAIN_WIRE;

/** The calls a read-only brain answers. The others answer 409 `read_only`. */
export const BRAIN_READ_CALLS = ["context", "notes", "nameItem", "resolve", "links", "backlinks", "suggest"] as const satisfies readonly BrainWireCall[];

/**
 * A refusal: a 4xx status with this body. The codes are `BrainError`'s; anything else counts as the service being
 * unavailable. A 5xx, a timeout or a body that doesn't match is "unavailable" too.
 */
export const BrainWireError = z.object({
  error: z.object({ code: z.enum(["not_found", "bad_path", "not_waiting", "changed", "taken", "read_only"]) }),
});
