import { z } from "zod";

/** What one task can use. Each one is enforced outside the guest. */
export const Limits = z
  .object({
    memoryMb: z.number().int().min(256).max(16_384).default(2048),
    cpus: z.number().int().min(1).max(8).default(2),
    /** The repo's disk. The guest can't grow it. */
    workDiskGb: z.number().int().min(1).max(100).default(20),
    /** The VM is killed at this age, whatever it's doing. */
    deadlineSeconds: z.number().int().min(1).max(8 * 3600).default(2 * 3600),
  })
  .strict();
export type Limits = z.infer<typeof Limits>;

export const RepoSource = z
  .object({
    /** https only, and never with a credential in it. */
    remote: z
      .string()
      .max(2048)
      .refine((value) => {
        try {
          const url = new URL(value);
          return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
        } catch {
          return false;
        }
      }, "must be an https URL with no credentials"),
    /** A branch, tag or commit. It can't begin with a dash, so git can't read it as an option. */
    baseRef: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9._/-]{0,254}$/),
  })
  .strict();
export type RepoSource = z.infer<typeof RepoSource>;

export const CreateRequest = z
  .object({
    repo: RepoSource,
    /** Held by the manager and added to model calls outside the VM. Without one, the guest has no route to a model. */
    gatewayKey: z.string().min(1).max(512).optional(),
    limits: Limits.partial().default({}),
  })
  .strict();
export type CreateRequest = z.input<typeof CreateRequest>;

export const ExecRequest = z
  .object({
    command: z
      .array(z.string().max(1_000_000).refine((arg) => !arg.includes("\0")))
      .min(1)
      .max(4096),
    env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string().max(1_000_000)).optional(),
    cwd: z.string().max(4096).optional(),
  })
  .strict();
