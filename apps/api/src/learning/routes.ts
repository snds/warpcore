import { type Context, Hono } from "hono";
import type { ApiError, Identity } from "@warpcore/contracts";
import type { LessonsResponse } from "@warpcore/contracts/this-computer";
import type { AccessVariables } from "../access";
import type { Lessons } from "./lessons";

/** /api/lessons: what Warpcore keeps from the person's corrections. Lessons about sources are for owners, as sources are. */
export function lessonRoutes(lessons: Lessons, isOwner: (identity: Identity) => boolean, forgot: (id: string) => Promise<void> = async () => {}) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const seen = async (identity: Identity) => (await lessons.list(identity.sub)).filter((it) => it.about === "names" || isOwner(identity));
  const all = async (c: Context<{ Variables: AccessVariables }>) => c.json<LessonsResponse>({ lessons: await seen(c.get("identity")) });
  app.get("/", all);
  app.delete("/:id", async (c) => {
    const identity = c.get("identity");
    const id = c.req.param("id");
    if (!(await seen(identity)).some((it) => it.id === id)) return c.json<ApiError>({ error: { code: "not_found", message: "Not found." } }, 404);
    await lessons.forget(identity.sub, id);
    await forgot(id);
    return all(c);
  });
  return app;
}
