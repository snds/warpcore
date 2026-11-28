import { Hono } from "hono";
import type { ConnectorView } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { LinearPort } from "../linear/port";

/** A week before a sign-in runs out, it says so (audit G1). */
export const EXPIRY_WARNING_DAYS = 7;
const DAY_MS = 86_400_000;

/** What one Linear answer means for the person: signed in, running out, or needs a sign-in. */
export function linearView(answer: { signedIn: boolean; expiresAt: string | null } | null, now = Date.now()): ConnectorView {
  const base = { id: "linear", name: "Linear", usedBy: "Task status mirror" } as const;
  if (answer === null) return { ...base, state: "unknown", expiresAt: null, daysLeft: null };
  if (!answer.signedIn) return { ...base, state: "needs_signin", expiresAt: null, daysLeft: null };
  if (answer.expiresAt === null) return { ...base, state: "connected", expiresAt: null, daysLeft: null };
  const left = new Date(answer.expiresAt).getTime() - now;
  const daysLeft = Math.max(0, Math.ceil(left / DAY_MS));
  if (left <= 0) return { ...base, state: "needs_signin", expiresAt: answer.expiresAt, daysLeft: 0 };
  return { ...base, state: daysLeft <= EXPIRY_WARNING_DAYS ? "expiring" : "connected", expiresAt: answer.expiresAt, daysLeft };
}

/**
 * GET /api/connectors (audit G1): the server's connectors and how their sign-ins stand. Linear's comes
 * from Synapse's read-only `signin` call; an older Synapse, or one that can't be reached, is `unknown`.
 * No token or scope is ever part of it.
 */
export function connectorRoutes(linear: LinearPort | null) {
  const app = new Hono<{ Variables: AccessVariables }>();
  app.get("/", async (c) => {
    if (!linear) return c.json({ connectors: [] as ConnectorView[] });
    const answer = linear.signin ? await linear.signin().catch(() => null) : null;
    return c.json({ connectors: [linearView(answer)] });
  });
  return app;
}
