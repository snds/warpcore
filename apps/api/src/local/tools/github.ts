import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { AccountKind } from "@warpcore/contracts/this-computer";

/**
 * Whose repos are on this computer, from what git, gh and SSH already say. Everything here only reads. A sign-in is
 * asked for when a question needs one, used for that question, and not kept.
 */

/** A repo on this computer. `host` is what its remote names: github.com, or an SSH name that stands for it. */
export type Repo = { repo: string; owner: string; host: string; user: string | null; dir: string };

/** `git@github-work:acme/site.git`, `ssh://git@github.com/acme/site`, `https://ana@github.com/acme/site.git`. */
export function readRemote(url: string, aliases: ReadonlySet<string> = new Set()): Omit<Repo, "dir"> | null {
  const web = /^(https|ssh):\/\/(?:([^@/:]+)(?::[^@/]*)?@)?([^/:]+)(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  const short = web ? null : /^(?:([^@/:]+)@)?([^/:]+):([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  const [user, host, owner, name] = web ? [web[1] === "https" ? web[2] : undefined, web[3], web[4], web[5]] : short ? [undefined, short[2], short[3], short[4]] : [];
  if (!host || !owner || !name || !(/^(www\.|ssh\.)?github\.com$/i.test(host) || aliases.has(host))) return null;
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^[A-Za-z0-9._-]{1,100}$/.test(name)) return null;
  return { repo: `${owner}/${name}`, owner, host: aliases.has(host) ? host : "github.com", user: user ?? null };
}

/** The accounts gh is signed in to, from its `hosts.yml`: only names are read, never what's beside them. */
export function readGhHosts(text: string): string[] {
  const names = new Set<string>();
  let here = false;
  let users: number | null = null;
  let step: number | null = null;
  for (const line of text.split(/\r?\n/)) {
    const [, space = "", key = "", rest = ""] = /^( *)"?([^\s":]+)"?:\s*(.*)$/.exec(line) ?? [];
    if (!key) continue;
    if (space.length === 0) {
      here = key === "github.com";
      users = null;
    } else if (here) {
      if (users !== null && space.length <= users) users = null;
      if (users !== null) {
        step ??= space.length;
        if (space.length === step) names.add(key);
      } else if (key === "users") {
        users = space.length;
        step = null;
      } else if (key === "user" && rest) names.add(rest.replace(/^["']|["']$/g, ""));
    }
  }
  return [...names].filter((it) => /^[A-Za-z0-9-]{1,39}$/.test(it));
}

/** Names in `~/.ssh/config` that stand for github.com, such as `github-work`. */
export function readSshNames(text: string): string[] {
  const names: string[] = [];
  let hosts: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [, key = "", value = ""] = /^\s*([A-Za-z]+)[\s=]+"?(.+?)"?\s*$/.exec(line) ?? [];
    if (/^host$/i.test(key)) hosts = value.split(/\s+/).filter((it) => /^[\w.-]+$/.test(it) && !/^(www\.|ssh\.)?github\.com$/i.test(it));
    else if (/^match$/i.test(key)) hosts = [];
    else if (/^hostname$/i.test(key) && /^(ssh\.)?github\.com$/i.test(value)) names.push(...hosts);
  }
  return names;
}

/** The one of them gh and git use by themselves. */
export function readGhActive(text: string): string | null {
  const block = /^"?github\.com"?:[^\n]*\n((?:[ \t]+[^\n]*(?:\n|$))*)/m.exec(text)?.[1] ?? "";
  // At the block's own depth: an account may hold anything below that.
  const deep = /^[ \t]+/.exec(block)?.[0] ?? "";
  return new RegExp(`^${deep}user:\\s*["']?([A-Za-z0-9-]{1,39})["']?\\s*$`, "m").exec(block)?.[1] ?? null;
}

/** `includeIf.gitdir:~/Work/.path` lines, as folders and the settings file each one uses. */
export function readIncludes(text: string, home = homedir()): { dir: string; file: string }[] {
  const place = (path: string) => resolve(home, path.replace(/^~(?=\/|\\|$)/, home));
  return text.split("\n").flatMap((line) => {
    const [, dir, file] = /^includeif\.gitdir(?:\/i)?:(.+?)\.path\s+(.+)$/i.exec(line.trim()) ?? [];
    return dir && file ? [{ dir: place(dir.replace(/[/\\]?\**$/, "")), file: place(file) }] : [];
  });
}

const SKIPPED = new Set(["node_modules", "Library", "Applications", "Pictures", "Music", "Movies", "Videos", "Photos Library.photoslibrary", "vendor", "target", "dist", "build", "venv", "AppData"]);
const USUAL = ["Projects", "projects", "Developer", "Code", "code", "src", "dev", "git", "repos", "Repos", "GitHub", "Work", "work", "Documents", "Desktop", "workspace"];
const MAX_REPOS = 400;
const DEEP = 4;

/** The GitHub repos in the usual places, read from each one's `.git/config`. Gives up quietly at a limit or a deadline. */
export async function findRepos({ home = homedir(), more = [], aliases, limit = 6_000 }: { home?: string; more?: string[]; aliases: ReadonlySet<string>; limit?: number }): Promise<Repo[]> {
  const until = Date.now() + limit;
  const seen = new Set<string>();
  const found: Repo[] = [];
  let level = [...new Set([...more, ...USUAL.map((it) => join(home, it))])];
  for (let depth = 0; depth <= DEEP && level.length > 0; depth++) {
    const next: string[] = [];
    // A few at a time: a slow disk isn't flooded, and one slow folder doesn't hold up the rest.
    for (let at = 0; at < level.length && found.length < MAX_REPOS && Date.now() < until; at += 32) {
      await Promise.all(
        level.slice(at, at + 32).map(async (dir) => {
          const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
          if (entries.some((it) => it.name === ".git" && it.isDirectory())) {
            const config = await readFile(join(dir, ".git", "config"), "utf8").catch(() => "");
            const url = /\[remote "origin"\][^[]*?\n\s*url\s*=\s*(\S+)/.exec(config)?.[1];
            const it = url ? readRemote(url, aliases) : null;
            // A disk that ignores case shows `Code` and `code` as two folders.
            const key = dir.toLowerCase();
            if (it && !seen.has(key)) found.push({ ...it, dir });
            seen.add(key);
            return;
          }
          for (const it of entries) if (it.isDirectory() && !it.name.startsWith(".") && !SKIPPED.has(it.name)) next.push(join(dir, it.name));
        }),
      );
    }
    level = next;
  }
  return found.sort((a, b) => a.dir.localeCompare(b.dir));
}

export type Signals = {
  accounts: readonly string[];
  /** Folders whose git settings name an account. */
  folders: readonly { dir: string; login: string }[];
  /** SSH names, and the account each signs in as. */
  names: ReadonlyMap<string, string>;
  /** For an owner that is no account here: which accounts may push to its repos. */
  access: ReadonlyMap<string, readonly string[]>;
  /** What the person picked: always first. */
  chosen: Readonly<Record<string, string>>;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const inside = (dir: string, folder: string) => dir === folder || dir.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/**
 * The account a repo belongs to, from the surest sign to the least: what the person said, what its address says, its
 * folder's git settings, its owner, and who may push to it. Null when nothing says, or two accounts could.
 */
export function accountFor(it: Repo, { accounts, folders, names, access, chosen }: Signals): string | null {
  const known = (login: string | null | undefined) => (login && accounts.find((account) => same(account, login))) || null;
  const picked = known(chosen[it.repo]);
  if (picked) return picked;
  const said = known(names.get(it.host)) ?? known(it.user);
  if (said) return said;
  // The deepest folder's settings are the ones git uses.
  const folder = folders.filter((f) => inside(it.dir, f.dir)).sort((a, b) => b.dir.length - a.dir.length)[0];
  const settled = known(folder?.login) ?? known(it.owner);
  if (settled) return settled;
  const may = access.get(it.owner.toLowerCase()) ?? [];
  if (may.length === 1) return known(may[0]);
  // With one account, it's the one git uses for everything.
  return accounts.length === 1 ? accounts[0]! : null;
}

const WORK = /(^|[^a-z])(work|job|office|company|clients?|corp|employer)([^a-z]|$)/i;

/** Which account is for work. The personal one mostly holds repos of its own; a work one mostly holds a company's. */
export function kindsOf(accounts: readonly { login: string; repos: readonly Repo[] }[], chosen: Readonly<Record<string, AccountKind>>): Record<string, AccountKind | null> {
  if (accounts.length < 2) return Object.fromEntries(accounts.map(({ login }) => [login, null]));
  const own = ({ login, repos }: (typeof accounts)[number]) => {
    const mine = repos.filter((it) => same(it.owner, login)).length / Math.max(repos.length, 1);
    const words = WORK.test(login) || repos.some((it) => WORK.test(basename(dirname(it.dir))));
    return mine - (words ? 1 : 0);
  };
  const personal = [...accounts].sort((a, b) => own(b) - own(a))[0]!.login;
  return Object.fromEntries(accounts.map(({ login }) => [login, chosen[login] ?? (login === personal ? "personal" : "work")]));
}
