import { Hono, type Context } from "hono";
import type { ApiError } from "@warpcore/contracts";
import { AllowAskRequest, ChangeLinkRequest, type ProjectAsk } from "@warpcore/contracts/project-asks";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { ProjectAsks } from "./project-asks";

const Id = z.string().uuid();
type C = Context<{ Variables: AccessVariables }>;

/** What a chat asked of other projects, and the person's say over it. Only their own press lets one through. */
export function projectAskRoutes(asks: ProjectAsks) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = (c: C) => c.json<ApiError>({ error: { code: "not_found", message: "There's nothing here to answer." } }, 404);
  const answer = (c: C, result: ProjectAsk | null | "gone") => {
    if (result === null) return notFound(c);
    if (result === "gone") return c.json<ApiError>({ error: { code: "conflict", message: "That was already decided." } }, 409);
    return c.json({ ask: result });
  };

  app.get("/sessions/:id/asks", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const list = id.success ? await asks.list(c.get("identity").sub, id.data) : null;
    return list ? c.json({ asks: list }) : notFound(c);
  });
  app.get("/projects/:id/links", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const links = id.success ? await asks.links(c.get("identity").sub, id.data) : null;
    return links ? c.json({ links }) : c.json<ApiError>({ error: { code: "not_found", message: "No such project." } }, 404);
  });
  app.put("/projects/:id/links/:other", async (c) => {
    const [id, other] = [Id.safeParse(c.req.param("id")), Id.safeParse(c.req.param("other"))];
    const body = ChangeLinkRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say what that project may do." } }, 400);
    const sub = c.get("identity").sub;
    if (!id.success || !other.success || !(await asks.link(sub, id.data, other.data, body.data))) return c.json<ApiError>({ error: { code: "not_found", message: "No such project." } }, 404);
    return c.json({ links: (await asks.links(sub, id.data))! });
  });
  app.post("/project-asks/:id/allow", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = AllowAskRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say whether to allow it once or always." } }, 400);
    return answer(c, await asks.allow(c.get("identity").sub, id.data, body.data, c.get("identity")));
  });
  const press = (path: string, run: (ownerSub: string, id: string, c: C) => Promise<ProjectAsk | null | "gone">) =>
    app.post(path, async (c) => {
      const id = Id.safeParse(c.req.param("id"));
      return id.success ? answer(c, await run(c.get("identity").sub, id.data, c)) : notFound(c);
    });
  press("/project-asks/:id/decline", (sub, id) => asks.decline(sub, id));
  press("/project-asks/:id/take-back", (sub, id) => asks.takeBack(sub, id));
  press("/project-asks/:id/again", (sub, id, c) => asks.again(sub, id, c.get("identity")));
  return app;
}
