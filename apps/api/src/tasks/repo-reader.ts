import { githubRepo, type GitHub, type RepoRef } from "./apply";

/**
 * Reads a repo's files, to look through beside a chat: from the copy on this computer where there is one, and else
 * from GitHub. A read that fails is null, never an error: the chat goes on without it.
 */

type Git = (dir: string, args: string[]) => Promise<{ ok: boolean; out: string } | null>;
export type RepoReader = {
  /** Every path at the branch, as last fetched here or as GitHub has it. */
  list(remote: string, branch: string): Promise<{ files: string[]; more: boolean } | null>;
  /** One text file. `at`: a commit, or the branch when that isn't known. */
  text(remote: string, branch: string, path: string, at?: string | null): Promise<string | null>;
};

/** A panel's tree, not a search engine: past this, the rest is on GitHub. */
export const MOST_FILES = 20_000;
export const MAX_TEXT = 1_000_000;
const COMMIT = /^[0-9a-f]{40}$/;

export function createRepoReader({ github, here = null }: { github: GitHub | null; here?: { git: Git; dirOf: (repo: string) => Promise<string | null> } | null }): RepoReader {
  const copyOf = async (repo: RepoRef) => (here ? here.dirOf(`${repo.owner}/${repo.repo}`) : null);
  /** Written out in full, so a branch's name can never be read as an option. */
  const refs = (branch: string) => {
    const name = branch.replace(/^refs\/heads\//, "");
    return [`refs/remotes/origin/${name}`, `refs/heads/${name}`];
  };

  return {
    async list(remote, branch) {
      const repo = githubRepo(remote);
      if (!repo) return null;
      const dir = await copyOf(repo);
      if (dir && here) {
        for (const ref of refs(branch)) {
          const said = await here.git(dir, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", ref]);
          if (!said?.ok) continue;
          const files = said.out.split("\u0000").filter(Boolean);
          return { files: files.slice(0, MOST_FILES), more: files.length > MOST_FILES };
        }
      }
      return github ? github.paths(repo, branch.replace(/^refs\/heads\//, ""), MOST_FILES).catch(() => null) : null;
    },

    async text(remote, branch, path, at = null) {
      const repo = githubRepo(remote);
      if (!repo) return null;
      const commit = at && COMMIT.test(at) ? at : null;
      const dir = await copyOf(repo);
      if (dir && here) {
        for (const ref of commit ? [commit] : refs(branch)) {
          const said = await here.git(dir, ["cat-file", "blob", `${ref}:${path}`]);
          if (said?.ok) return said.out.length > MAX_TEXT || said.out.includes("\u0000") ? null : said.out;
        }
      }
      return github ? github.fileAt(repo, path, commit ?? branch.replace(/^refs\/heads\//, "")).catch(() => null) : null;
    },
  };
}
