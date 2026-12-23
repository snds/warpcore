import { readFile, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { ImportProject } from "../../imports/bundle";
import { mainBranch } from "../workspace-projects";
import type { SeenRepo } from "../tools/tools";

export type Place = Pick<ImportProject, "sourceId" | "name" | "description" | "kind" | "repo" | "work">;

const inside = (dir: string, folder: string) => {
  const path = relative(folder, dir);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
};

/** The repo a folder is in: the folder its `.git` is in, which for a worktree is the repo it came from. */
async function repoAbove(dir: string, home: string): Promise<string | null> {
  // A home folder kept in git holds everything, so it says nothing about one chat.
  for (let at = resolve(dir); at !== dirname(at) && at !== home; at = dirname(at)) {
    const git = join(at, ".git");
    const found = await stat(git).catch(() => null);
    if (found?.isDirectory()) return at;
    if (found?.isFile()) {
      const to = /^gitdir:\s*(.+)$/m.exec(await readFile(git, "utf8").catch(() => ""))?.[1]?.trim();
      const main = to && /^(.*)[/\\]\.git[/\\]worktrees[/\\]/.exec(resolve(at, to))?.[1];
      return main || at;
    }
  }
  return null;
}

/**
 * Where a chat's folder puts it: the repo it worked in, else the folder. A repo is personal when an account here that
 * isn't the work one owns it. One nobody here owns says so, and waits for the person to pick it.
 */
export function createPlaces({ home, repos, logins }: { home: string; repos: readonly SeenRepo[]; logins: readonly { login: string; kind: "personal" | "work" | null }[] }) {
  const known = new Map<string, Promise<Place | null>>();
  const find = async (cwd: string): Promise<Place | null> => {
    if (!cwd || !isAbsolute(cwd)) return null;
    const dir = await repoAbove(cwd, home);
    const short = (path: string) => (inside(path, home) ? join("~", relative(home, path)) : path);
    if (!dir) {
      const at = resolve(cwd);
      return { sourceId: `folder:${at}`, name: at === home ? "Home folder" : basename(at) || at, description: short(at), kind: "folder" };
    }
    const seen = repos.find((it) => it.dir.toLowerCase() === dir.toLowerCase());
    const config = seen ? "" : await readFile(join(dir, ".git", "config"), "utf8").catch(() => "");
    const name = seen?.repo ?? /\[remote "origin"\][^[]*?\n\s*url\s*=\s*\S*github[^\s:/]*[:/]([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?\s*(?:\n|$)/.exec(config)?.[1] ?? null;
    if (!name) return { sourceId: `repo:${dir}`, name: basename(dir), description: short(dir), kind: "repo" };
    const owner = name.split("/")[0]!.toLowerCase();
    const mine = logins.find((it) => it.login.toLowerCase() === owner);
    const work: Place["work"] =
      seen?.kind === "work" || mine?.kind === "work"
        ? { guess: "work", why: "Your work account uses it." }
        : seen?.kind === "personal" || mine
          ? { guess: "personal", why: "It's one of your repos." }
          : { guess: "unclear", why: `${name.split("/")[0]} isn't one of your accounts.` };
    return {
      sourceId: `repo:${name.toLowerCase()}`,
      name: name.split("/")[1]!,
      description: name,
      kind: "repo",
      repo: { remote: `https://github.com/${name}`, baseRef: await mainBranch(dir) },
      work,
    };
  };
  return (cwd: string) => {
    const at = known.get(cwd) ?? find(cwd);
    known.set(cwd, at);
    return at;
  };
}
