import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { linearConnection } from "../db/schema";
import type { Sealer } from "../sources/seal";
import { mintAppToken } from "./app-token";
import { directLinear } from "./direct";
import type { LinearPort } from "./port";

/**
 * G3 and G4 (Synapse tray design, approved 2026-11-28): one Linear for the mirror, wherever its sign-in lives.
 * Warpcore's own sign-in (Settings › Connectors) comes first; without one, Synapse's Linear route when Synapse
 * is reachable; without either, the mirror waits. So Warpcore works alone, and beside Synapse the two share one
 * sign-in (FirstRun: "Warpcore already has one; Synapse uses it").
 */
export type LinearSource = "warpcore" | "synapse";
export type ConnectLinear = { clientId: string; clientSecret: string; teamKey: string };

export type LinearHub = LinearPort & {
  /** G4: where Synapse is, when it's set up or found: this computer's socket, or the remote setting. */
  synapseAt: "this-computer" | "another-computer" | null;
  /** Whose sign-in the mirror uses now, or null with none. */
  source(): Promise<LinearSource | null>;
  /** Whose tasks follow: the server's list, plus whoever connected Linear here. */
  owners(): readonly string[];
  /** Null when the server can't keep a secret (no SOURCES_KEY). */
  connect: ((ownerSub: string, input: ConnectLinear) => Promise<void>) | null;
  disconnect(): Promise<void>;
};

const ROW = "linear";
/** Renew this long before the token ends. Tokens last 30 days and have no refresh token. */
const RENEW_MS = 3 * 86_400_000;
export const TEAM_KEY = /^[A-Z0-9]{1,10}$/;

type Row = typeof linearConnection.$inferSelect;

export function createLinearHub(options: { db: Db; synapse: LinearPort | null; synapseAt?: "this-computer" | "another-computer" | null; sealer: Sealer | null; owners: readonly string[]; fetchFn?: typeof fetch; now?: () => number }): LinearHub {
  const { db, synapse, sealer } = options;
  const now = options.now ?? Date.now;
  const fetchFn = options.fetchFn ?? fetch;
  // The row, read once and kept; connect and disconnect replace it.
  let row: Row | null | undefined;
  const load = async () => {
    if (row === undefined) row = sealer ? ((await db.select().from(linearConnection).where(eq(linearConnection.id, ROW)))[0] ?? null) : null;
    return row;
  };

  /** The token, renewed with the kept secret when it's near its end. A failed renewal keeps the old one until it ends. */
  async function token(): Promise<string> {
    const r = await load();
    if (!r || !sealer) throw new Error("Linear isn't connected.");
    if (r.expiresAt && r.expiresAt.getTime() - now() < RENEW_MS) {
      try {
        const fresh = await mintAppToken({ clientId: r.clientId, clientSecret: sealer.open(r.secretSealed, ROW), fetchFn, now: now() });
        const [saved] = await db
          .update(linearConnection)
          .set({ tokenSealed: sealer.seal(fresh.token, ROW), expiresAt: fresh.expiresAt, updatedAt: new Date(now()) })
          .where(eq(linearConnection.id, ROW))
          .returning();
        row = saved ?? row;
        return fresh.token;
      } catch (error) {
        if (r.expiresAt.getTime() <= now()) throw error;
        console.warn(`linear: renewal failed, using the current sign-in: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return sealer.open(r.tokenSealed, ROW);
  }

  /** The port each call goes through. */
  async function port(): Promise<Omit<LinearPort, "signin"> & Partial<Pick<LinearPort, "signin">>> {
    const r = await load();
    if (r) return directLinear({ token, teamKey: r.teamKey, fetchFn });
    if (synapse) return synapse;
    throw new Error("Linear isn't connected. Connect it in Settings › Connectors.");
  }

  // Read at start, so the connecting owner's tasks follow from the first sweep.
  void load().catch(() => (row = undefined));

  return {
    synapseAt: options.synapseAt ?? (synapse ? "this-computer" : null),
    ensureIssue: async (input) => (await port()).ensureIssue(input),
    openSession: async (input) => (await port()).openSession(input),
    activity: async (input) => (await port()).activity(input),
    plan: async (input) => (await port()).plan(input),
    status: async (input) => (await port()).status(input),
    async signin() {
      const r = await load();
      if (r) return { signedIn: true, expiresAt: r.expiresAt?.toISOString() ?? null };
      if (synapse?.signin) return synapse.signin();
      return { signedIn: false, expiresAt: null };
    },
    async source() {
      if (await load()) return "warpcore";
      return synapse ? "synapse" : null;
    },
    owners() {
      // Nowhere to send: no one's tasks are due, so nothing piles up as failures.
      if (!row && !synapse) return [];
      const extra = row ? [row.ownerSub] : [];
      return [...new Set([...options.owners, ...extra])];
    },
    connect: sealer
      ? async (ownerSub, input) => {
          const teamKey = input.teamKey.trim().toUpperCase();
          if (!TEAM_KEY.test(teamKey)) throw new Error("The team key is the short code before each issue number, like ENG.");
          // Mint first: nothing is kept unless Linear accepts the app and grants exactly the mirror's scopes.
          const minted = await mintAppToken({ clientId: input.clientId, clientSecret: input.clientSecret, fetchFn, now: now() });
          const values = { ownerSub, teamKey, clientId: input.clientId.trim(), secretSealed: sealer.seal(input.clientSecret.trim(), ROW), tokenSealed: sealer.seal(minted.token, ROW), expiresAt: minted.expiresAt, updatedAt: new Date(now()) };
          const [saved] = await db
            .insert(linearConnection)
            .values({ id: ROW, ...values })
            .onConflictDoUpdate({ target: linearConnection.id, set: values })
            .returning();
          row = saved ?? null;
        }
      : null,
    async disconnect() {
      await db.delete(linearConnection).where(eq(linearConnection.id, ROW));
      row = null;
    },
  };
}
