import { z } from "zod";
import { BRAIN_READ_CALLS, BRAIN_WIRE, BRAIN_WIRE_VERSION, BrainAbout, BrainWireError, type BrainWireCall } from "./brain-wire";

/**
 * The brain calls (D20) as an OpenAPI document (landscape review pick 8), generated from the same zod schemas Warpcore
 * checks every answer against, so the document can't drift from what Warpcore accepts. It is written to
 * docs/brain/openapi.json, and a test fails when that file and this disagree. Anyone building "your own" brain can
 * generate a server stub or a client from it, in any language.
 *
 * OpenAPI 3.1, whose schemas are JSON Schema 2020-12, the dialect zod writes.
 */

const SUMMARY: Record<BrainWireCall, string> = {
  context: "Notes that answer a question, as citations with their lines",
  notes: "Every note in the person's (or the project's) brain",
  nameItem: "The stable id for a note at a path",
  resolve: "The note an id names, or null once it's gone",
  links: "The [[links]] in a note, and the notes each one fits (needed only with `links: true`)",
  backlinks: "The notes that link to a note (needed only with `links: true`)",
  suggest: "Notes to link to, by name, alias or path (needed only with `links: true`)",
  propose: "Propose a change to a note, for the person to accept",
  rename: "Propose moving a note, with every link to it (needed only with `rename: true`)",
  proposals: "The proposals waiting for the person",
  apply: "Accept a proposal: the note as it now is",
  undo: "Take an accepted proposal back",
};

/** A schema as JSON Schema, without its `$schema` line: the document's `jsonSchemaDialect` says it once. */
const schema = (s: z.ZodType, io: "input" | "output") => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(s, { target: "draft-2020-12", io, unrepresentable: "any" }) as Record<string, unknown>;
  return rest;
};

const json = (s: Record<string, unknown>) => ({ "application/json": { schema: s } });

export function brainOpenApi() {
  const refusal = { description: "Refused. Any other status, a timeout, or a body that doesn't match counts as the service being unavailable.", content: json({ $ref: "#/components/schemas/BrainWireError" }) };
  const paths: Record<string, unknown> = {
    "/v1/about": {
      get: {
        operationId: "about",
        summary: "What the service is, and whether it takes changes",
        responses: { "200": { description: "About this brain", content: json({ $ref: "#/components/schemas/BrainAbout" }) } },
      },
    },
  };
  for (const [call, shape] of Object.entries(BRAIN_WIRE) as [BrainWireCall, (typeof BRAIN_WIRE)[BrainWireCall]][]) {
    const readOnly = (BRAIN_READ_CALLS as readonly string[]).includes(call);
    paths[`/v1/${call}`] = {
      post: {
        operationId: call,
        summary: SUMMARY[call],
        ...(readOnly ? {} : { description: "A read-only brain (`writes: false`) answers 409 with code `read_only`." }),
        requestBody: { required: true, content: json(schema(shape.request, "input")) },
        responses: { "200": { description: "The answer", content: json(schema(shape.response, "output")) }, "4XX": refusal },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Warpcore brain calls",
      version: String(BRAIN_WIRE_VERSION),
      description: "What a brain service answers for Warpcore (D20). Warpcore's server is the only caller. Every call carries `Authorization: Bearer <token>`. Prose guide: docs/brain/your-own.md.",
    },
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    servers: [{ url: "{base}", variables: { base: { default: "https://brain.example.com", description: "WARPCORE_OWN_BRAIN_URL" } } }],
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas: { BrainAbout: schema(BrainAbout, "output"), BrainWireError: schema(BrainWireError, "output") },
    },
  };
}
