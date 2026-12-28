import { randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { listedApp, startingRules, type AbilityRules, type ConnectedAppView, type FoundApp } from "@warpcore/contracts/connected-apps";
import type { Db } from "../db/client";
import { connectedApps, type StoredTool } from "../db/schema";
import type { Sealer } from "../sources/seal";
import { call, endSignIn, look, NeedsSignIn, signInProvider, startSignIn, type Seen, type SignIn } from "./mcp";

type Row = typeof connectedApps.$inferSelect;

/** Long enough to find a password. After that, the person starts again. */
const SIGN_IN_MS = 15 * 60_000;
const MAX_WAITING = 50;
const MAX_APPS = 30;

export type AppRefusal = "not_found" | "no_answer" | "too_many" | "unavailable";
export class AppError extends Error {
  constructor(readonly code: AppRefusal) {
    super(code);
  }
}

type Waiting = { ownerSub: string; url: string; rules: AbilityRules; integration: string | undefined; until: number; finish: (back: URLSearchParams) => Promise<{ signIn: SignIn; seen: Seen }> };

const view = (row: Row): ConnectedAppView => ({
  id: row.id,
  name: row.name,
  url: row.url,
  listed: listedApp(row.url) !== null,
  enabled: row.enabled,
  state: row.needsSignIn ? "needs_signin" : "connected",
  rules: row.rules,
  abilities: row.tools.map(({ name, title, kind }) => ({ name, title, kind })),
  addedAt: row.createdAt.toISOString(),
  changedAt: row.updatedAt.toISOString(),
});

const nameOf = (url: string, seen: Seen | null) => listedApp(url)?.name ?? seen?.name ?? new URL(url).hostname;

/**
 * Settings › Connectors: each person's own apps. An app joins the list only once its sign-in finishes, so one given
 * up on leaves nothing behind.
 */
export function createConnectedApps(options: { db: Db; sealer: Sealer | null; redirectUrl: string; fetchFn: typeof fetch; now?: () => number }) {
  const { db, sealer, redirectUrl, fetchFn } = options;
  const now = options.now ?? Date.now;
  const waiting = new Map<string, Waiting>();
  /** One use of an app at a time, so two can't both spend the same refresh token. */
  const turns = new Map<string, Promise<unknown>>();

  const mine = async (ownerSub: string, id: string) => (await db.select().from(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.id, id))))[0] ?? null;
  const at = async (ownerSub: string, url: string) => (await db.select().from(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.url, url))))[0] ?? null;
  const binding = (ownerSub: string, url: string) => `connected-app:${ownerSub}:${url}`;
  const seal = (row: Pick<Row, "ownerSub" | "url">, signIn: SignIn) => sealer!.seal(JSON.stringify(signIn), binding(row.ownerSub, row.url));
  const open = (row: Row): SignIn | null => (row.signInSealed && sealer ? (JSON.parse(sealer.open(row.signInSealed, binding(row.ownerSub, row.url))) as SignIn) : null);

  async function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const before = turns.get(id) ?? Promise.resolve();
    const mineNow = before.then(work, work);
    const settled = mineNow.catch(() => undefined);
    turns.set(id, settled);
    void settled.then(() => turns.get(id) === settled && turns.delete(id));
    return mineNow;
  }

  async function keep(ownerSub: string, url: string, rules: AbilityRules, seen: Seen, signIn: SignIn | null): Promise<ConnectedAppView> {
    const values = { name: nameOf(url, seen), tools: seen.tools, needsSignIn: false, signInSealed: signIn ? seal({ ownerSub, url }, signIn) : null, updatedAt: new Date(now()) };
    const [row] = await db
      .insert(connectedApps)
      .values({ ownerSub, url, rules, ...values })
      // Signing in again keeps what the person chose: on or off, and what it may do.
      .onConflictDoUpdate({ target: [connectedApps.ownerSub, connectedApps.url], set: values })
      .returning();
    return view(row!);
  }

  const answers = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (err) {
      if (err instanceof AppError) throw err;
      console.error(`an app didn't answer: ${err instanceof Error ? err.name : "unknown"}`);
      throw new AppError("no_answer");
    }
  };

  /** Adds it, or says where to sign in. */
  async function connect(ownerSub: string, url: string, rules: AbilityRules, client?: SignIn["client"], integration?: string): Promise<{ app: ConnectedAppView } | { signIn: string }> {
    if (!sealer) throw new AppError("unavailable");
    for (const [state, one] of waiting) if (one.until < now()) waiting.delete(state);
    if (waiting.size >= MAX_WAITING) throw new AppError("too_many");
    const state = randomBytes(24).toString("base64url");
    const started = await answers(startSignIn({ url, fetchFn, redirectUrl, state, client }));
    if (!started) return { app: await keep(ownerSub, url, rules, await answers(look({ url, fetchFn })), null) };
    waiting.set(state, { ownerSub, url, rules, integration, until: now() + SIGN_IN_MS, finish: started.finish });
    return { signIn: started.at };
  }

  return {
    available: sealer !== null,

    async list(ownerSub: string): Promise<ConnectedAppView[]> {
      return (await db.select().from(connectedApps).where(eq(connectedApps.ownerSub, ownerSub)).orderBy(asc(connectedApps.createdAt))).map(view);
    },

    /** What's at an address, before anything is added. */
    async look(url: string): Promise<FoundApp> {
      const seen = await answers(look({ url, fetchFn }).catch((err) => {
        if (err instanceof NeedsSignIn) return null;
        throw err;
      }));
      return { name: nameOf(url, seen), url, listed: listedApp(url) !== null, needsSignIn: seen === null, abilities: (seen?.tools ?? []).map(({ name, title, kind }) => ({ name, title, kind })) };
    },

    async add(ownerSub: string, url: string, rules?: AbilityRules, integration?: string) {
      const had = await at(ownerSub, url);
      if (!had && (await db.$count(connectedApps, eq(connectedApps.ownerSub, ownerSub))) >= MAX_APPS) throw new AppError("too_many");
      return connect(ownerSub, url, rules ?? startingRules(listedApp(url) !== null), had ? open(had)?.client : undefined, integration);
    },

    async signInAgain(ownerSub: string, id: string) {
      const row = await mine(ownerSub, id);
      if (!row) throw new AppError("not_found");
      // The same registration, so the app doesn't list Warpcore twice.
      return connect(ownerSub, row.url, row.rules, open(row)?.client);
    },

    /** The integration a sign-in was started from, while it waits. */
    startedFrom: (back: URLSearchParams): string | undefined => waiting.get(back.get("state") ?? "")?.integration,

    /** The person's browser is back. The state works once, and only for whoever started it. */
    async finish(back: URLSearchParams, ownerSub: string): Promise<ConnectedAppView> {
      const state = back.get("state") ?? "";
      const one = waiting.get(state);
      if (!one || one.ownerSub !== ownerSub) throw new AppError("not_found");
      waiting.delete(state);
      if (one.until < now()) throw new AppError("not_found");
      const { signIn, seen } = await answers(one.finish(back));
      return keep(one.ownerSub, one.url, one.rules, seen, signIn);
    },

    async change(ownerSub: string, id: string, change: { enabled?: boolean; rules?: AbilityRules }): Promise<ConnectedAppView> {
      const [row] = await db
        .update(connectedApps)
        .set({ ...change, updatedAt: new Date(now()) })
        .where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.id, id)))
        .returning();
      if (!row) throw new AppError("not_found");
      return view(row);
    },

    async remove(ownerSub: string, id: string): Promise<void> {
      const [row] = await db.delete(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.id, id))).returning();
      if (!row) throw new AppError("not_found");
      let signIn: SignIn | null = null;
      try {
        signIn = open(row);
      } catch {
        // Sealed with a key this server no longer has. It's gone here, which is what was asked.
      }
      if (signIn) await endSignIn(signIn, fetchFn).catch(() => undefined);
    },

    /** The abilities a person's chats may use now. */
    async usable(ownerSub: string): Promise<{ id: string; url: string; app: string; tool: StoredTool; ask: boolean }[]> {
      const rows = await db.select().from(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.enabled, true), eq(connectedApps.needsSignIn, false))).orderBy(asc(connectedApps.createdAt));
      return rows.flatMap((row) => row.tools.filter((tool) => row.rules[tool.kind] !== "never").map((tool) => ({ id: row.id, url: row.url, app: row.name, tool, ask: row.rules[tool.kind] === "ask" })));
    },

    /** Uses one ability. The rule is read again here, since the person may have changed it while the chat ran. */
    use(ownerSub: string, id: string, toolName: string, args: Record<string, unknown>, allowed: boolean, signal?: AbortSignal): Promise<{ text: string; failed: boolean } | "off" | "needs_signin"> {
      return inTurn(id, async () => {
        const row = await mine(ownerSub, id);
        const tool = row?.tools.find((one) => one.name === toolName);
        const rule = tool && row!.rules[tool.kind];
        if (!row?.enabled || !tool || rule === "never" || (rule === "ask" && !allowed)) return "off";
        if (row.needsSignIn) return "needs_signin";
        const signIn = open(row);
        const provider = signIn
          ? signInProvider({ signIn, redirectUrl, save: async (fresh) => void (await db.update(connectedApps).set({ signInSealed: seal(row, fresh) }).where(eq(connectedApps.id, row.id))) })
          : undefined;
        try {
          return await call({ url: row.url, fetchFn, ...(provider ? { provider } : {}) }, toolName, args, signal);
        } catch (err) {
          if (!(err instanceof NeedsSignIn)) throw err;
          await db.update(connectedApps).set({ needsSignIn: true, updatedAt: new Date(now()) }).where(eq(connectedApps.id, row.id));
          return "needs_signin";
        }
      });
    },
  };
}
export type ConnectedApps = ReturnType<typeof createConnectedApps>;
