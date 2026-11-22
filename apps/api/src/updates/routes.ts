import { Hono } from "hono";
import { UpdateAutoRequest, UpdateModeRequest, type ApiError, type Identity, type UpdateStatus } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import { UpdateRefused, type Updates } from "./service";

/** Who may see and run the server's updates: the owners' sign-ins, by email. */
export function ownersFrom(emails: string[]): (identity: Identity) => boolean {
  const owners = new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  return (identity) => owners.has(identity.email.toLowerCase());
}

/** D12: Settings → Updates. Owners only; to anyone else it doesn't exist. */
export function updateRoutes(updates: Updates, isOwner: (identity: Identity) => boolean) {
  const app = new Hono<{ Variables: AccessVariables }>();
  app.use("*", async (c, next) => {
    if (!isOwner(c.get("identity"))) return c.json<ApiError>({ error: { code: "not_found", message: "No such route." } }, 404);
    await next();
  });
  app.get("/", async (c) => c.json<{ status: UpdateStatus }>({ status: await updates.status() }));
  app.post("/check", async (c) => c.json<{ status: UpdateStatus }>({ status: await updates.check() }));
  // Both return at once: the helper restarts this API too, and the page waits for it to come back.
  for (const [path, run] of [["/update", () => updates.update()], ["/reload", () => updates.reload()], ["/rollback", () => updates.rollback()]] as const) {
    app.post(path, async (c) => {
      try {
        return c.json<{ status: UpdateStatus }>({ status: await run() }, 202);
      } catch (err) {
        if (err instanceof UpdateRefused) return c.json<ApiError>({ error: { code: "conflict", message: err.message } }, 409);
        throw err;
      }
    });
  }
  app.put("/mode", async (c) => {
    const body = UpdateModeRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "By hand, a window (HH:MM to HH:MM), or when nothing would be lost." } }, 400);
    try {
      return c.json<{ status: UpdateStatus }>({ status: await updates.setMode(body.data) });
    } catch (err) {
      if (err instanceof UpdateRefused) return c.json<ApiError>({ error: { code: "conflict", message: err.message } }, 409);
      throw err;
    }
  });
  app.put("/auto", async (c) => {
    const body = UpdateAutoRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "On or off." } }, 400);
    return c.json<{ status: UpdateStatus }>({ status: await updates.setAutoCheck(body.data.on) });
  });
  return app;
}
