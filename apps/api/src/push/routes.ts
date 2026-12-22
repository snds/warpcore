import type { ApiError } from "@warpcore/contracts";
import { PushDevice, type PushResponse } from "@warpcore/contracts/push";
import { Hono } from "hono";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { Push } from "./push";

/** Notifications for the viewer's own devices. A device's address goes in and never comes back out. */
export function pushRoutes(push: Push) {
  const invalid = { error: { code: "invalid_request", message: "This browser's notifications can't be used here." } } satisfies ApiError;
  return new Hono<{ Variables: AccessVariables }>()
    .get("/", async (c) => c.json<PushResponse>({ publicKey: await push.publicKey() }))
    .put("/device", async (c) => {
      const device = PushDevice.safeParse(await c.req.json().catch(() => null));
      if (!device.success || (await push.add(c.get("identity").sub, device.data)) !== "ok") return c.json<ApiError>(invalid, 400);
      return c.json({ ok: true });
    })
    .delete("/device", async (c) => {
      const body = z.object({ endpoint: z.string().max(2048) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>(invalid, 400);
      await push.remove(c.get("identity").sub, body.data.endpoint);
      return c.json({ ok: true });
    });
}
