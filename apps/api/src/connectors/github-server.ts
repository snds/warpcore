import { and, asc, eq } from "drizzle-orm";
import { GITHUB_URL, type AccountChoice, type AccountWhere, pickAccount, type ReachResponse, type WorksAsResponse } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import type { Db } from "../db/client";
import { connectedApps } from "../db/schema";
import { MustWait } from "../local/tools/accounts";
import type { Sealer } from "../sources/seal";
import { AppError, viewOf } from "./apps";

/**
 * GitHub accounts on a server, for the phone and the web page (accounts canvas, approved 2026-12-28). Each signs in
 * with a code on GitHub's own page, so there's no secret to keep and no key to paste. A sign-in reaches only the repos
 * the person picked for Warpcore on GitHub, and it's sealed like every other app's.
 */

/** Warpcore as GitHub knows it. Neither is a secret. */
export type AppAtGitHub = { clientId: string; slug: string };
/** Its page: github.com/settings/apps/warpcore-by-snds. Signing in with a code has to stay on there (Enable Device Flow). */
export const WARPCORE_AT_GITHUB: AppAtGitHub = { clientId: "Iv23liCtnxh34zkP0rHX", slug: "warpcore-by-snds" };

const Tokens = z.object({ access_token: z.string().min(1), refresh_token: z.string().optional(), expires_in: z.number().optional() });
const Kept = z.object({ token: z.string(), refresh: z.string().nullable(), until: z.number().nullable() });
type Kept = z.infer<typeof Kept>;
const Code = z.object({ device_code: z.string(), user_code: z.string().regex(/^[A-Z0-9-]{4,20}$/), expires_in: z.number(), interval: z.number() });
const Person = z.object({ id: z.number(), login: z.string().regex(/^[A-Za-z0-9-]{1,39}$/) });
const Installs = z.object({ installations: z.array(z.object({ id: z.number(), suspended_at: z.string().nullish(), permissions: z.object({ contents: z.string().optional(), pull_requests: z.string().optional() }).optional() })) });
const Repos = z.object({ total_count: z.number(), repositories: z.array(z.object({ full_name: z.string(), archived: z.boolean().optional(), permissions: z.object({ push: z.boolean().optional() }).optional() })) });

const API_MS = 10_000;
const KEPT_MS = 2 * 60_000;
/** A no is asked again soon: the person may be giving access right now. */
const NO_MS = 4_000;
/** Refreshed this long before it ends, so work doesn't lose it halfway. */
const EARLY_MS = 10 * 60_000;
const MOST_PAGES = 3;
const DEVICE_PAGE = "https://github.com/login/device";
const RULES = { read: "ask", change: "ask", delete: "never" } as const;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** GitHub no longer takes the sign-in. */
class SignedOut extends Error {}

type Options = { db: Db; sealer: Sealer; app: AppAtGitHub; fetchFn?: typeof fetch; now?: () => number; wait?: (ms: number) => Promise<void> };

export function createServerGitHub({ db, sealer, app, fetchFn = fetch, now = Date.now, wait = (ms) => new Promise((done) => void setTimeout(done, ms).unref()) }: Options) {
  const binding = (ownerSub: string) => `connected-app:${ownerSub}:${GITHUB_URL}`;
  const seal = (ownerSub: string, it: Kept) => sealer.seal(JSON.stringify(it), binding(ownerSub));
  const mine = eq(connectedApps.url, GITHUB_URL);
  const rowsOf = (ownerSub: string) => db.select().from(connectedApps).where(and(mine, eq(connectedApps.ownerSub, ownerSub))).orderBy(asc(connectedApps.createdAt));
  const rowOf = async (ownerSub: string, id: string) => (await rowsOf(ownerSub)).find((it) => it.id === id) ?? null;

  const post = async (path: string, body: Record<string, string>): Promise<unknown> => {
    const response = await fetchFn(`https://github.com${path}`, { method: "POST", redirect: "error", headers: { accept: "application/json", "content-type": "application/json", "user-agent": "warpcore" }, body: JSON.stringify({ client_id: app.clientId, ...body }), signal: AbortSignal.timeout(API_MS) });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  };
  const get = async <T extends z.ZodType>(shape: T, path: string, token: string): Promise<z.infer<T>> => {
    const response = await fetchFn(`https://api.github.com${path}`, { redirect: "error", headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "warpcore" }, signal: AbortSignal.timeout(API_MS) });
    if (response.status === 401) throw new SignedOut();
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return shape.parse(await response.json());
  };
  const keptFrom = (it: z.infer<typeof Tokens>): Kept => ({ token: it.access_token, refresh: it.refresh_token ?? null, until: it.expires_in ? now() + it.expires_in * 1000 : null });

  // -- Signing in ------------------------------------------------------------------------------

  /** Each person's newest try. An older one stops when another starts. */
  const tries = new Map<string, symbol>();

  async function keep(ownerSub: string, kept: Kept, project: string | null) {
    const { id, login } = await get(Person, "/user", kept.token);
    const had = await rowsOf(ownerSub);
    const at = new Date(now());
    const values = { account: login, who: String(id), needsSignIn: false, signInSealed: seal(ownerSub, kept), updatedAt: at };
    const back = had.find((it) => it.who === values.who);
    if (back) await db.update(connectedApps).set(values).where(eq(connectedApps.id, back.id));
    // One more waits for the person to say who uses it, as any app's does.
    else await db.insert(connectedApps).values({ ownerSub, url: GITHUB_URL, name: "GitHub", rules: RULES, tools: [], usedBy: had.length > 0 ? "you" : "agents", onlyProject: had.length > 0 ? project : null, createdAt: at, ...values });
  }

  async function follow(ownerSub: string, turn: symbol, code: z.infer<typeof Code>, project: string | null) {
    const until = now() + code.expires_in * 1000;
    for (let every = code.interval; now() < until; ) {
      await wait(every * 1000);
      if (tries.get(ownerSub) !== turn) return;
      const answer = await post("/login/oauth/access_token", { device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch(() => ({ error: "authorization_pending" }));
      const { error } = z.object({ error: z.string().optional() }).parse(answer);
      if (error === "authorization_pending") continue;
      if (error === "slow_down") {
        every += 5;
        continue;
      }
      if (error) return;
      // Cancelled while GitHub answered: nothing is kept.
      if (tries.get(ownerSub) === turn) await keep(ownerSub, keptFrom(Tokens.parse(answer)), project);
      return;
    }
  }

  // -- Using a sign-in -------------------------------------------------------------------------

  /** One at a time for each account: a refresh token works once. */
  const turns = new Map<string, Promise<unknown>>();
  function tokenOf(ownerSub: string, id: string): Promise<string | null> {
    const work = async () => {
      const row = await rowOf(ownerSub, id);
      if (!row?.signInSealed || row.needsSignIn) return null;
      try {
        const kept = Kept.parse(JSON.parse(sealer.open(row.signInSealed, binding(ownerSub))));
        if (kept.until === null || kept.until - EARLY_MS > now()) return kept.token;
        const answer = kept.refresh ? await post("/login/oauth/access_token", { grant_type: "refresh_token", refresh_token: kept.refresh }) : { error: "bad_refresh_token" };
        const fresh = Tokens.safeParse(answer);
        if (!fresh.success) throw new SignedOut();
        const next = keptFrom(fresh.data);
        await db.update(connectedApps).set({ signInSealed: seal(ownerSub, next) }).where(eq(connectedApps.id, id));
        return next.token;
      } catch (err) {
        if (err instanceof SignedOut) await signedOut(id);
        return null;
      }
    };
    const next = (turns.get(id) ?? Promise.resolve()).then(work, work);
    turns.set(id, next);
    void next.finally(() => turns.get(id) === next && turns.delete(id)).catch(() => undefined);
    return next;
  }
  const signedOut = async (id: string) => void (await db.update(connectedApps).set({ needsSignIn: true, updatedAt: new Date(now()) }).where(eq(connectedApps.id, id)));

  const reached = new Map<string, { at: number; found: Promise<ReachResponse | null> }>();
  /** The repos picked for Warpcore that the account can open. Null: GitHub didn't say. */
  function reachOf(ownerSub: string, id: string, newerThan: number): Promise<ReachResponse | null> {
    const had = reached.get(id);
    if (had && now() - had.at < newerThan) return had.found;
    const found = (async (): Promise<ReachResponse | null> => {
      const token = await tokenOf(ownerSub, id);
      if (!token) return null;
      try {
        const { installations } = await get(Installs, "/user/installations?per_page=100", token);
        const each = await Promise.all(
          installations.filter((it) => !it.suspended_at).map(async ({ id: install, permissions }) => {
            const writes = permissions?.contents === "write" && permissions.pull_requests === "write";
            const repos: ReachResponse["repos"] = [];
            for (let page = 1; page <= MOST_PAGES; page++) {
              const said = await get(Repos, `/user/installations/${install}/repositories?per_page=100&page=${page}`, token);
              repos.push(...said.repositories.map((it) => ({ repo: it.full_name, change: writes && it.permissions?.push === true && !it.archived })));
              if (page * 100 >= said.total_count) return { repos, more: false };
            }
            return { repos, more: true };
          }),
        );
        return { repos: each.flatMap((it) => it.repos), more: each.some((it) => it.more), grant: installPage };
      } catch (err) {
        if (err instanceof SignedOut) await signedOut(id);
        return null;
      }
    })();
    reached.set(id, { at: now(), found });
    void found.then((it) => it === null && reached.get(id)?.found === found && reached.delete(id));
    return found;
  }
  const installPage = `https://github.com/apps/${app.slug}/installations/new`;

  /** Whether an account may change a repo. Null: GitHub didn't say. */
  async function may(ownerSub: string, id: string, repo: string): Promise<boolean | null> {
    const find = async (newerThan: number) => {
      const all = await reachOf(ownerSub, id, newerThan);
      const one = all?.repos.find((it) => same(it.repo, repo));
      return one ? one.change : all && !all.more ? false : null;
    };
    const known = await find(KEPT_MS);
    return known === false ? find(NO_MS) : known;
  }

  /** The person's accounts, and which one works there. With nobody settled on, the one the repo is named for. */
  async function at(ownerSub: string, repo: string, where: AccountWhere, choices: readonly AccountChoice[]) {
    const accounts = (await rowsOf(ownerSub)).map(viewOf);
    const { off, account } = pickAccount(accounts, choices, GITHUB_URL, where);
    const named = accounts.find((it) => same(it.account, repo.split("/")[0]!)) ?? null;
    return { accounts, off, by: off ? null : (account ?? named ?? (accounts.length === 1 ? accounts[0]! : null)) };
  }

  return {
    /** GitHub's page and the code to type there. The account joins the list once that's done. */
    async signIn(ownerSub: string, project: string | null): Promise<{ signIn: string; code: string }> {
      const turn = Symbol("sign-in");
      const answer = await post("/login/device/code", {}).catch(() => null);
      const code = Code.safeParse(answer);
      if (!code.success) {
        console.error(`GitHub gave no code: ${z.object({ error: z.string().regex(/^[a-z_]{1,60}$/) }).safeParse(answer).data?.error ?? "no answer"}`);
        throw new AppError("no_code");
      }
      tries.set(ownerSub, turn);
      void follow(ownerSub, turn, code.data, project)
        .catch((err: unknown) => console.error(`GitHub's sign-in didn't finish: ${err instanceof Error ? err.name : "unknown"}`))
        .finally(() => tries.get(ownerSub) === turn && tries.delete(ownerSub));
      return { signIn: DEVICE_PAGE, code: code.data.user_code };
    },

    async reach(ownerSub: string, id: string): Promise<ReachResponse | null> {
      return (await rowOf(ownerSub, id)) ? reachOf(ownerSub, id, NO_MS) : null;
    },

    async worksOn(ownerSub: string, repo: string, where: AccountWhere, choices: readonly AccountChoice[], all: boolean): Promise<WorksAsResponse> {
      const { accounts, off, by } = await at(ownerSub, repo, where, choices);
      const asked = (all ? accounts : accounts.filter((it) => it === by)).filter((it) => it.state === "connected");
      const can = Object.fromEntries(await Promise.all(asked.map(async (it) => [it.id, await may(ownerSub, it.id, repo)] as const)));
      // Another of theirs changes it already, so Warpcore has the repo and this account is who's missing there.
      const shared = Object.entries(can).some(([id, yes]) => id !== by?.id && yes);
      const grant = by && can[by.id] === false ? (shared ? `https://github.com/${repo}/settings/access` : installPage) : null;
      return { account: by?.id ?? null, picked: choices.some((it) => it.app === GITHUB_URL && it.place.in === "chat" && it.place.id === where.id), off, can, owner: null, grant };
    },

    /** The sign-in for work on a repo. Null: this person has no GitHub account here. Throws why it has to wait. */
    async signInFor(ownerSub: string, repo: string, where: AccountWhere, choices: readonly AccountChoice[]): Promise<string | null> {
      const { accounts, off, by } = await at(ownerSub, repo, where, choices);
      if (accounts.length === 0) return null;
      if (off) throw new MustWait("This project doesn't use GitHub. Turn it on in the project's settings.");
      if (!by) throw new MustWait("Pick a GitHub account for this chat first.");
      const token = await tokenOf(ownerSub, by.id);
      if (!token && !(await rowOf(ownerSub, by.id))?.needsSignIn) throw new MustWait("GitHub isn't answering. Try again in a moment.");
      if (!token) throw new MustWait(`${by.account} is signed out of GitHub. Reconnect it in Settings, or pick another account for this chat.`);
      if ((await may(ownerSub, by.id, repo)) === false) throw new MustWait(`${by.account} can't change ${repo}. Give it access on GitHub, or pick another account for this chat.`);
      return token;
    },

    /** For reading a repo where nobody is named. Only when one person has accounts here: another's never reads for them. */
    async reads(repo: string): Promise<string | null> {
      const rows = (await db.select().from(connectedApps).where(mine));
      if (new Set(rows.map((it) => it.ownerSub)).size !== 1) return null;
      for (const { ownerSub, id } of rows) if ((await reachOf(ownerSub, id, KEPT_MS))?.repos.some((it) => same(it.repo, repo))) return tokenOf(ownerSub, id);
      return null;
    },
  };
}
export type ServerGitHub = ReturnType<typeof createServerGitHub>;
