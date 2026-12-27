import { Hono, type Context } from "hono";
import { z } from "zod";
import { type ApiError, type Identity, SkillChangeRequest, type SkillChangeResponse, type SkillSourcesResponse } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import { addSkill, listSkills, removeSkill, settle, type SourcesEngine } from "./engine";

/**
 * /api/skill-sources: the workspace's adopted skills and changes to them, through the sources engine
 * (`engine.ts`). The workspace is the server owner's, so only owners reach it. Every change answers a proposal
 * that writes nothing; apply and undo are the person's yes and their take-back, from the ask card.
 */
const ProposalId = z.string().regex(/^[A-Za-z0-9._-]{1,120}$/);
const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "Not found." } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
/** The engine's own words: they say what to do (connect the source again, open the gate again). */
const refused = (c: Context, error: unknown) => c.json<ApiError>({ error: { code: "conflict", message: error instanceof Error ? error.message : "The sources engine refused that." } }, 409);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

export function skillSourceRoutes(engine: SourcesEngine | null, isOwner: (identity: Identity) => boolean) {
  const app = new Hono<{ Variables: AccessVariables }>();
  app.use("*", async (c, next) => (isOwner(c.get("identity")) ? next() : notFound(c)));

  app.get("/", async (c) => {
    if (!engine) return c.json<SkillSourcesResponse>({ engine: null, sources: [], items: [] });
    try {
      return c.json<SkillSourcesResponse>(await listSkills(engine));
    } catch (error) {
      return refused(c, error);
    }
  });

  const change = (step: (e: SourcesEngine, ask: SkillChangeRequest) => Promise<SkillChangeResponse>) => async (c: Context) => {
    if (!engine) return notFound(c);
    const body = SkillChangeRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "Name the source and the item.");
    try {
      return c.json<SkillChangeResponse>(await step(engine, body.data));
    } catch (error) {
      return refused(c, error);
    }
  };
  app.post("/add", change(addSkill));
  app.post("/remove", change(removeSkill));

  for (const step of ["apply", "undo"] as const) {
    app.post(`/proposals/:id/${step}`, async (c) => {
      if (!engine) return notFound(c);
      const id = ProposalId.safeParse(c.req.param("id"));
      if (!id.success) return notFound(c);
      try {
        return c.json<SkillChangeResponse>(await settle(engine, id.data, step));
      } catch (error) {
        return refused(c, error);
      }
    });
  }
  return app;
}
