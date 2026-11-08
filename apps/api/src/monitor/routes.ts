import { Hono, type Context } from "hono";
import { z } from "zod";
import type { ApiError } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { Monitor } from "./service";

const Id = z.string().uuid();
const notFound = (c: Context, message: string) => c.json<ApiError>({ error: { code: "not_found", message } }, 404);

/** `/monitor`: what it found, and its digests. Everything is the viewer's own and personal only. */
export function monitorRoutes(monitor: Monitor) {
  const app = new Hono<{ Variables: AccessVariables }>();

  app.get("/digest", async (c) => {
    const digest = await monitor.latestDigest(c.get("identity").sub);
    return digest ? c.json({ digest }) : notFound(c, "No digest yet.");
  });

  app.get("/sessions/:id/findings", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c, "No such session.");
    const findings = await monitor.findings(c.get("identity").sub, id.data);
    return findings ? c.json({ findings }) : notFound(c, "No such session.");
  });

  return app;
}
