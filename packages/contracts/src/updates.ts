import { z } from "zod";

/**
 * D12: where the server's own update stands, for Settings → Updates (owner only). Plain data and plain
 * words, as snds/app-updates' `UpdateStatus`; nothing here is secret.
 */
export const UpdateState = z.enum(["idle", "checking", "up_to_date", "available", "failed"]);
export type UpdateState = z.infer<typeof UpdateState>;

/**
 * How to take an update. Only the copy-paste command for now. The restart helper's one-click Update
 * (D12 step 4) adds `{ kind: "helper" }` here, and Settings shows its button for that kind.
 */
export const UpdateInstall = z.object({ kind: z.literal("command"), command: z.string().min(1) });
export type UpdateInstall = z.infer<typeof UpdateInstall>;

export const UpdateStatus = z.object({
  /** The running version (`x.y.z-main.<UTC time>`); null for a build made without one. */
  version: z.string().nullable(),
  /** Whether this server checks at all, and why not, in one line. */
  enabled: z.boolean(),
  off: z.string().nullable(),
  /** The every-6-hours switch, on by default. */
  autoCheck: z.boolean(),
  state: UpdateState,
  /** The newer version (`available`). */
  offered: z.string().nullable(),
  /** The newer build changes files no image carries, so the checkout is pulled too. */
  byHand: z.boolean(),
  /** What went wrong, in plain words (`failed`). */
  error: z.string().nullable(),
  /** When the last check finished, ISO. */
  checkedAt: z.string().nullable(),
  /** The release page. */
  link: z.string().nullable(),
  install: UpdateInstall.nullable(),
});
export type UpdateStatus = z.infer<typeof UpdateStatus>;

/** PUT /api/updates/auto */
export const UpdateAutoRequest = z.object({ on: z.boolean() });
export type UpdateAutoRequest = z.infer<typeof UpdateAutoRequest>;
