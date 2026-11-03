import { z } from "zod";

/** GET /api/health — liveness only; says nothing about the caller. */
export const HealthResponse = z.object({
  status: z.literal("ok"),
  service: z.literal("warpcore-api"),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/**
 * The viewer, as Cloudflare Access proved them. The API builds this from a verified
 * Access token, never from anything the browser sends on its own.
 */
export const Identity = z.object({
  email: z.string().email(),
  /** Access's stable subject id for this person. */
  sub: z.string().min(1),
});
export type Identity = z.infer<typeof Identity>;

/** GET /api/me */
export const MeResponse = z.object({ identity: Identity });
export type MeResponse = z.infer<typeof MeResponse>;

/** Every error the API returns has this shape, so the app can show one kind of message. */
export const ApiError = z.object({
  error: z.object({
    code: z.enum(["unauthenticated", "forbidden", "not_found", "internal"]),
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;
