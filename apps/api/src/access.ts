import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { MiddlewareHandler } from "hono";
import { Identity } from "@warpcore/contracts";

/** The header Cloudflare Access adds to every request it lets through. */
export const ACCESS_HEADER = "cf-access-jwt-assertion";

export type AccessVerifier = (token: string) => Promise<Identity>;

/**
 * Verifies an Access token: signature against the team's published keys, issuer, audience
 * and expiry. Anything less than all four is a rejection.
 */
export function createAccessVerifier(opts: {
  team: string;
  aud: string;
  /** Test seam: a local key set instead of the team's remote one. */
  keys?: JWTVerifyGetKey;
}): AccessVerifier {
  const issuer = `https://${opts.team}.cloudflareaccess.com`;
  const keys = opts.keys ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  return async (token) => {
    // Pin the algorithm Access signs with, and require an expiry: never trust the token's own
    // `alg`, and never accept a token that would never run out (framework 16 bans both).
    const { payload } = await jwtVerify(token, keys, { issuer, audience: opts.aud, algorithms: ["RS256"], requiredClaims: ["exp"] });
    return Identity.parse({ email: payload.email, sub: payload.sub });
  };
}

export type AccessVariables = { identity: Identity };

/** Rejects any request without a valid Access token. Puts the viewer on the context. */
export function requireAccess(verify: AccessVerifier): MiddlewareHandler<{ Variables: AccessVariables }> {
  return async (c, next) => {
    const token = c.req.header(ACCESS_HEADER);
    if (!token) {
      return c.json({ error: { code: "unauthenticated", message: "Sign in through Cloudflare Access." } }, 401);
    }
    try {
      c.set("identity", await verify(token));
    } catch {
      // Never echo the reason: a forger learns nothing from a precise error.
      return c.json({ error: { code: "unauthenticated", message: "Your sign-in isn't valid. Reload to sign in again." } }, 401);
    }
    await next();
  };
}

/** Local development only (enforced in config): a fixed, obviously fake viewer. */
export function devIdentity(): MiddlewareHandler<{ Variables: AccessVariables }> {
  return async (c, next) => {
    c.set("identity", { email: "dev@localhost.test", sub: "dev" });
    await next();
  };
}
