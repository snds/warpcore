import type { ApiError, Identity } from "@warpcore/contracts";
import { type NotificationsResponse, ReadNotificationsRequest, SnoozeNotificationRequest } from "@warpcore/contracts/notifications";
import { Hono } from "hono";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { Tray } from "./tray";

/** /api/notifications: the viewer's own tray. */
export function notificationRoutes(tray: Tray, isOwner: (identity: Identity) => boolean) {
  const invalid = (message: string) => ({ error: { code: "invalid_request", message } }) satisfies ApiError;
  const missing = { error: { code: "not_found", message: "No such notification." } } satisfies ApiError;
  return new Hono<{ Variables: AccessVariables }>()
    .get("/", async (c) => {
      const who = c.get("identity");
      return c.json<NotificationsResponse>({ notifications: await tray.list({ sub: who.sub, owner: isOwner(who) }, c.req.query("look") === "now") });
    })
    .post("/opened", async (c) => {
      await tray.opened(c.get("identity").sub);
      return c.body(null, 204);
    })
    .post("/read", async (c) => {
      const body = ReadNotificationsRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>(invalid("Say which notifications."), 400);
      await tray.mark(c.get("identity").sub, body.data.ids, body.data.read);
      return c.body(null, 204);
    })
    .post("/:id/snooze", async (c) => {
      const id = z.string().uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json<ApiError>(missing, 404);
      const body = SnoozeNotificationRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>(invalid("Pick a time."), 400);
      const done = await tray.snooze(c.get("identity").sub, id.data, body.data.until === null ? null : new Date(body.data.until));
      if (done === "not_found") return c.json<ApiError>(missing, 404);
      if (done === "refused") return c.json<ApiError>(invalid("Pick a time from now until it's due."), 400);
      return c.body(null, 204);
    });
}
