import { z } from "zod";

/** GET /api/push: the key a browser is asked to allow. Null when this server can't send notifications. */
export const PushResponse = z.object({ publicKey: z.string().nullable() });
export type PushResponse = z.infer<typeof PushResponse>;

const key = (max: number) => z.string().regex(/^[A-Za-z0-9_-]+$/).max(max);
/** PUT /api/push/device: a browser's own `PushSubscription`, as it gives it. */
export const PushDevice = z.object({ endpoint: z.string().url().max(2048), keys: z.object({ p256dh: key(100), auth: key(40) }) });
export type PushDevice = z.infer<typeof PushDevice>;

/** What a notification holds, once a device has opened it. `path` is where a tap goes. */
export const PushWords = z.object({ title: z.string(), body: z.string(), path: z.string(), tag: z.string() });
export type PushWords = z.infer<typeof PushWords>;
