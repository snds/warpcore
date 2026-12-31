import { Hono, type Context } from "hono";
import type { ApiError } from "@warpcore/contracts";
import type { Goal } from "@warpcore/contracts/project-asks";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { Goals } from "./goals";

const Id = z.string().uuid();
type C = Context<{ Variables: AccessVariables }>;

/** Goals a project shares with others, and the person's say over them. Only their own press starts one. */
export function goalRoutes(goals: Goals) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = (c: C) => c.json<ApiError>({ error: { code: "not_found", message: "There's no such goal." } }, 404);
  const press = (path: string, run: (ownerSub: string, id: string, c: C) => Promise<Goal | null | "gone">) =>
    app.post(path, async (c) => {
      const id = Id.safeParse(c.req.param("id"));
      const result = id.success ? await run(c.get("identity").sub, id.data, c) : null;
      if (result === null) return notFound(c);
      if (result === "gone") return c.json<ApiError>({ error: { code: "conflict", message: "That was already decided." } }, 409);
      return c.json({ goal: result });
    });

  app.get("/sessions/:id/goals", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const list = id.success ? await goals.list(c.get("identity").sub, id.data) : null;
    return list ? c.json({ goals: list }) : notFound(c);
  });
  app.get("/goals", async (c) => c.json({ goals: await goals.underWay(c.get("identity").sub) }));
  press("/goals/:id/start", (sub, id, c) => goals.start(sub, id, c.get("identity")));
  press("/goals/:id/decline", (sub, id) => goals.decline(sub, id));
  press("/goals/:id/stop", (sub, id) => goals.stop(sub, id));
  const pressPart = (name: string, run: (ownerSub: string, id: string, part: string, c: C) => Promise<Goal | null | "gone">) =>
    press(`/goals/:id/parts/:part/${name}`, async (sub, id, c) => {
      const part = Id.safeParse(c.req.param("part"));
      return part.success ? run(sub, id, part.data, c) : null;
    });
  pressPart("again", (sub, id, part, c) => goals.again(sub, id, part, c.get("identity")));
  pressPart("add", (sub, id, part, c) => goals.add(sub, id, part, c.get("identity")));
  pressPart("leave-out", (sub, id, part) => goals.leaveOut(sub, id, part));
  return app;
}
