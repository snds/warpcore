import { z } from "zod";

/**
 * D12: where the server's own update stands, for Settings → Updates (owner only). Plain data and plain
 * words, as snds/app-updates' `UpdateStatus`; nothing here is secret.
 */
export const UpdateState = z.enum(["idle", "checking", "up_to_date", "available", "failed", "updating", "reloading"]);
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
});
export type UpdateRecord = z.infer<typeof UpdateRecord>;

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
});
export type UpdateStatus = z.infer<typeof UpdateStatus>;

/** PUT /api/updates/auto */
export const UpdateAutoRequest = z.object({ on: z.boolean() });
export type UpdateAutoRequest = z.infer<typeof UpdateAutoRequest>;
