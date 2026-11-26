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

/** Hosts a source can't name: this machine, link-local, and names with no dot, which on a server are its own services. */
const internalHost = (host: string) =>
  !host.includes(".") || /^(127\.|0\.|169\.254\.|\[?::1\]?$|\[?fe80:)/i.test(host) || host === "0.0.0.0" || /(^|\.)localhost$/i.test(host);

/**
 * Somewhere a task may download from, as its user listed it. Reads only: GET and HEAD, and git's fetch.
 * A credential is added by the gate outside the VM, and only over https.
 */
export const DownloadSource = z
  .object({
    id: z.string().min(1).max(100),
    scheme: z.enum(["https", "http"]).default("https"),
    host: z
      .string()
      .min(1)
      .max(253)
      .regex(/^[A-Za-z0-9.-]+$/)
      .transform((host) => host.toLowerCase())
      .refine((host) => !internalHost(host), "can't be this machine or one of its own services"),
    port: z.number().int().min(1).max(65535).optional(),
    /** Only paths under this one. "/" is the whole host. */
    pathPrefix: z.string().max(1024).regex(/^\/[^\s?#\\]*$/).refine((path) => !path.includes("..") && !path.includes("//")).default("/"),
    credential: z
      .object({ header: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), value: z.string().min(1).max(8192) })
      .strict()
      .optional(),
  })
  .strict()
  .refine((source) => !(source.credential && source.scheme === "http"), "a key is only sent over https");
export type DownloadSource = z.output<typeof DownloadSource>;

export const CreateRequest = z
  .object({
    /** Null: the task has no repo, so its disk starts as an empty folder. */
    repo: RepoSource.nullable(),
    /** Held by the manager and added to model calls outside the VM. Without one, the guest has no route to a model. */
    gatewayKey: z.string().min(1).max(512).optional(),
    limits: Limits.partial().default({}),
    /** Beyond the npm registry, which every VM has. Without any, the VM has no gate at all. */
    sources: z.array(DownloadSource).max(50).default([]),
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
