import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { AccountKind, GitHubRepoName, type LinkGitHubRequest, type NewRepoRequest, type NewRepoResponse, type RepoBranches, type ReposHere, type ToolsHere } from "@warpcore/contracts/this-computer";
import type { ReachResponse } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import { synapseDataDir } from "../../workspace/find-synapse";
import { command, environment, findProgram, run } from "../models/programs";
import { mainBranch } from "../workspace-projects";
import { branchesHere, branchesOnGitHub, putTogether } from "./branches";
import { accountFor, findRepos, kindsOf, readGhActive, readGhHosts, readIncludes, readSshNames, type Repo } from "./github";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A repo the last look found, and whether its account is the work one. */
const Seen = z.object({ repo: z.string(), dir: z.string(), kind: AccountKind.nullable(), login: z.string().optional() });
export type SeenRepo = z.infer<typeof Seen>;
const Kept = z.object({
  repos: z.record(z.string(), z.string()).default({}),
  kinds: z.record(z.string(), AccountKind).default({}),
  seen: z.array(Seen).default([]),
  /** Who the last look found. */
  logins: z.array(z.string()).default([]),
  guessed: z.record(z.string(), AccountKind.nullable()).default({}),
});
type Kept = z.infer<typeof Kept>;

/** Nothing here may open a window of its own: a look happens without the person asking for it. */
const QUIET = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS: "", GH_PROMPT_DISABLED: "1" };
const SIGN_IN_MS = 10 * 60_000;
const API_MS = 8_000;
const CREATE_MS = 20_000;
const CHANGE_MS = 5 * 60_000;
/** Owners asked about in one look. Past this, the rest ask the person. */
const MAX_OWNERS = 12;

const Repos = z.array(z.object({ full_name: z.string(), permissions: z.object({ push: z.boolean() }).partial().optional() }));
/** GitHub's answer to a new repo, as far as it's read. */
const Made = z.object({ full_name: GitHubRepoName, default_branch: z.string().min(1).max(255) });
/** `taken`: the account has one by that name. `refused`: the sign-in may not make repos. `unknown`: no answer, so it may be there. */
export type NewRepoTrouble = "signed-out" | "taken" | "refused" | "unknown";

export type ToolParts = { find: typeof findProgram; run: typeof run; spawn: typeof spawn; home: string; platform: NodeJS.Platform };

/** The GitHub accounts and the Synapse on this computer, for setup's Tools step. */
export function createTools({ file, synapseOff, fetchFn = fetch, parts }: { file: string; synapseOff: boolean; fetchFn?: typeof fetch; parts?: Partial<ToolParts> }) {
  const { find, run: ask, spawn: start, home, platform } = { find: findProgram, run, spawn, home: homedir(), platform: process.platform, ...parts };
  let github: ToolsHere["github"] = { state: "signed-out", accounts: [], unmatched: [], code: null, canSignIn: false, failed: false };
  let looked = false;
  let looking: Promise<void> | null = null;
  let waiting: ChildProcess | null = null;
  /** The account gh uses by itself, as of the last look. */
  let active: string | null = null;
  let signedIn: (it: { login: string; before: string[] }) => Promise<void> = async () => undefined;

  const read = async (): Promise<Kept> => {
    const text = await readFile(file, "utf8").catch(() => "{}");
    try {
      return Kept.parse(JSON.parse(text));
    } catch {
      return Kept.parse({});
    }
  };
  const keep = async (edit: (kept: Kept) => void) => {
    const kept = await read();
    edit(kept);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.new`, JSON.stringify(kept, null, 2), { mode: 0o600 });
    await rename(`${file}.new`, file);
  };

  /** Without Apple's tools, a Mac's own `git` only opens a window offering to install them. */
  const findGit = async () => {
    const git = await find("git");
    if (platform !== "darwin" || git !== "/usr/bin/git") return git;
    return (await ask("/usr/bin/xcode-select", ["-p"]))?.ok ? git : null;
  };

  const askGitHub = async (path: string, token: string): Promise<Record<string, unknown> | null> => {
    try {
      const response = await fetchFn(`https://api.github.com${path}`, {
        redirect: "error",
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "warpcore" },
        signal: AbortSignal.timeout(API_MS),
      });
      return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };

  const short = (dir: string) => (relative(home, dir).startsWith("..") ? dir : join("~", relative(home, dir)));

  /** What git's own keeper has for github.com. */
  const fromGit = async (git: string, username?: string) => {
    const said = await ask(git, ["credential", "fill"], { input: `protocol=https\nhost=github.com\n${username ? `username=${username}\n` : ""}\n`, env: QUIET });
    return (said?.ok && /^password=(.+)$/m.exec(said.out)?.[1]) || null;
  };

  /** One account's own sign-in, and never another's: git's keeper may answer with whichever it has. */
  const tokenOf = async (login: string): Promise<string | null> => {
    const [gh, git] = [await find("gh"), await findGit()];
    const said = gh ? await ask(gh, ["auth", "token", "--hostname", "github.com", "--user", login], { env: QUIET }) : null;
    const token = (said?.ok && said.out.trim()) || (git ? await fromGit(git, login) : null);
    const who = token ? (await askGitHub("/user", token))?.login : null;
    return token && typeof who === "string" && same(who, login) ? token : null;
  };

  const lookNow = async () => {
    const git = await findGit();
    if (!git) {
      github = { state: "no-git", accounts: [], unmatched: [], code: null, canSignIn: false, failed: false };
      return;
    }
    const gh = await find("gh");
    const text = (path: string) => readFile(path, "utf8").catch(() => "");
    const ghDir = process.env.GH_CONFIG_DIR ?? (platform === "win32" ? join(process.env.APPDATA ?? home, "GitHub CLI") : join(process.env.XDG_CONFIG_HOME ?? join(home, ".config"), "gh"));
    const [hosts, ssh, includes, helpers] = await Promise.all([
      text(join(ghDir, "hosts.yml")),
      text(join(home, ".ssh", "config")),
      ask(git, ["config", "--global", "--get-regexp", "^includeif\\..*\\.path$"]),
      ask(git, ["config", "--get-all", "credential.helper"]),
    ]);

    active = gh ? readGhActive(hosts) : null;

    /** Each account's sign-in, in memory for this look only. */
    const tokens = new Map<string, string | null>();
    const add = (login: string, token: string | null) => {
      const known = [...tokens.keys()].find((it) => it.toLowerCase() === login.toLowerCase());
      if (!known || !tokens.get(known)) tokens.set(known ?? login, token);
    };
    for (const login of gh ? readGhHosts(hosts) : []) {
      const said = await ask(gh!, ["auth", "token", "--hostname", "github.com", "--user", login], { env: QUIET });
      if (said?.ok) add(login, said.out.trim() || null);
    }

    const folders: { dir: string; login: string }[] = [];
    const named = new Set<string>();
    for (const it of readIncludes(includes?.out ?? "", home)) {
      const said = await ask(git, ["config", "--file", it.file, "--get-regexp", "^(credential\\.(https://github\\.com\\.)?username|github\\.user)$"]);
      const login = /\s(\S+)\s*$/m.exec(said?.out ?? "")?.[1];
      if (!login) continue;
      folders.push({ dir: it.dir, login });
      named.add(login);
    }
    for (const username of [undefined, ...named]) {
      const token = await fromGit(git, username);
      const login = token && (await askGitHub("/user", token))?.login;
      if (typeof login === "string") add(login, token);
    }

    const sshNames = readSshNames(ssh);
    const repos = await findRepos({ home, more: folders.map((it) => it.dir), aliases: new Set(sshNames) });

    // SSH says who it signs in as only when asked. That can wake a password app, so it's asked only where it decides something.
    const names = new Map<string, string>();
    const ssh_ = repos.some((it) => sshNames.includes(it.host)) || (tokens.size === 0 && repos.length > 0) ? await find("ssh") : null;
    if (ssh_) {
      const ask_ = [...sshNames.filter((name) => repos.some((it) => it.host === name)), ...(tokens.size === 0 ? ["github.com"] : [])];
      await Promise.all(
        ask_.slice(0, 5).map(async (name) => {
          const said = await ask(ssh_, ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=6", `git@${name}`], { env: QUIET });
          const login = /^Hi ([A-Za-z0-9-]{1,39})!/m.exec(`${said?.out}\n${said?.err}`)?.[1];
          if (!login) return;
          names.set(name, login);
          add(login, null);
        }),
      );
    }

    const accounts = [...tokens.keys()];
    const { repos: chosen, kinds } = await read();
    const signals = { accounts, folders, names, chosen, access: new Map<string, string[]>() };
    if (accounts.length > 1) {
      // One repo of each owner nothing else settles: who may push to it?
      const open = new Map(repos.filter((it) => !accountFor(it, signals)).map((it) => [it.owner.toLowerCase(), it] as const));
      await Promise.all(
        [...open].slice(0, MAX_OWNERS).map(async ([owner, it]) => {
          const may = await Promise.all(
            accounts.map(async (login) => {
              const token = tokens.get(login);
              const permissions = token ? ((await askGitHub(`/repos/${it.repo}`, token))?.permissions as { push?: boolean } | undefined) : undefined;
              return permissions?.push ? [login] : [];
            }),
          );
          signals.access.set(owner, may.flat());
        }),
      );
    }

    const by = accounts.map((login) => ({ login, repos: [] as Repo[] }));
    const unmatched: Repo[] = [];
    for (const it of repos) (by.find(({ login }) => login === accountFor(it, signals))?.repos ?? unmatched).push(it);
    const kind = kindsOf(by, kinds);
    await keep((kept) => {
      kept.logins = accounts;
      kept.guessed = kind;
      kept.seen = by.flatMap<SeenRepo>(({ login, repos: mine }) => mine.map((it) => ({ repo: it.repo, dir: it.dir, kind: kind[login] ?? null, login }))).concat(unmatched.map((it) => ({ repo: it.repo, dir: it.dir, kind: null })));
    }).catch(() => undefined);
    github = {
      state: accounts.length > 0 ? "ready" : "signed-out",
      accounts: by.map(({ login, repos: mine }) => {
        const count = new Map<string, number>();
        for (const it of mine) count.set(dirname(it.dir), (count.get(dirname(it.dir)) ?? 0) + 1);
        const [most] = [...count].sort((a, b) => b[1] - a[1]);
        return { login, kind: kind[login] ?? null, repos: mine.length, folder: most ? short(most[0]) : null };
      }),
      unmatched: accounts.length > 0 ? [...new Map(unmatched.map((it) => [it.repo, { repo: it.repo, folder: short(it.dir) }])).values()].slice(0, 20) : [],
      code: null,
      canSignIn: gh !== null || /manager/.test(helpers?.out ?? ""),
      failed: github.failed && accounts.length === 0,
    };
  };

  const look = (): Promise<void> =>
    (looking ??= (waiting ? Promise.resolve() : lookNow()).then(() => void (looked = true)).finally(() => (looking = null)));

  const status = async (): Promise<ToolsHere> => {
    if (!looked) await look();
    const data = synapseDataDir(platform, process.env, home);
    return { github: waiting ? { ...github, state: "waiting" } : github, synapse: !data || !existsSync(data) ? "missing" : synapseOff ? "off" : "on" };
  };

  const tools = {
    status,
    look: async () => {
      await look();
      return status();
    },

    /** The repos the last look found, from what it kept: asking again could wake a keychain. */
    repos: async (): Promise<SeenRepo[]> => (await read()).seen,

    /** Where a repo is on this computer. */
    folderOf: async (repo: string): Promise<string | null> => (await read()).seen.find((it) => same(it.repo, repo))?.dir ?? null,

    /** Asks git to read something in a repo's folder. */
    git: async (dir: string, args: string[]) => {
      const git = await findGit();
      return git ? ask(git, ["-C", dir, ...args], { env: { ...QUIET, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1" }, most: 8 * 1024 * 1024 }) : null;
    },

    /** The same, for what the person just pressed: git's hooks run, and may take their time. */
    change: async (dir: string, args: string[]) => {
      const git = await findGit();
      return git ? ask(git, ["-C", dir, ...args], { env: QUIET, timeout: CHANGE_MS, most: 8 * 1024 * 1024 }) : null;
    },

    /** The same repos, one row each, for a list to pick from. */
    reposHere: async (): Promise<ReposHere> => {
      const { accounts } = (await status()).github;
      const each = new Map((await read()).seen.map((it) => [it.repo.toLowerCase(), it] as const));
      const repos = await Promise.all([...each.values()].map(async (it) => ({ repo: it.repo, branch: await mainBranch(it.dir), folder: short(it.dir), kind: it.kind })));
      return { repos: repos.sort((a, b) => a.repo.localeCompare(b.repo)), accounts: accounts.map(({ login, kind }) => ({ login, kind })) };
    },

    /** A repo's branches, from the copy here and from GitHub. Either alone will do. */
    branches: async (repo: string): Promise<RepoBranches> => {
      const seen = (await read()).seen.find((it) => same(it.repo, repo));
      const git = seen ? await findGit() : null;
      const [here, there] = await Promise.all([
        git && seen ? branchesHere((args) => ask(git, ["-C", seen.dir, ...args], { env: { ...QUIET, GIT_OPTIONAL_LOCKS: "0" } })) : null,
        tools.signInFor(repo).then((token) => (token ? branchesOnGitHub(repo, token, fetchFn) : null)),
      ]);
      return putTogether(repo, seen ? await mainBranch(seen.dir) : "main", here, there);
    },

    /** Makes a repo in one of the accounts signed in here. Only on the person's own press: it's real, on GitHub. */
    createRepo: async ({ login, name, private: hidden }: NewRepoRequest): Promise<NewRepoResponse | { trouble: NewRepoTrouble }> => {
      const token = await tokenOf(login);
      if (!token) return { trouble: "signed-out" };
      try {
        const response = await fetchFn("https://api.github.com/user/repos", {
          method: "POST",
          redirect: "error",
          headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "warpcore", "content-type": "application/json" },
          body: JSON.stringify({ name, private: hidden, auto_init: true }),
          signal: AbortSignal.timeout(CREATE_MS),
        });
        if (response.status === 422) return { trouble: "taken" };
        if (!response.ok) return { trouble: response.status < 500 ? "refused" : "unknown" };
        const made = Made.parse(await response.json());
        // Whose it is, for the tasks that work in it: it has no copy here to tell from.
        await keep((kept) => void (kept.repos[made.full_name] = login)).catch(() => undefined);
        return { repo: made.full_name, branch: made.default_branch };
      } catch {
        return { trouble: "unknown" };
      }
    },

    /**
     * The sign-in for one repo, for a change the person just accepted: its own account's, or the one this computer
     * uses for GitHub when nothing says. Asked of gh or git each time, never kept in a file.
     */
    signInFor: async (repo: string, as?: string): Promise<string | null> => {
      if (as) return tokenOf(as);
      const login = await tools.ownerOf(repo);
      const [gh, git] = [await find("gh"), await findGit()];
      const said = gh ? await ask(gh, ["auth", "token", "--hostname", "github.com", ...(login ? ["--user", login] : [])], { env: QUIET }) : null;
      return (said?.ok && said.out.trim()) || (git ? ((login && (await fromGit(git, login))) || (login ? null : await fromGit(git))) : null);
    },

    /** The accounts here, without looking again unless nobody has: a chat asks this. */
    known: async (): Promise<{ logins: string[]; kinds: Record<string, AccountKind>; guessed: Record<string, AccountKind | null> }> => {
      const { logins, kinds, guessed } = await read();
      return { logins, kinds, guessed };
    },

    /** The account a repo belongs to here, when something says. */
    ownerOf: async (repo: string): Promise<string | null> => {
      const kept = await read();
      return kept.seen.find((it) => same(it.repo, repo))?.login ?? Object.entries(kept.repos).find(([name]) => same(name, repo))?.[1] ?? null;
    },

    /** Gives an account a say in a repo, from one that owns it, and takes the invitation. Only on the person's own press. */
    share: async (repo: string, from: string, to: string): Promise<boolean> => {
      const [owner, guest] = [await tokenOf(from), await tokenOf(to)];
      if (!owner || !guest) return false;
      const send = async (method: string, path: string, token: string, body?: unknown) =>
        fetchFn(`https://api.github.com${path}`, { method, redirect: "error", headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "warpcore", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(CREATE_MS) });
      try {
        const asked = await send("PUT", `/repos/${repo}/collaborators/${to}`, owner, { permission: "push" });
        // 204: it had a say already.
        if (asked.status === 204) return true;
        const id = asked.ok ? ((await asked.json()) as { id?: unknown }).id : null;
        return typeof id === "number" && (await send("PATCH", `/user/repository_invitations/${id}`, guest)).ok;
      } catch {
        return false;
      }
    },

    /** Whether an account may change a repo. Null: GitHub didn't say. */
    may: async (repo: string, login: string): Promise<boolean | null> => {
      const token = await tokenOf(login);
      if (!token) return null;
      try {
        const response = await fetchFn(`https://api.github.com/repos/${repo}`, { redirect: "error", headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "warpcore" }, signal: AbortSignal.timeout(API_MS) });
        // GitHub says "not found" for a private repo the account can't open.
        if (response.status === 404) return false;
        return response.ok ? ((await response.json()) as { permissions?: { push?: boolean } }).permissions?.push === true : null;
      } catch {
        return null;
      }
    },

    /** The repos an account can open, the last changed first. Null: it isn't signed in, or GitHub didn't answer. */
    reach: async (login: string): Promise<ReachResponse | null> => {
      const token = await tokenOf(login);
      const said = token ? Repos.safeParse(await askGitHub("/user/repos?per_page=100&sort=pushed", token)).data : null;
      return said ? { repos: said.map((it) => ({ repo: it.full_name, change: it.permissions?.push === true })), more: said.length === 100 } : null;
    },

    /** Told once a sign-in is done: whose it was, and who was here before. */
    onSignIn: (listener: typeof signedIn) => void (signedIn = listener),

    link: async (change: LinkGitHubRequest) => {
      await keep((kept) => {
        if ("repo" in change) kept.repos[change.repo] = change.login;
        else Object.assign(kept.kinds, change.kinds);
      });
      await look();
      return status();
    },

    /** gh's own sign-in, or Git Credential Manager's. Either opens the browser and keeps what comes back itself. */
    signIn: async () => {
      if (waiting) return status();
      const [gh, git] = [await find("gh"), await findGit()];
      const it = gh ? command(gh, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"]) : git ? command(git, ["credential-manager", "github", "login", "--browser"]) : null;
      if (!it) return status();
      const [before, usual] = [(await read()).logins, active];
      const child = start(it.file, it.args, { ...it.options, cwd: home, env: environment(), stdio: ["pipe", "pipe", "pipe"] });
      waiting = child;
      github = { ...github, code: null, failed: false };
      const timer = setTimeout(() => child.kill(), SIGN_IN_MS);
      const heard = (data: Buffer) => {
        const code = /\b[0-9A-F]{4}-[0-9A-F]{4}\b/.exec(data.toString())?.[0];
        if (code) github = { ...github, code };
        // "Press Enter to open github.com in your browser"
        child.stdin?.write("\n");
      };
      child.stdin?.on("error", () => undefined);
      child.stdout?.on("data", heard);
      child.stderr?.on("data", heard);
      const end = async (ok: boolean) => {
        if (waiting !== child) return;
        clearTimeout(timer);
        waiting = null;
        await looking;
        await look();
        if (ok) {
          const { logins } = await read();
          const login = logins.find((one) => !before.some((had) => same(had, one))) ?? active;
          if (login) await signedIn({ login, before }).catch(() => undefined);
          // gh turns to the newest account. The person's own terminal goes on as it was.
          if (gh && usual && active && !same(usual, active)) await ask(gh, ["auth", "switch", "--hostname", "github.com", "--user", usual], { env: QUIET });
        }
        github = { ...github, failed: !ok && github.accounts.length === 0 };
      };
      child.once("error", () => void end(false));
      child.once("close", (code) => void end(code === 0));
      return status();
    },

    stop: () => void waiting?.kill(),
  };
  return tools;
}
export type Tools = ReturnType<typeof createTools>;
