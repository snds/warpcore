import { Hono } from "hono";
import { UpdateAutoRequest, type ApiError, type Identity, type UpdateStatus } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { Updates } from "./service";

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
  app.get("/", (c) => c.json<{ status: UpdateStatus }>({ status: updates.status() }));
  app.post("/check", async (c) => c.json<{ status: UpdateStatus }>({ status: await updates.check() }));
  app.put("/auto", async (c) => {
    const body = UpdateAutoRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "On or off." } }, 400);
    return c.json<{ status: UpdateStatus }>({ status: await updates.setAutoCheck(body.data.on) });
  });
  return app;
}
