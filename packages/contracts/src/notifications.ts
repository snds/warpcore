import { z } from "zod";

/**
 * The notifications tray (approved 2026-12-22): everything worth knowing that isn't work stopped on the person's
 * answer, which stays on Home under Needs you. Read and snoozed are kept on the server, so every device agrees.
 */
export const NotificationKind = z.enum(["signin", "models", "automation", "spending", "update", "task", "import", "monitor", "workspace"]);
export type NotificationKind = z.infer<typeof NotificationKind>;

/** `info`: something new. `soon`: act soon, or something didn't run. `stopped`: something no longer works. */
export const NotificationTone = z.enum(["info", "soon", "stopped"]);
export type NotificationTone = z.infer<typeof NotificationTone>;
/** Most serious first: the bell takes the first one it finds. */
export const TONE_ORDER: readonly NotificationTone[] = ["stopped", "soon", "info"];

/** The one thing a notification offers. The app words the button. */
export const NotificationAction = z.discriminatedUnion("kind", [
  /** A page of this app. */
  z.object({ kind: z.literal("open"), path: z.string().startsWith("/").max(500) }),
  z.object({ kind: z.literal("reconnect"), connector: z.string() }),
  z.object({ kind: z.literal("run"), automationId: z.string().uuid() }),
  /** Look again now. */
  z.object({ kind: z.literal("retry") }),
  /** Restart to install the update. */
  z.object({ kind: z.literal("restart") }),
  /** The monitor's own review. */
  z.object({ kind: z.literal("review") }),
  /** An item of Synapse's: its own link, when it gave one. `item` is Synapse's name for the kind of thing it is. */
  z.object({ kind: z.literal("synapse"), item: z.string(), link: z.string().startsWith("sy-app://").max(500).nullable() }),
]);
export type NotificationAction = z.infer<typeof NotificationAction>;

export const AppNotification = z.object({
  id: z.string().uuid(),
  kind: NotificationKind,
  tone: NotificationTone,
  /** With a `dueAt`, the app puts its day after the title ("Linear signs out" Friday), on the device's own clock. */
  title: z.string(),
  body: z.string(),
  /** When it happened, or came back from a snooze. */
  at: z.string().datetime(),
  /** When it stops being useful to act. A snooze never passes it. */
  dueAt: z.string().datetime().nullable(),
  unread: z.boolean(),
  /** Came since the tray was last opened, on any device: the bell's mark. */
  fresh: z.boolean(),
  snoozedUntil: z.string().datetime().nullable(),
  canSnooze: z.boolean(),
  action: NotificationAction.nullable(),
});
export type AppNotification = z.infer<typeof AppNotification>;

/** GET /api/notifications: unread first, the most serious first, then the newest. `?look=now` asks everything again. */
export const NotificationsResponse = z.object({ notifications: z.array(AppNotification) });
export type NotificationsResponse = z.infer<typeof NotificationsResponse>;

/** POST /api/notifications/read */
export const ReadNotificationsRequest = z.object({ ids: z.array(z.string().uuid()).min(1).max(500), read: z.boolean() }).strict();
export type ReadNotificationsRequest = z.infer<typeof ReadNotificationsRequest>;

/** POST /api/notifications/:id/snooze. Null brings it back now. */
export const SnoozeNotificationRequest = z.object({ until: z.string().datetime({ offset: true }).nullable() }).strict();
export type SnoozeNotificationRequest = z.infer<typeof SnoozeNotificationRequest>;
