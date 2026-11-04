import { z } from "zod";

/**
 * Settings come from the environment only. A missing Access setting is a startup error,
 * not a silent "auth off": the API refuses to run without the check unless local dev
 * mode is asked for explicitly AND it is bound to localhost.
 */
const Env = z
  .object({
    PORT: z.coerce.number().int().positive().default(8787),
    HOST: z.string().default("127.0.0.1"),
    /** e.g. "snds" for snds.cloudflareaccess.com */
    CF_ACCESS_TEAM: z.string().min(1).optional(),
    /** The Access application's audience (AUD) tag. */
    CF_ACCESS_AUD: z.string().min(1).optional(),
    /** "1" skips the Access check. Only honoured when HOST is a loopback address. */
    WARPCORE_DEV_NO_AUTH: z.enum(["0", "1"]).default("0"),
    DATABASE_URL: z.string().min(1),
  })
  .superRefine((env, ctx) => {
    const loopback = env.HOST === "127.0.0.1" || env.HOST === "localhost" || env.HOST === "::1";
    if (env.WARPCORE_DEV_NO_AUTH === "1" && !loopback) {
      ctx.addIssue({ code: "custom", message: "WARPCORE_DEV_NO_AUTH=1 is only allowed when HOST is a loopback address" });
    }
    if (env.WARPCORE_DEV_NO_AUTH !== "1" && (!env.CF_ACCESS_TEAM || !env.CF_ACCESS_AUD)) {
      ctx.addIssue({ code: "custom", message: "CF_ACCESS_TEAM and CF_ACCESS_AUD are required unless WARPCORE_DEV_NO_AUTH=1" });
    }
  });

export type Config = {
  port: number;
  host: string;
  access: { team: string; aud: string } | { devNoAuth: true };
  databaseUrl: string;
};

export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  const env = Env.parse(source);
  return {
    port: env.PORT,
    host: env.HOST,
    databaseUrl: env.DATABASE_URL,
    access:
      env.WARPCORE_DEV_NO_AUTH === "1"
        ? { devNoAuth: true }
        : { team: env.CF_ACCESS_TEAM as string, aud: env.CF_ACCESS_AUD as string },
  };
}
