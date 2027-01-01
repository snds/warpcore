import { Hono, type Context } from "hono";
import type { ApiError, SkillsRepoResponse, SkillsResponse } from "@warpcore/contracts";
import { SaveExpertRequest } from "@warpcore/contracts/project-asks";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { ExpertSkills } from "./expert-skills";
import type { OwnExperts } from "./own-experts";

type C = Context<{ Variables: AccessVariables }>;

/** The experts a person added, and the skills in their workspace. */
export function expertRoutes(experts: OwnExperts, skills: Pick<ExpertSkills, "list" | "repo"> | null) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = (c: C) => c.json<ApiError>({ error: { code: "not_found", message: "There's no such expert." } }, 404);
  const invalid = (c: C, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
  const read = async (c: C) => SaveExpertRequest.safeParse(await c.req.json().catch(() => null)).data ?? null;
  const NEEDS = "It needs a name, and what it's good at.";
  const idIn = (c: C) => z.string().uuid().safeParse(c.req.param("id")).data ?? null;

  app.get("/experts", async (c) => c.json({ experts: await experts.list(c.get("identity").sub) }));
  app.get("/skills", async (c) => c.json<SkillsResponse>({ skills: (await skills?.list(c.get("identity"))) ?? [] }));
  app.get("/skills/repo", async (c) => c.json<SkillsRepoResponse>({ repo: (await skills?.repo(c.get("identity"))) ?? null }));
  app.post("/experts", async (c) => {
    const it = await read(c);
    if (!it) return invalid(c, NEEDS);
    const made = await experts.add(c.get("identity").sub, it);
    return "wrong" in made ? invalid(c, made.wrong) : c.json({ expert: made }, 201);
  });
  app.put("/experts/:id", async (c) => {
    const [id, it] = [idIn(c), await read(c)];
    if (!it) return invalid(c, NEEDS);
    const saved = id && (await experts.save(c.get("identity").sub, id, it));
    if (!saved) return notFound(c);
    return "wrong" in saved ? invalid(c, saved.wrong) : c.json({ expert: saved });
  });
  app.post("/experts/:id/remove", async (c) => {
    const id = idIn(c);
    const gone = id && (await experts.remove(c.get("identity").sub, id));
    return gone ? c.json({ expert: gone }) : notFound(c);
  });
  return app;
}
