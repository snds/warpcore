import { Hono } from "hono";
import { ChooseLinearTeamRequest, ConnectLinearRequest, type ConnectorView, type Identity, type LinearSignInView } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { LinearHub } from "../linear/connection";
import type { LinearPort } from "../linear/port";

/** A week before a sign-in runs out, it says so (audit G1). */
export const EXPIRY_WARNING_DAYS = 7;
const DAY_MS = 86_400_000;

/** What one Linear answer means for the person: signed in, running out, or needs a sign-in. */
export function linearView(answer: { signedIn: boolean; expiresAt: string | null } | null, now = Date.now()): ConnectorView {
  const base = { id: "linear", name: "Linear", usedBy: "Task status mirror", source: null, canConnect: false, canSignIn: false } as const;
  if (answer === null) return { ...base, state: "unknown", expiresAt: null, daysLeft: null };
  if (!answer.signedIn) return { ...base, state: "needs_signin", expiresAt: null, daysLeft: null };
  if (answer.expiresAt === null) return { ...base, state: "connected", expiresAt: null, daysLeft: null };
  const left = new Date(answer.expiresAt).getTime() - now;
  const daysLeft = Math.max(0, Math.ceil(left / DAY_MS));
  if (left <= 0) return { ...base, state: "needs_signin", expiresAt: answer.expiresAt, daysLeft: 0 };
  return { ...base, state: daysLeft <= EXPIRY_WARNING_DAYS ? "expiring" : "connected", expiresAt: answer.expiresAt, daysLeft };
}

const isHub = (linear: LinearPort | LinearHub): linear is LinearHub => "source" in linear;

/**
 * /api/connectors (audit G1; G3): the server's connectors and how their sign-ins stand. Linear's comes from
 * Warpcore's own sign-in, or Synapse's read-only `signin` call when Synapse holds it; an older Synapse, or one
 * that can't be reached, is `unknown`. No token, secret or scope is ever part of an answer. Owners connect
 * Linear here (POST) and disconnect it (DELETE); a shared sign-in is managed in Synapse.
 */
export function connectorRoutes(linear: LinearPort | LinearHub | null, isOwner: (identity: Identity) => boolean = () => false, github = false) {
  const app = new Hono<{ Variables: AccessVariables }>();
  app.get("/", async (c) => {
    if (!linear) return c.json({ connectors: [] as ConnectorView[], apps: [], github });
    const answer = linear.signin ? await linear.signin().catch(() => null) : null;
    const source = isHub(linear) ? await linear.source().catch(() => null) : "synapse";
    const canConnect = isHub(linear) && linear.connect !== null && isOwner(c.get("identity"));
    const apps = [{ id: "synapse", name: "Synapse", where: isHub(linear) ? linear.synapseAt : "this-computer" }] as const;
    return c.json({ connectors: [{ ...linearView(answer), source, canConnect, canSignIn: canConnect && linear.signIn !== null, inUse: !isHub(linear) || linear.owners().length > 0 }], apps, github });
  });
  /** Linear's own sign-in page: where it is, how it's going, and which team when there are several. */
  const signIn = (c: { get: (name: "identity") => Identity }) => (linear && isHub(linear) && isOwner(c.get("identity")) ? linear.signIn : null);
  const noPage = { error: { code: "unavailable", message: "Linear's sign-in page can't come back to this server." } } as const;
  const ownersOnly = { error: { code: "forbidden", message: "Only the server's owners can connect Linear." } } as const;
  app.post("/linear/sign-in", (c) => {
    if (!isOwner(c.get("identity"))) return c.json(ownersOnly, 403);
    const at = signIn(c)?.start(c.get("identity").sub);
    return at ? c.json({ signIn: at }) : c.json(noPage, 409);
  });
  app.get("/linear/sign-in", (c) => c.json<LinearSignInView>(signIn(c)?.how(c.get("identity").sub) ?? { state: "none" }));
  app.post("/linear/team", async (c) => {
    if (!isOwner(c.get("identity"))) return c.json(ownersOnly, 403);
    const asked = ChooseLinearTeamRequest.safeParse(await c.req.json().catch(() => null));
    const done = asked.success && (await signIn(c)?.choose(c.get("identity").sub, asked.data.teamKey));
    return done ? c.json({ ok: true }) : c.json({ error: { code: "conflict", message: "That sign-in is over. Start it again." } }, 409);
  });
  app.post("/linear", async (c) => {
    if (!isOwner(c.get("identity"))) return c.json(ownersOnly, 403);
    if (!linear || !isHub(linear) || !linear.connect) return c.json({ error: { code: "unavailable", message: "This server can't keep a Linear sign-in. Set SOURCES_KEY first." } }, 409);
    const parsed = ConnectLinearRequest.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: { code: "invalid", message: "A client id, a client secret and a team key are needed." } }, 400);
    try {
      await linear.connect(c.get("identity").sub, parsed.data);
    } catch (error) {
      // Linear's own words, which never include the secret.
      return c.json({ error: { code: "refused", message: error instanceof Error ? error.message : "Linear refused the sign-in." } }, 422);
    }
    return c.json({ ok: true });
  });
  app.delete("/linear", async (c) => {
    if (!isOwner(c.get("identity"))) return c.json({ error: { code: "forbidden", message: "Only the server's owners can disconnect Linear." } }, 403);
    if (!linear || !isHub(linear)) return c.json({ error: { code: "unavailable", message: "Linear's sign-in is kept by Synapse here." } }, 409);
    await linear.disconnect();
    return c.json({ ok: true });
  });
  return app;
}
