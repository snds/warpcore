import { randomBytes } from "node:crypto";
import { and, asc, eq, like } from "drizzle-orm";
import { GITHUB_URL, listedApp, startingRules, type AbilityRules, type AccountChoice, type ChangeAppRequest, type ConnectedAppView, type FoundApp, type ReachResponse, type WorksAsResponse } from "@warpcore/contracts/connected-apps";
import type { z } from "zod";
import type { Db } from "../db/client";
import { accountChoices, connectedApps, type StoredTool } from "../db/schema";
import type { Sealer } from "../sources/seal";
import type { GitHubAccounts } from "../local/tools/accounts";
import type { ServerGitHub } from "./github-server";
import { call, endSignIn, look, NeedsSignIn, signInProvider, startSignIn, type Seen, type SignIn } from "./mcp";
import { pick, placeKey, placeOf, type Picked, type Where } from "./pick";
import { whoIn, whoTool } from "./who";

type Row = typeof connectedApps.$inferSelect;

/** Long enough to find a password. After that, the person starts again. */
const SIGN_IN_MS = 15 * 60_000;
const MAX_WAITING = 50;
const MAX_APPS = 30;

export type AppRefusal = "not_found" | "no_answer" | "too_many" | "unavailable" | "no_browser" | "not_shared" | "no_code";
export class AppError extends Error {
  constructor(readonly code: AppRefusal) {
    super(code);
  }
}

/** What a sign-in is for: an account that's there, or a new one, maybe for one project only. */
type For = { id: string | null; project: string | null };
type Waiting = For & { ownerSub: string; url: string; rules: AbilityRules; back: string | undefined; until: number; another: boolean; finish: (back: URLSearchParams) => Promise<{ signIn: SignIn; seen: Seen }> };

export const viewOf = (row: Row): ConnectedAppView => ({
  id: row.id,
  name: row.name,
  url: row.url,
  account: row.account,
  usedBy: row.usedBy,
  kind: row.kind,
  onlyProject: row.onlyProject,
  listed: row.url === GITHUB_URL || listedApp(row.url) !== null,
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
export function createConnectedApps(options: { db: Db; sealer: Sealer | null; redirectUrl: string; fetchFn: typeof fetch; now?: () => number; /** This computer's GitHub accounts, listed with the rest. */ gitHub?: GitHubAccounts | null; /** A server's, which are rows here like any app's. */ serverGitHub?: ServerGitHub | null }) {
  const { db, sealer, redirectUrl, fetchFn, gitHub = null, serverGitHub = null } = options;
  const now = options.now ?? Date.now;
  const waiting = new Map<string, Waiting>();
  /** One use of an app at a time, so two can't both spend the same refresh token. */
  const turns = new Map<string, Promise<unknown>>();

  const mine = async (ownerSub: string, id: string) => (await db.select().from(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.id, id))))[0] ?? null;
  const at = (ownerSub: string, url: string) => db.select().from(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.url, url))).orderBy(asc(connectedApps.createdAt));
  const binding = (ownerSub: string, url: string) => `connected-app:${ownerSub}:${url}`;
  const seal = (row: Pick<Row, "ownerSub" | "url">, signIn: SignIn) => sealer!.seal(JSON.stringify(signIn), binding(row.ownerSub, row.url));
  const open = (row: Row): SignIn | null => (row.signInSealed && sealer ? (JSON.parse(sealer.open(row.signInSealed, binding(row.ownerSub, row.url))) as SignIn) : null);

  /** The same registration for each account, so the app doesn't list Warpcore twice. */
  const registration = (row: Row): SignIn["client"] => {
    try {
      return open(row)?.client;
    } catch {
      return undefined;
    }
  };

  async function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const before = turns.get(id) ?? Promise.resolve();
    const mineNow = before.then(work, work);
    const settled = mineNow.catch(() => undefined);
    turns.set(id, settled);
    void settled.then(() => turns.get(id) === settled && turns.delete(id));
    return mineNow;
  }

  /** Whose account it is, when the app can say. Not knowing never stops a sign-in. */
  async function whose(url: string, seen: Seen, signIn: SignIn | null): Promise<string | null> {
    const tool = signIn && whoTool(seen.tools);
    if (!tool) return null;
    const provider = signInProvider({ signIn, redirectUrl });
    const said = await call({ url, fetchFn, provider }, tool, {}).catch(() => null);
    return said && !said.failed ? whoIn(said.text) : null;
  }

  const choose = async (ownerSub: string, { place, app, account }: Omit<AccountChoice, "account"> & { account?: string | null | undefined }) => {
    if (app === GITHUB_URL && gitHub) {
      if (!(await gitHub.choose(place, account))) throw new AppError("not_found");
      return;
    }
    const key = { ownerSub, place: placeKey(place), app };
    if (account === undefined) return void (await db.delete(accountChoices).where(and(eq(accountChoices.ownerSub, ownerSub), eq(accountChoices.place, key.place), eq(accountChoices.app, app))));
    if (account !== null && !(await at(ownerSub, app)).some((it) => it.id === account)) throw new AppError("not_found");
    await db.insert(accountChoices).values({ ...key, accountId: account }).onConflictDoUpdate({ target: [accountChoices.ownerSub, accountChoices.place, accountChoices.app], set: { accountId: account } });
  };
  const choices = async (ownerSub: string): Promise<AccountChoice[]> => (await db.select().from(accountChoices).where(eq(accountChoices.ownerSub, ownerSub))).map((it) => ({ place: placeOf(it.place), app: it.app, account: it.accountId })).concat((await gitHub?.choices()) ?? []);

  async function keep(ownerSub: string, url: string, rules: AbilityRules, seen: Seen, signIn: SignIn | null, { id, project }: For): Promise<ConnectedAppView> {
    const who = await whose(url, seen, signIn);
    const had = await at(ownerSub, url);
    // The browser may have picked an account that's here already. That one is signed in to again, and nothing is added.
    const same = who === null ? undefined : had.find((it) => it.who === who);
    const row = same ?? had.find((it) => it.id === id && (it.who === null || who === null));
    const values = { name: nameOf(url, seen), tools: seen.tools, needsSignIn: false, signInSealed: signIn ? seal({ ownerSub, url }, signIn) : null, ...(who ? { who } : {}), updatedAt: new Date(now()) };
    // Signing in again keeps what the person chose: on or off, what it may do, and what they call it.
    // One more account waits to hear who uses it, or that its project does. Until then, only a yes gets the agents to it.
    const usedBy = had.length > 0 ? "you" : "agents";
    const [kept] = row
      ? await db.update(connectedApps).set({ ...values, ...(row.account || !who ? {} : { account: who }) }).where(eq(connectedApps.id, row.id)).returning()
      : await db.insert(connectedApps).values({ ownerSub, url, rules, onlyProject: project, account: who ?? "", enabled: had[0]?.enabled ?? true, usedBy, createdAt: values.updatedAt, ...values }).returning();
    if (!kept) throw new AppError("not_found");
    return viewOf(kept);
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
  async function connect(ownerSub: string, url: string, rules: AbilityRules, to: For & { another?: boolean }, client?: SignIn["client"], back?: string): Promise<{ app: ConnectedAppView } | { signIn: string }> {
    if (!sealer) throw new AppError("unavailable");
    for (const [state, one] of waiting) if (one.until < now()) waiting.delete(state);
    if (waiting.size >= MAX_WAITING) throw new AppError("too_many");
    const state = randomBytes(24).toString("base64url");
    const started = await answers(startSignIn({ url, fetchFn, redirectUrl, state, client }));
    if (!started) return { app: await keep(ownerSub, url, rules, await answers(look({ url, fetchFn })), null, to) };
    waiting.set(state, { ownerSub, url, rules, back, another: false, ...to, until: now() + SIGN_IN_MS, finish: started.finish });
    return { signIn: started.at };
  }

  const gitHubSignIn = async () => {
    const answer = await gitHub?.signIn();
    if (!answer) throw new AppError("no_browser");
    return answer;
  };

  return {
    available: sealer !== null,
    /** This server signs in to GitHub accounts itself. */
    signsInToGitHub: serverGitHub !== null,

    async list(ownerSub: string): Promise<ConnectedAppView[]> {
      return (await db.select().from(connectedApps).where(eq(connectedApps.ownerSub, ownerSub)).orderBy(asc(connectedApps.createdAt))).map(viewOf).concat((await gitHub?.list()) ?? []);
    },

    /** What's at an address, before anything is added. */
    async look(url: string): Promise<FoundApp> {
      const seen = await answers(look({ url, fetchFn }).catch((err) => {
        if (err instanceof NeedsSignIn) return null;
        throw err;
      }));
      return { name: nameOf(url, seen), url, listed: listedApp(url) !== null, needsSignIn: seen === null, abilities: (seen?.tools ?? []).map(({ name, title, kind }) => ({ name, title, kind })) };
    },

    /** Signs in to the app's account, or with `another` to one more. */
    async add(ownerSub: string, url: string, rules?: AbilityRules, back?: string, more: { another?: boolean | undefined; project?: string | undefined } = {}) {
      if (url === GITHUB_URL && gitHub) return gitHubSignIn();
      if (url === GITHUB_URL && serverGitHub) {
        if ((await db.$count(connectedApps, eq(connectedApps.ownerSub, ownerSub))) >= MAX_APPS) throw new AppError("too_many");
        return serverGitHub.signIn(ownerSub, more.project ?? null);
      }
      const [first] = await at(ownerSub, url);
      const had = more.another ? undefined : first;
      if (!had && (await db.$count(connectedApps, eq(connectedApps.ownerSub, ownerSub))) >= MAX_APPS) throw new AppError("too_many");
      return connect(ownerSub, url, rules ?? first?.rules ?? startingRules(listedApp(url) !== null), { id: had?.id ?? null, project: more.project ?? null, another: more.another ?? false }, first ? registration(first) : undefined, back);
    },

    async signInAgain(ownerSub: string, id: string, back?: string) {
      if (await gitHub?.has(id)) return gitHubSignIn();
      const row = await mine(ownerSub, id);
      if (!row) throw new AppError("not_found");
      if (row.url === GITHUB_URL) {
        if (!serverGitHub) throw new AppError("unavailable");
        return serverGitHub.signIn(ownerSub, null);
      }
      // The same registration, so the app doesn't list Warpcore twice.
      return connect(ownerSub, row.url, row.rules, { id: row.id, project: null }, registration(row), back);
    },

    /** The page a sign-in was started from, while it waits, and whether it was for one more account. */
    startedFrom: (back: URLSearchParams): { page: string | undefined; another: boolean } | undefined => {
      const one = waiting.get(back.get("state") ?? "");
      return one && { page: one.back, another: one.another };
    },

    /** The person's browser is back. The state works once, and only for whoever started it. */
    async finish(back: URLSearchParams, ownerSub: string): Promise<ConnectedAppView> {
      const state = back.get("state") ?? "";
      const one = waiting.get(state);
      if (!one || one.ownerSub !== ownerSub) throw new AppError("not_found");
      waiting.delete(state);
      if (one.until < now()) throw new AppError("not_found");
      const { signIn, seen } = await answers(one.finish(back));
      return keep(one.ownerSub, one.url, one.rules, seen, signIn, one);
    },

    /** On or off, and what chats may do, are the app's: they hold for each of its accounts. The rest is the account's. */
    async change(ownerSub: string, id: string, { enabled, rules, ...own }: z.infer<typeof ChangeAppRequest>): Promise<ConnectedAppView> {
      const hub = await gitHub?.change(id, { enabled, rules, ...own });
      if (hub) return hub;
      const one = await mine(ownerSub, id);
      if (!one) throw new AppError("not_found");
      const apps = { ...(enabled === undefined ? {} : { enabled }), ...(rules ? { rules } : {}) };
      if (Object.keys(apps).length) await db.update(connectedApps).set(apps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.url, one.url)));
      const [row] = await db
        .update(connectedApps)
        .set({ ...own, updatedAt: new Date(now()) })
        .where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.id, id)))
        .returning();
      if (!row) throw new AppError("not_found");
      return viewOf(row);
    },

    /** Whose GitHub account a chat's changes to a repo go in as. */
    async worksOn(ownerSub: string, repo: string, where: Where, all: boolean): Promise<WorksAsResponse> {
      if (serverGitHub) return serverGitHub.worksOn(ownerSub, repo, where, await choices(ownerSub), all);
      if (!gitHub) throw new AppError("not_found");
      return gitHub.worksOn(repo, where, all);
    },
    async share(id: string, repo: string): Promise<void> {
      const done = (await gitHub?.share(id, repo)) ?? null;
      if (done === null) throw new AppError("not_found");
      if (!done) throw new AppError("not_shared");
    },

    /** What a GitHub account can open. */
    async reach(ownerSub: string, id: string): Promise<ReachResponse> {
      const here = await gitHub?.has(id);
      if (!here && (await mine(ownerSub, id))?.url !== GITHUB_URL) throw new AppError("not_found");
      const found = here ? await gitHub!.reach(id) : await serverGitHub?.reach(ownerSub, id);
      if (!found) throw new AppError("no_answer");
      return found;
    },

    async remove(ownerSub: string, id: string): Promise<void> {
      if (await gitHub?.remove(id)) return;
      // A project that picked it is left without one while the app has others: going on as somebody else is never a fallback.
      const going = await mine(ownerSub, id);
      if (going && (await at(ownerSub, going.url)).length > 1) await db.update(accountChoices).set({ accountId: null }).where(and(eq(accountChoices.ownerSub, ownerSub), eq(accountChoices.accountId, id), like(accountChoices.place, "project:%")));
      const [row] = await db.delete(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.id, id))).returning();
      if (!row) throw new AppError("not_found");
      // GitHub ends a sign-in only for an app with a secret, and Warpcore has none. Forgetting it is what's left.
      if (row.url === GITHUB_URL) return;
      let signIn: SignIn | null = null;
      try {
        signIn = open(row);
      } catch {
        // Sealed with a key this server no longer has. It's gone here, which is what was asked.
      }
      if (signIn) await endSignIn(signIn, fetchFn).catch(() => undefined);
    },

    choices,
    choose,

    /** Each app's accounts, and the one this chat uses now. */
    async here(ownerSub: string, where: Where): Promise<({ url: string; app: string; accounts: ConnectedAppView[] } & Picked<ConnectedAppView>)[]> {
      const [all, chosen] = await Promise.all([this.list(ownerSub), choices(ownerSub)]);
      return [...new Set(all.map((it) => it.url))].map((url) => {
        const accounts = all.filter((it) => it.url === url);
        return { url, app: accounts[0]!.name, accounts, ...pick(accounts, chosen, url, where) };
      });
    },

    /** The abilities a chat may use now: those of the accounts it can turn to without asking, the one in use first. */
    async usable(ownerSub: string, where: Where): Promise<{ url: string; app: string; tool: StoredTool; ask: boolean }[]> {
      const here = await this.here(ownerSub, where);
      const rows = await db.select().from(connectedApps).where(and(eq(connectedApps.ownerSub, ownerSub), eq(connectedApps.enabled, true), eq(connectedApps.needsSignIn, false))).orderBy(asc(connectedApps.createdAt));
      return here.flatMap(({ url, account, free }) => {
        const found = new Map<string, { url: string; app: string; tool: StoredTool; ask: boolean }>();
        for (const id of new Set([...(account ? [account.id] : []), ...free.map((it) => it.id)])) {
          const row = rows.find((it) => it.id === id);
          for (const tool of row?.tools ?? []) {
            const rule = row!.rules[tool.kind];
            const had = found.get(tool.name);
            // One account that asks is enough to ask: the chat may turn to it before the ability is used.
            if (rule !== "never") found.set(tool.name, had ? { ...had, ask: had.ask || rule === "ask" } : { url, app: row!.name, tool, ask: rule === "ask" });
          }
        }
        return [...found.values()];
      });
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
