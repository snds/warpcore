import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { linearConnection } from "../db/schema";
import type { Sealer } from "../sources/seal";
import { mintAppToken } from "./app-token";
import { directLinear } from "./direct";
import type { LinearPort } from "./port";
import { endLinearSignIn, finishLinearSignIn, linearTeams, type LinearTeam, renewLinearSignIn, SignInEnded, SignInFailed, type SignedIn, startLinearSignIn, whyFailed } from "./sign-in";

/**
 * G3 and G4 (Synapse tray design, approved 2026-11-28): one Linear for the mirror, wherever its sign-in lives.
 * Warpcore's own sign-in (Settings › Connectors) comes first; without one, Synapse's Linear route when Synapse
 * is reachable; without either, the mirror waits. So Warpcore works alone, and beside Synapse the two share one
 * sign-in (FirstRun: "Warpcore already has one; Synapse uses it").
 */
export type LinearSource = "warpcore" | "synapse";
export type ConnectLinear = { clientId: string; clientSecret: string; teamKey: string };

/** How a sign-in on Linear's own page stands. `choose`: signed in, and there's more than one team to file tasks in. */
export type LinearSignIn = { state: "none" | "waiting" | "done" } | { state: "failed"; why: string } | { state: "choose"; teams: LinearTeam[] };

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
  /** Linear's own page. Null when this server isn't one Linear sends people back to, or can't keep a secret. */
  signIn: {
    start(ownerSub: string): string;
    /** The person's browser is back. False when it isn't Linear's sign-in that came; throws a `SignInFailed`. */
    finish(back: URLSearchParams, ownerSub: string): Promise<boolean>;
    how(ownerSub: string): LinearSignIn;
    choose(ownerSub: string, teamKey: string): Promise<boolean>;
  } | null;
};

const ROW = "linear";
/** Renew this long before the token ends. Tokens last 30 days and have no refresh token. */
const RENEW_MS = 3 * 86_400_000;
/** One from Linear's page lasts a day, and renews without the person for as long as it's used. */
const RENEW_SIGN_IN_MS = 5 * 60_000;
/** Long enough to find a password. */
const SIGN_IN_MS = 15 * 60_000;
export const TEAM_KEY = /^[A-Z0-9]{1,10}$/;

type Row = typeof linearConnection.$inferSelect;

export function createLinearHub(options: { db: Db; synapse: LinearPort | null; synapseAt?: "this-computer" | "another-computer" | null; sealer: Sealer | null; owners: readonly string[]; signIn?: { clientId: string; redirectUrl: string } | null; fetchFn?: typeof fetch; now?: () => number }): LinearHub {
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
    if (r.refreshSealed) return (renewing ??= renew(r).finally(() => (renewing = null)));
    if (!r.secretSealed) throw new SignInEnded("Linear's sign-in ended. Reconnect Linear in Settings.");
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

  /** One at a time: each renewal spends the last one's token. */
  let renewing: Promise<string> | null = null;
  async function renew(r: Row): Promise<string> {
    if (r.expiresAt && r.expiresAt.getTime() - now() >= RENEW_SIGN_IN_MS) return sealer!.open(r.tokenSealed, ROW);
    const set = async (values: Partial<typeof linearConnection.$inferInsert>) => {
      const [saved] = await db.update(linearConnection).set({ ...values, updatedAt: new Date(now()) }).where(eq(linearConnection.id, ROW)).returning();
      row = saved ?? null;
    };
    try {
      const fresh = await renewLinearSignIn({ clientId: r.clientId, refresh: sealer!.open(r.refreshSealed!, ROW), fetchFn, now: now() });
      await set({ tokenSealed: sealer!.seal(fresh.access, ROW), refreshSealed: sealer!.seal(fresh.refresh, ROW), expiresAt: fresh.expiresAt });
      return fresh.access;
    } catch (error) {
      // Said in Settings from now on, rather than asking Linear again with a token it won't take.
      if (error instanceof SignInEnded) await set({ refreshSealed: null, expiresAt: new Date(now()) });
      throw error;
    }
  }

  async function save(values: Omit<typeof linearConnection.$inferInsert, "id">) {
    const [saved] = await db
      .insert(linearConnection)
      .values({ id: ROW, ...values })
      .onConflictDoUpdate({ target: linearConnection.id, set: values })
      .returning();
    row = saved ?? null;
  }

  /** Sign-ins under way, by the state that comes back with the browser, and how each person's last one went. */
  const waiting = new Map<string, { ownerSub: string; verifier: string; until: number }>();
  const ended = new Map<string, { state: "done" } | { state: "failed"; why: string } | { state: "choose"; teams: LinearTeam[]; signedIn: SignedIn }>();
  const app = options.signIn;
  const keep = (ownerSub: string, signedIn: SignedIn, teamKey: string) =>
    save({ ownerSub, teamKey, clientId: app!.clientId, secretSealed: null, refreshSealed: sealer!.seal(signedIn.refresh, ROW), tokenSealed: sealer!.seal(signedIn.access, ROW), expiresAt: signedIn.expiresAt, updatedAt: new Date(now()) });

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
      // One that renews by itself has no end to warn about.
      if (r) return { signedIn: true, expiresAt: r.refreshSealed ? null : (r.expiresAt?.toISOString() ?? null) };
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
          await save({ ownerSub, teamKey, clientId: input.clientId.trim(), secretSealed: sealer.seal(input.clientSecret.trim(), ROW), refreshSealed: null, tokenSealed: sealer.seal(minted.token, ROW), expiresAt: minted.expiresAt, updatedAt: new Date(now()) });
        }
      : null,
    async disconnect() {
      const r = await load();
      await db.delete(linearConnection).where(eq(linearConnection.id, ROW));
      row = null;
      ended.clear();
      if (r?.refreshSealed && sealer) await endLinearSignIn(sealer.open(r.tokenSealed, ROW), fetchFn).catch(() => undefined);
    },
    signIn:
      app && sealer
        ? {
            start(ownerSub) {
              // One at a time for each person: asking again gives up on the last page.
              for (const [state, one] of waiting) if (one.ownerSub === ownerSub || one.until < now()) waiting.delete(state);
              ended.delete(ownerSub);
              const state = `linear.${randomBytes(24).toString("base64url")}`;
              const { at, verifier } = startLinearSignIn({ ...app, state });
              waiting.set(state, { ownerSub, verifier, until: now() + SIGN_IN_MS });
              return at;
            },
            async finish(back, ownerSub) {
              const state = back.get("state") ?? "";
              if (!state.startsWith("linear.")) return false;
              const one = waiting.get(state);
              if (!one || one.ownerSub !== ownerSub || one.until < now()) {
                console.warn(`linear: a sign-in came back that this server isn't waiting for: ${!one ? "used already, or from before a restart" : one.ownerSub !== ownerSub ? "someone else's" : "too old"}`);
                throw new SignInFailed("That sign-in was used already, or is too old. Start again from Settings.");
              }
              const code = back.get("code");
              try {
                if (!code) throw new SignInFailed(back.get("error") === "access_denied" ? "Linear didn't approve it. A workspace admin has to." : "Linear didn't approve it.");
                const signedIn = await finishLinearSignIn({ ...app, code, verifier: one.verifier, fetchFn, now: now() });
                const teams = await linearTeams(signedIn.access, fetchFn);
                // Signing in again keeps the team.
                const team = teams.length === 1 ? teams[0] : teams.find((it) => it.key === row?.teamKey);
                if (team) await keep(ownerSub, signedIn, team.key);
                ended.set(ownerSub, team ? { state: "done" } : { state: "choose", teams, signedIn });
              } catch (error) {
                const failed = whyFailed(error);
                ended.set(ownerSub, { state: "failed", why: failed.message });
                console.warn(`linear: a sign-in didn't finish: ${error instanceof Error ? `${error.name}: ${error.message}` : "unknown"}`);
                throw failed;
              } finally {
                waiting.delete(state);
              }
              return true;
            },
            how(ownerSub) {
              const last = ended.get(ownerSub);
              if (last) return last.state === "choose" ? { state: "choose", teams: last.teams } : last;
              return { state: [...waiting.values()].some((it) => it.ownerSub === ownerSub && it.until >= now()) ? "waiting" : "none" };
            },
            async choose(ownerSub, teamKey) {
              const last = ended.get(ownerSub);
              if (last?.state !== "choose" || !last.teams.some((it) => it.key === teamKey)) return false;
              await keep(ownerSub, last.signedIn, teamKey);
              ended.set(ownerSub, { state: "done" });
              return true;
            },
          }
        : null,
  };
}
