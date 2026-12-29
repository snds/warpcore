import { z } from "zod";

/**
 * D12: where the server's own update stands, for Settings → Updates (owner only). Plain data and plain
 * words, as snds/app-updates' `UpdateStatus`; nothing here is secret.
 */
export const UpdateState = z.enum([
  "idle",
  "checking",
  "up_to_date",
  "available",
  "failed",
  "updating",
  "reloading",
  // With the service app (warpcore-server): accepted and waiting for tasks, rolling back, and back on the kept version.
  "waiting",
  "rolling_back",
  "rolled_back",
]);
export type UpdateState = z.infer<typeof UpdateState>;

/**
 * Why an update takes the command instead of one click: the restart helper isn't set up on the server
 * (`no-helper`), or the build changes files no image carries (`by-hand`).
 */
export const UpdateCommandReason = z.enum(["no-helper", "by-hand"]);
export type UpdateCommandReason = z.infer<typeof UpdateCommandReason>;

/**
 * How to take an update: one click through the restart helper, or the command to paste when there's no
 * helper or the build changes files no image carries (`byHand`), and which of the two it is.
 */
export const UpdateInstall = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("helper") }),
  // Warpcore's service app (warpcore-server) installs it: downloaded ahead of time, then Restart to update.
  z.object({ kind: z.literal("service-app") }),
  // `reason` came with the 2026-11 redesign. Optional, so a new web app reads an older server (which never sent
  // it) and the order of the two deploys doesn't matter: the web falls back to the status's own `byHand`.
  z.object({ kind: z.literal("command"), command: z.string().min(1), reason: UpdateCommandReason.optional() }),
]);
export type UpdateInstall = z.infer<typeof UpdateInstall>;

/** A task that holds a VM, so an update or reload waits for it. */
export const UpdateBlocker = z.object({ id: z.string(), title: z.string() });
export type UpdateBlocker = z.infer<typeof UpdateBlocker>;

/** One update through the helper, and the backup taken before it. */
export const UpdateRecord = z.object({
  /** The version it went to, and from. */
  version: z.string(),
  from: z.string().nullable(),
  /** When it started, ISO. */
  at: z.string(),
  ok: z.boolean(),
  /** Where it stopped (`pull`, `check`, `before`, `recreate`…) and why, when it failed. */
  failedStep: z.string().nullable(),
  error: z.string().nullable(),
  /** The backup taken before it (`2026-11-09T031500Z`), the one to restore to go back. */
  backup: z.string().nullable(),
  /** The sandbox self-test after it; null when it didn't run. */
  selfTest: z.object({ ok: z.boolean(), output: z.string() }).nullable(),
  /** With the service app: an update, or a Roll back asked for; and whether it went in by itself. */
  kind: z.enum(["update", "rollback"]).optional(),
  automatic: z.boolean().optional(),
});
export type UpdateRecord = z.infer<typeof UpdateRecord>;

/**
 * When the service app installs a downloaded update: by hand (Restart to update), automatically in a window
 * (`from`–`to`, server time, `HH:MM`), or automatically whenever nothing would be lost.
 */
export const UpdateMode = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("manual") }),
  z.object({ mode: z.literal("window"), from: z.string().regex(/^\d{2}:\d{2}$/), to: z.string().regex(/^\d{2}:\d{2}$/) }),
  z.object({ mode: z.literal("nothing_lost") }),
]);
export type UpdateMode = z.infer<typeof UpdateMode>;

/** What only the service app knows; null on a server without it. */
export const ServiceAppUpdates = z.object({
  /** Every image of `offered` is already on the server. */
  downloaded: z.boolean(),
  /** The version kept for Roll back, if any. */
  previous: z.string().nullable(),
  mode: UpdateMode,
  /** A newer build of the service app itself, which updates apart. */
  serviceAppOffered: z.string().nullable(),
  /**
   * The server updates itself (deploy/host/update.sh), with no service app: it builds each version as it installs it,
   * so nothing is downloaded ahead. `database`: the newer version changes the database, so it waits for the owner.
   */
  host: z.object({ database: z.boolean() }).optional(),
});
export type ServiceAppUpdates = z.infer<typeof ServiceAppUpdates>;

export const UpdateStatus = z.object({
  /** The running version (`x.y.z-main.<UTC time>`); null for a build made without one. */
  version: z.string().nullable(),
  /** Whether this server checks at all, and why not, in one line. */
  enabled: z.boolean(),
  off: z.string().nullable(),
  /** The every-6-hours switch, on by default. */
  autoCheck: z.boolean(),
  state: UpdateState,
  /** The helper's step while updating (`pull`, `before`, `recreate`, `after`…). */
  step: z.string().nullable(),
  /** The newer version (`available`). */
  offered: z.string().nullable(),
  /** The newer build changes files no image carries, so the checkout is pulled too. */
  byHand: z.boolean(),
  /** What went wrong, in plain words (`failed`, or a refused update). */
  error: z.string().nullable(),
  /** When the last check finished, ISO. */
  checkedAt: z.string().nullable(),
  /** The release page. */
  link: z.string().nullable(),
  install: UpdateInstall.nullable(),
  /** Whether the helper can restart the server. */
  canReload: z.boolean(),
  /** Tasks holding a VM: Update and Reload wait for them. */
  blockers: z.array(UpdateBlocker),
  /** Recent updates through the helper, newest first. */
  history: z.array(UpdateRecord),
  /** With the service app: downloaded ahead of time, the version kept, and when it installs. Optional for older servers. */
  serviceApp: ServiceAppUpdates.nullable().optional(),
});
export type UpdateStatus = z.infer<typeof UpdateStatus>;

/** PUT /api/updates/auto */
export const UpdateAutoRequest = z.object({ on: z.boolean() });
export type UpdateAutoRequest = z.infer<typeof UpdateAutoRequest>;

/** PUT /api/updates/mode */
export const UpdateModeRequest = UpdateMode;
