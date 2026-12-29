import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { AccountChoice, AccountKind, AccountUse, GITHUB_URL, pickAccount, type AccountPlace, type AccountWhere, type ChangeAppRequest, type ConnectedAppView, type ReachResponse, type WorksAsResponse } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import type { Tools } from "./tools";

/** What the person said about one account. `gone`: Warpcore leaves it alone, though this computer is still signed in. */
const Said = z.object({ usedBy: AccountUse.optional(), kind: AccountKind.nullable().optional(), onlyProject: z.string().nullable().optional(), gone: z.boolean().optional(), added: z.string().optional(), changed: z.string().optional() });
const Kept = z.object({ accounts: z.record(z.string(), Said).default({}), choices: z.array(AccountChoice).default([]) });
type Kept = z.infer<typeof Kept>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Always the same id for a login, in the shape every account's id has. */
export function idOf(login: string): string {
  const it = createHash("sha256").update(`github.com/${login.toLowerCase()}`).digest("hex");
  return `${it.slice(0, 8)}-${it.slice(8, 12)}-4${it.slice(13, 16)}-8${it.slice(17, 20)}-${it.slice(20, 32)}`;
}
const MAY_MS = 2 * 60_000;
const CODE_MS = 8_000;
const RULES = { read: "ask", change: "ask", delete: "never" } as const;

/** Whose sign-in does a repo's work: an account by name, the repo's own, or a reason it has to wait. */
export type WorksAs = { login: string } | { login: null } | { wait: string };

/**
 * This computer's GitHub accounts, as one more app with accounts (accounts canvas, approved 2026-12-28). gh and git
 * keep the sign-ins; here is only who uses each, and where. Until the person says, each repo has its own account's,
 * as before.
 */
export function createGitHubAccounts({ file, tools, now = Date.now }: { file: string; tools: Pick<Tools, "known" | "status" | "signIn" | "signInFor" | "link" | "may" | "reach" | "ownerOf" | "share" | "onSignIn">; now?: () => number }) {
  const read = async (): Promise<Kept> => {
    const text = await readFile(file, "utf8").catch(() => "{}");
    try {
      return Kept.parse(JSON.parse(text));
    } catch {
      return Kept.parse({});
    }
  };
  let turn: Promise<unknown> = Promise.resolve();
  const keep = (edit: (kept: Kept) => void): Promise<void> => {
    const mine = turn.then(async () => {
      const kept = await read();
      edit(kept);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.new`, JSON.stringify(kept, null, 2), { mode: 0o600 });
      await rename(`${file}.new`, file);
    });
    turn = mine.catch(() => undefined);
    return mine;
  };
  const say = (login: string, more: z.infer<typeof Said>) =>
    keep((kept) => {
      const key = Object.keys(kept.accounts).find((it) => same(it, login)) ?? login;
      kept.accounts[key] = { ...kept.accounts[key], ...more };
    });

  // The browser is back. A new account waits for the person to say who uses it, as any app's does.
  tools.onSignIn(async ({ login, before }) => {
    const at = new Date(now()).toISOString();
    const known = (await read()).accounts;
    const back = Object.entries(known).find(([it]) => same(it, login))?.[1];
    const fresh = !before.some((it) => same(it, login)) || back?.gone;
    await say(login, fresh ? { gone: false, added: at, changed: at, onlyProject: null, usedBy: before.length > 0 ? "you" : undefined } : { changed: at });
  });

  const list = async (): Promise<(ConnectedAppView & { account: string })[]> => {
    const [{ logins, kinds, guessed }, { accounts }] = await Promise.all([tools.known(), read()]);
    const said = (login: string) => Object.entries(accounts).find(([it]) => same(it, login))?.[1];
    // One the person set up and this computer is no longer signed in to stays, to sign in to again.
    const all = [...logins, ...Object.keys(accounts).filter((it) => !logins.some((login) => same(it, login)))].filter((it) => !said(it)?.gone);
    const start = new Date(0).toISOString();
    return all.map((login) => {
      const it = said(login);
      const usedBy = it?.usedBy ?? (all.length === 1 ? "agents" : "you");
      const kindOf = (from: Readonly<Record<string, AccountKind | null>>) => Object.entries(from).find(([name]) => same(name, login))?.[1];
      return {
        id: idOf(login), name: "GitHub", url: GITHUB_URL, account: login, usedBy,
        // A guess tells two people's accounts apart. It says nothing of one made for agents.
        kind: it?.kind ?? kindOf(kinds) ?? (it?.usedBy === "agents" ? "personal" : (kindOf(guessed) ?? null)),
        onlyProject: it?.onlyProject ?? null, listed: true, enabled: true, state: logins.some((one) => same(one, login)) ? "connected" : "needs_signin",
        rules: RULES, abilities: [], addedAt: it?.added ?? start, changedAt: it?.changed ?? it?.added ?? start,
      };
    });
  };
  /** What GitHub said lately, so a chat that's opened again doesn't ask again. */
  const said = new Map<string, { at: number; may: Promise<boolean | null> }>();
  const mayChange = (repo: string, login: string) => {
    const key = `${login} ${repo}`.toLowerCase();
    const had = said.get(key);
    if (had && now() - had.at < MAY_MS) return had.may;
    const may = tools.may(repo, login).then((it) => {
      if (it === null) said.delete(key);
      return it;
    });
    said.set(key, { at: now(), may });
    return may;
  };
  const loginOf = async (id: string) => (await list()).find((it) => it.id === id)?.account ?? null;
  const choices = async () => (await read()).choices;

  const worksAs = async (where: AccountWhere): Promise<WorksAs> => {
    const [accounts, chosen] = await Promise.all([list(), choices()]);
    const { off, account } = pickAccount(accounts, chosen, GITHUB_URL, where);
    if (off) return { wait: "This project doesn't use GitHub. Turn it on in the project's settings." };
    // With one account, whatever this computer uses for the repo is it.
    if (!account || accounts.length === 1) return { login: null };
    return account.state === "connected" ? { login: account.account } : { wait: `${account.account} is signed out of GitHub. Reconnect it in Settings, or pick another account for this chat.` };
  };

  return {
    list,
    choices,
    has: async (id: string) => (await loginOf(id)) !== null,
    async choose(place: AccountPlace, account: string | null | undefined): Promise<boolean> {
      if (account && !(await loginOf(account))) return false;
      await keep((kept) => {
        kept.choices = [...kept.choices.filter((it) => JSON.stringify(it.place) !== JSON.stringify(place)), ...(account === undefined ? [] : [{ place, app: GITHUB_URL, account }])];
      });
      return true;
    },
    async change(id: string, { usedBy, kind, onlyProject }: z.infer<typeof ChangeAppRequest>): Promise<ConnectedAppView | null> {
      const login = await loginOf(id);
      if (!login) return null;
      await say(login, { ...(usedBy ? { usedBy } : {}), ...(kind === undefined ? {} : { kind }), ...(onlyProject === undefined ? {} : { onlyProject }) });
      return (await list()).find((it) => it.id === id) ?? null;
    },
    /** Warpcore stops using it. This computer's own sign-in stays, since git and other apps use it too. */
    async remove(id: string): Promise<boolean> {
      const login = await loginOf(id);
      if (!login) return false;
      const others = (await list()).length > 1;
      await say(login, { gone: true });
      // A project that picked it is left without one: going on as somebody else is never a fallback.
      await keep((kept) => {
        kept.choices = kept.choices.flatMap((it) => (it.account !== id ? [it] : others && it.place.in === "project" ? [{ ...it, account: null }] : []));
      });
      return true;
    },
    /** Opens GitHub's page in the person's browser, with a code to type there. Null: nothing here can. */
    async signIn(): Promise<{ signIn: string; code?: string; opened: true } | null> {
      let { github } = await tools.signIn();
      for (const until = Date.now() + CODE_MS; github.state === "waiting" && !github.code && Date.now() < until; ) {
        await new Promise((done) => setTimeout(done, 100));
        github = (await tools.status()).github;
      }
      return github.state === "waiting" ? { signIn: "https://github.com/login/device", ...(github.code ? { code: github.code } : {}), opened: true } : null;
    },
    async reach(id: string): Promise<ReachResponse | null> {
      const login = await loginOf(id);
      return login ? tools.reach(login) : null;
    },
    worksAs,
    /** The same for the chat to show, with what each account may do there. `all`: of every one, for a list to pick from. */
    async worksOn(repo: string, where: AccountWhere, all: boolean): Promise<WorksAsResponse> {
      const [accounts, chosen, own] = await Promise.all([list(), choices(), tools.ownerOf(repo)]);
      const { off, account } = pickAccount(accounts, chosen, GITHUB_URL, where);
      const usual = own === null ? null : (accounts.find((it) => same(it.account, own)) ?? null);
      // Nothing says whose it is here: its address on GitHub may.
      const owner = usual ?? accounts.find((it) => same(it.account, repo.split("/")[0]!)) ?? null;
      const by = off ? null : (account ?? usual ?? (accounts.length === 1 ? accounts[0]! : null));
      const asked = all ? accounts : accounts.filter((it) => it === by);
      const can = Object.fromEntries(await Promise.all(asked.filter((it) => it.state === "connected").map(async (it) => [it.id, await mayChange(repo, it.account)] as const)));
      return { account: by?.id ?? null, picked: chosen.some((it) => it.place.in === "chat" && it.place.id === where.id), off, can, owner: owner?.state === "connected" ? owner.id : null, grant: null };
    },
    /** Lets an account change a repo that another account here owns. Null: no such account. */
    async share(id: string, repo: string): Promise<boolean | null> {
      const [to, from] = [await loginOf(id), (await tools.ownerOf(repo)) ?? repo.split("/")[0]!];
      if (!to) return null;
      if (same(from, to) || !(await loginOf(idOf(from)))) return false;
      said.clear();
      return tools.share(repo, from, to);
    },
    /** The sign-in for work on a repo, done in a chat or a project. Throws why it has to wait, in words for the person. */
    async signInFor(repo: string, where: AccountWhere): Promise<string | null> {
      const as = await worksAs(where);
      if ("wait" in as) throw new MustWait(as.wait);
      if (!as.login) return tools.signInFor(repo);
      const token = await tools.signInFor(repo, as.login);
      if (!token) throw new MustWait(`${as.login} is signed out of GitHub. Reconnect it in Settings, or pick another account for this chat.`);
      if ((await tools.may(repo, as.login)) === false) throw new MustWait(`${as.login} can't change ${repo}. Share it with that account on GitHub, or pick another account for this chat.`);
      return token;
    },
  };
}
/** Work that waits for the person rather than going on as somebody else. */
export class MustWait extends Error {
  override name = "MustWait";
}
export type GitHubAccounts = ReturnType<typeof createGitHubAccounts>;
