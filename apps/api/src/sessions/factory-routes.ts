import { Hono, type Context } from "hono";
import type { ApiError } from "@warpcore/contracts";
import { AnswerStepRequest, SaveFactoryRequest } from "@warpcore/contracts/project-asks";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { Factories } from "./factories";

const Id = z.string().uuid();
type C = Context<{ Variables: AccessVariables }>;

/** A project's factories and their runs, and the person's say over them. Only their own press keeps one. */
export function factoryRoutes(factories: Factories) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = (c: C) => c.json<ApiError>({ error: { code: "not_found", message: "There's no such factory." } }, 404);
  /** `ids`: the ones in the path, each a real one. */
  const press = (path: string, as: "factory" | "run", act: (ownerSub: string, ids: string[], c: C) => Promise<object | null | "gone" | "invalid">) =>
    app.post(path, async (c) => {
      const ids = [c.req.param("id"), c.req.param("step")].filter((it) => it !== undefined).map((it) => Id.safeParse(it).data);
      const result = ids.includes(undefined) ? null : await act(c.get("identity").sub, ids as string[], c);
      if (result === null) return notFound(c);
      if (result === "invalid") return c.json<ApiError>({ error: { code: "invalid_request", message: "Send a choice, or what to change." } }, 400);
      if (result === "gone") return c.json<ApiError>({ error: { code: "conflict", message: "That was already decided." } }, 409);
      return c.json({ [as]: result });
    });

  app.get("/sessions/:id/factories", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const list = id.success ? await factories.list(c.get("identity").sub, id.data) : null;
    return list ? c.json(list) : notFound(c);
  });
  app.get("/projects/:id/factories", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const list = id.success ? await factories.ofProject(c.get("identity").sub, id.data) : null;
    return list ? c.json({ factories: list }) : notFound(c);
  });
  app.put("/factories/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const to = SaveFactoryRequest.safeParse(await c.req.json().catch(() => null));
    if (!to.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "It needs a name, and 2 to 8 steps with a title each." } }, 400);
    const saved = id.success ? await factories.save(c.get("identity").sub, id.data, to.data) : null;
    if (saved === null) return notFound(c);
    if (saved === "gone") return c.json<ApiError>({ error: { code: "conflict", message: "Newer steps have taken its place." } }, 409);
    if ("wrong" in saved) return c.json<ApiError>({ error: { code: "invalid_request", message: saved.wrong } }, 400);
    return c.json({ factory: saved });
  });
  press("/factories/:id/remove", "factory", (sub, [id]) => factories.remove(sub, id!));
  press("/factories/:id/keep", "factory", (sub, [id]) => factories.keep(sub, id!));
  press("/factories/:id/decline", "factory", (sub, [id]) => factories.decline(sub, id!));
  press("/factory-runs/:id/stop", "run", (sub, [id]) => factories.stop(sub, id!));
  press("/factory-runs/:id/again", "run", (sub, [id], c) => factories.again(sub, id!, c.get("identity")));
  press("/factory-runs/:id/steps/:step/retry", "run", (sub, [id, step], c) => factories.retry(sub, id!, step!, c.get("identity")));
  press("/factory-runs/:id/steps/:step/take", "run", (sub, [id, step], c) => factories.take(sub, id!, step!, c.get("identity")));
  press("/factory-runs/:id/steps/:step/answer", "run", async (sub, [id, step], c) => {
    const said = AnswerStepRequest.safeParse(await c.req.json().catch(() => null));
    return said.success ? factories.answer(sub, id!, step!, said.data, c.get("identity")) : "invalid";
  });
  return app;
}
