import { type FinishHow, type FolderWork, GitHubRepoName } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { createGitHub, GitHubError, githubRepo } from "../../tasks/apply";
import type { Tools } from "../tools/tools";
import { mainBranch } from "../workspace-projects";

export const FinishRequest = z.object({ repo: GitHubRepoName, how: z.enum(["pull_request", "commit", "commit_push"]) }).strict();

/** Why it wasn't finished, in words for the person. What was done before it stays done: a commit isn't taken back. */
export class FinishError extends Error {
  override name = "FinishError";
}

const PULL_MS = 60_000;
const lines = (text: string) => text.split("\n").filter(Boolean);

/** `Update settings.css and 2 more files`, for a commit nobody wrote a message for. */
export function wordsForCommit(files: readonly { code: string; path: string }[]): string {
  const [first] = files;
  if (!first) return "Update files";
  const every = (letter: string) => files.every((it) => it.code.includes(letter));
  const verb = every("A") ? "Add" : every("D") ? "Remove" : every("R") ? "Rename" : "Update";
  const more = files.length - 1;
  return `${verb} ${first.path.split("/").at(-1)}${more ? ` and ${more} more file${more > 1 ? "s" : ""}` : ""}`;
}

/** Letters, digits, and dashes only, so it's a branch name whatever the files are called. */
const branchFor = (message: string) => message.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50).replace(/-$/, "") || "changes";

/**
 * Finishing work in the person's own folder, with their own git: its hooks, its name, and its sign-in. Each part
 * happens only on their press, and nothing here ever forces, rewrites, or throws away.
 */
export function createFinish({ tools, fetchFn = fetch, apiUrl, now = Date.now }: { tools: Pick<Tools, "folderOf" | "git" | "change" | "signInFor">; fetchFn?: typeof fetch; apiUrl?: string; now?: () => number }) {
  const pulls = new Map<string, { at: number; url: string | null }>();
  /** One at a time for a folder: two presses must not make two branches. */
  const busy = new Set<string>();

  const hub = (repo: string) => createGitHub({ token: () => tools.signInFor(repo), ...(apiUrl && { apiUrl }) }, fetchFn);
  const ref = (repo: string) => githubRepo(`https://github.com/${repo}`)!;

  const folder = async (repo: string) => {
    const dir = await tools.folderOf(repo);
    if (!dir) return null;
    const read = async (...args: string[]) => {
      const said = await tools.git(dir, args);
      return said?.ok ? said.out.trimEnd() : null;
    };
    return { dir, read };
  };
  type Folder = NonNullable<Awaited<ReturnType<typeof folder>>>;

  /** The remote that is this repo, by its address. */
  const remoteOf = async ({ read }: Folder, repo: string) => {
    const all = lines((await read("remote", "-v")) ?? "").map((it) => it.split(/\s+/));
    const wanted = repo.toLowerCase();
    return all.find(([, url]) => url?.toLowerCase().replace(/\.git$/, "").replace(":", "/").endsWith(`/${wanted}`))?.[0] ?? "origin";
  };

  const pullOf = async (repo: string, branch: string): Promise<string | null> => {
    const key = `${repo}\n${branch}`;
    const known = pulls.get(key);
    if (known && now() - known.at < PULL_MS) return known.url;
    const url = await hub(repo).openPull(ref(repo), branch).catch(() => null);
    pulls.set(key, { at: now(), url });
    return url;
  };

  const look = async (repo: string, it: Folder): Promise<FolderWork | null> => {
    const [branch, changed, base, remote] = [await it.read("symbolic-ref", "--short", "-q", "HEAD"), await it.read("status", "--porcelain", "-z"), await mainBranch(it.dir), await remoteOf(it, repo)];
    if (changed === null) return null;
    const count = async (...args: string[]) => Number((await it.read("rev-list", "--count", ...args)) ?? 0);
    return {
      branch,
      base,
      // A rename takes two entries, and only its first has a state.
      changed: changed.split("\0").filter((entry) => /^[ MADRCUT?!]{2} /.test(entry)).length,
      ahead: branch ? await count("HEAD", `^refs/remotes/${remote}/${base}`) : 0,
      unsent: branch ? await count("HEAD", "--not", `--remotes=${remote}`) : 0,
      pull: branch && branch !== base ? await pullOf(repo, branch) : null,
    };
  };

  const act = async (repo: string, it: Folder, how: FinishHow): Promise<{ url: string | null }> => {
    const run = async (words: string, ...args: string[]) => {
      const said = await tools.change(it.dir, args);
      if (said?.ok) return;
      // A hook says why in its own words, and the last of them is the point.
      if (args[0] === "push" && /\[rejected\]/.test(said?.err ?? "")) throw new FinishError(`${words} GitHub has newer changes, so bring those in first.`);
      const why = lines(`${said?.out ?? ""}\n${said?.err ?? ""}`).filter((it) => !it.startsWith("hint:")).at(-1)?.replace(/^(error|fatal): /, "").slice(0, 200);
      throw new FinishError(why ? `${words} ${why}` : words);
    };
    const start = await look(repo, it);
    if (!start) throw new FinishError("Git couldn't read this folder.");
    if (!start.branch) throw new FinishError("This folder isn't on a branch. Pick one first.");
    if (await it.read("ls-files", "--unmerged")) throw new FinishError("Finish the merge first.");
    let branch = start.branch;

    // What the person staged is what they mean. With nothing staged, it's everything.
    const staged = async () => {
      const named = (await it.read("diff", "--cached", "--name-status", "-z")) ?? "";
      const parts = named.split("\0").filter(Boolean);
      const files: { code: string; path: string }[] = [];
      for (let at = 0; at < parts.length; ) {
        const code = parts[at]!;
        const moved = /^[RC]/.test(code);
        files.push({ code, path: parts[at + (moved ? 2 : 1)] ?? "" });
        at += moved ? 3 : 2;
      }
      return files;
    };
    let files = await staged();
    if (start.changed > 0 && files.length === 0) {
      await run("Git couldn't add the files.", "add", "-A");
      files = await staged();
    }
    if (files.length === 0 && (how === "commit" || (how === "commit_push" ? start.unsent : start.ahead) === 0)) throw new FinishError("There's nothing to finish.");
    const message = wordsForCommit(files);

    if (how === "pull_request" && branch === start.base) {
      const subject = files.length ? message : ((await it.read("log", "-1", "--format=%s")) ?? "");
      const [name, remote] = [branchFor(subject), await remoteOf(it, repo)];
      const taken = new Set(lines((await it.read("for-each-ref", "--format=%(refname)", "refs/heads", `refs/remotes/${remote}`)) ?? "").map((one) => one.replace(/^refs\/(heads|remotes\/[^/]+)\//, "")));
      branch = name;
      for (let n = 2; taken.has(branch); n++) branch = `${name}-${n}`;
      await run("Git couldn't make a branch.", "switch", "-c", branch);
    }
    if (files.length) await run("Git didn't make the commit.", "commit", "-m", message);
    if (how === "commit") return { url: null };

    const remote = await remoteOf(it, repo);
    await run("The work is committed here, but wasn't pushed.", "push", "-u", remote, `HEAD:refs/heads/${branch}`);
    if (how === "commit_push") return { url: null };

    try {
      const there = await hub(repo).openPull(ref(repo), branch);
      const title = (await it.read("log", "-1", "--format=%s")) || message;
      const commits = lines((await it.read("log", "--format=- %s", "HEAD", `^refs/remotes/${remote}/${start.base}`)) ?? "");
      const url = there ?? (await hub(repo).pullRequest(ref(repo), { title, head: branch, base: start.base, body: commits.length > 1 ? commits.reverse().join("\n") : "" }));
      pulls.set(`${repo}\n${branch}`, { at: now(), url });
      return { url };
    } catch (error) {
      throw new FinishError(`The work is pushed, but has no pull request yet. ${error instanceof GitHubError ? error.message : ""}`.trimEnd());
    }
  };

  return {
    /** Null: the repo has no folder here, or git can't read it. */
    async look(repo: string): Promise<FolderWork | null> {
      const it = await folder(repo);
      return it && look(repo, it);
    },
    async finish(repo: string, how: FinishHow): Promise<{ url: string | null; work: FolderWork | null }> {
      const it = await folder(repo);
      if (!it) throw new FinishError("That repo isn't on this computer.");
      if (busy.has(it.dir)) throw new FinishError("That's being finished already.");
      busy.add(it.dir);
      try {
        const { url } = await act(repo, it, how);
        return { url, work: await look(repo, it) };
      } finally {
        busy.delete(it.dir);
      }
    },
  };
}
export type Finish = ReturnType<typeof createFinish>;
