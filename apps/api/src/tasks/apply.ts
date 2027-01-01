import { z } from "zod";

/**
 * w4-06: applying an approved diff, outside the VM, with a token only the server holds. The diff came
 * from a program working on untrusted content, so it's parsed strictly, applied only where its context
 * matches exactly, and limited to text files inside the repo.
 *
 * Which conduct a repo gets comes from its owner's context profile (the workspace's
 * `delivery-playbooks/context-remotes.json`): `personal-solo` owners may have the branch pushed to the
 * base branch; everyone else, unknown owners included, gets a branch and a pull request, and the base
 * branch is never touched.
 */

export type RepoProfile = "personal-solo" | "centric-engineering";
export type Conduct = "push" | "pull_request";
export type RepoRef = { owner: string; repo: string };

/** `https://github.com/owner/repo(.git)` only. Anything else can't be applied to yet. */
export function githubRepo(remote: string): RepoRef | null {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(remote.trim());
  if (!match || match[2] === "." || match[2] === "..") return null;
  return { owner: match[1]!, repo: match[2]! };
}

/** An unknown owner is treated as someone else's: a pull request, never a push. */
export function profileFor(repo: RepoRef, personalOwners: readonly string[]): RepoProfile {
  return personalOwners.some((owner) => owner.toLowerCase() === repo.owner.toLowerCase()) ? "personal-solo" : "centric-engineering";
}

export const conductFor = (profile: RepoProfile): Conduct => (profile === "personal-solo" ? "push" : "pull_request");

// ---------------------------------------------------------------------------------------------
// The diff

type Hunk = { oldStart: number; oldCount: number; lines: { kind: " " | "-" | "+"; text: string }[]; noNewlineOld: boolean; noNewlineNew: boolean };
export type FilePatch = { change: "added" | "modified" | "deleted" | "renamed"; path: string; fromPath: string; mode: string; hunks: Hunk[] };

export class PatchError extends Error {
  override name = "PatchError";
}

const MAX_FILES = 300;
const MAX_FILE_BYTES = 1_000_000;

/** A path inside the repo, and never in git's own folder. */
function safePath(path: string): string {
  if (!path || path.length > 4096 || path.startsWith("/") || path.includes("\\") || path.includes("\u0000") || /^[A-Za-z]:/.test(path)) throw new PatchError("A changed file's path isn't inside the repo.");
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..") || parts.some((part) => part.toLowerCase() === ".git")) throw new PatchError("A changed file's path isn't inside the repo.");
  return path;
}

const MODES = new Set(["100644", "100755"]);

/** `git diff`'s output for text files. Binary files, symlinks and submodules are refused. */
export function parsePatch(diff: string): FilePatch[] {
  const files: FilePatch[] = [];
  const blocks = diff.split(/^(?=diff --git )/m).filter((block) => block.startsWith("diff --git "));
  if (blocks.length === 0) throw new PatchError("There are no changes to apply.");
  if (blocks.length > MAX_FILES) throw new PatchError(`More than ${MAX_FILES} files changed, which is too many to apply here.`);

  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.at(-1) === "") lines.pop();
    const header = /^diff --git a\/(.+?) b\/(.+)$/.exec(lines[0]!);
    if (!header) throw new PatchError("A part of the diff couldn't be read.");
    let fromPath = header[1]!;
    let path = header[2]!;
    let change: FilePatch["change"] = "modified";
    let mode = "100644";
    let at = 1;
    for (; at < lines.length && !lines[at]!.startsWith("@@"); at++) {
      const line = lines[at]!;
      let m: RegExpExecArray | null;
      if ((m = /^new file mode (\d+)$/.exec(line))) {
        change = "added";
        mode = m[1]!;
      } else if ((m = /^deleted file mode (\d+)$/.exec(line))) {
        change = "deleted";
        mode = m[1]!;
      } else if ((m = /^new mode (\d+)$/.exec(line))) mode = m[1]!;
      else if ((m = /^index [0-9a-f]+\.\.[0-9a-f]+ (\d+)$/.exec(line))) mode = m[1]!;
      else if ((m = /^rename from (.+)$/.exec(line))) {
        change = "renamed";
        fromPath = m[1]!;
      } else if ((m = /^rename to (.+)$/.exec(line))) path = m[1]!;
      else if (/^(Binary files|GIT binary patch)/.test(line)) throw new PatchError("A binary file changed, which can't be applied here yet. Save the patch to apply it yourself.");
      else if (/^(old mode|index |--- |\+\+\+ |similarity index|dissimilarity index|copy from|copy to)/.test(line)) continue;
      else throw new PatchError("A part of the diff couldn't be read.");
    }
    if (!MODES.has(mode)) throw new PatchError("Only ordinary files can be applied here: no links or submodules.");

    const hunks: Hunk[] = [];
    while (at < lines.length) {
      const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[at]!);
      if (!head) throw new PatchError("A part of the diff couldn't be read.");
      const hunk: Hunk = { oldStart: Number(head[1]), oldCount: head[2] === undefined ? 1 : Number(head[2]), lines: [], noNewlineOld: false, noNewlineNew: false };
      let oldLeft = hunk.oldCount;
      let newLeft = head[4] === undefined ? 1 : Number(head[4]);
      at++;
      while (at < lines.length && (oldLeft > 0 || newLeft > 0 || lines[at]!.startsWith("\\"))) {
        const line = lines[at]!;
        if (line.startsWith("\\")) {
          const previous = hunk.lines.at(-1);
          if (!previous) throw new PatchError("A part of the diff couldn't be read.");
          if (previous.kind !== "+") hunk.noNewlineOld = true;
          if (previous.kind !== "-") hunk.noNewlineNew = true;
          at++;
          continue;
        }
        const kind = line[0];
        if (kind !== " " && kind !== "-" && kind !== "+") throw new PatchError("A part of the diff couldn't be read.");
        hunk.lines.push({ kind, text: line.slice(1) });
        if (kind !== "+") oldLeft--;
        if (kind !== "-") newLeft--;
        at++;
      }
      if (oldLeft !== 0 || newLeft !== 0) throw new PatchError("A part of the diff couldn't be read.");
      hunks.push(hunk);
    }
    files.push({ change, path: safePath(path), fromPath: safePath(fromPath), mode, hunks });
  }
  return files;
}

/** Applies one file's hunks where their context matches exactly, or refuses. `null` text is a file that doesn't exist. */
export function applyHunks(original: string | null, patch: FilePatch): string | null {
  if (patch.change === "deleted") return null;
  const source = original ?? "";
  const lines = source === "" ? [] : source.replace(/\n$/, "").split("\n");
  const out: string[] = [];
  let cursor = 0;
  // A diff only says so when a file ends without one, on the line it touches.
  let finalNewline = original === null || source === "" || source.endsWith("\n");
  for (const hunk of patch.hunks) {
    const start = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1;
    if (start < cursor || start > lines.length) throw new PatchError(`The changes to ${patch.path} no longer fit it: its branch has moved on.`);
    out.push(...lines.slice(cursor, start));
    let at = start;
    for (const line of hunk.lines) {
      if (line.kind === "+") {
        out.push(line.text);
        continue;
      }
      if (lines[at] !== line.text) throw new PatchError(`The changes to ${patch.path} no longer fit it: its branch has moved on.`);
      if (line.kind === " ") out.push(line.text);
      at++;
    }
    cursor = at;
    if (hunk.noNewlineNew) finalNewline = false;
    else if (hunk.noNewlineOld) finalNewline = true;
  }
  out.push(...lines.slice(cursor));
  if (out.length === 0) return "";
  return out.join("\n") + (finalNewline ? "\n" : "");
}

// ---------------------------------------------------------------------------------------------
// GitHub

export class GitHubError extends Error {
  override name = "GitHubError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const REFUSED = "GitHub refused Warpcore's sign-in for this repo.";
export const NO_SIGN_IN = "Sign in to GitHub in Settings, or save the patch to apply it yourself.";

const Sha = z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/) });
const RefBody = z.object({ object: Sha });
const CommitBody = z.object({ sha: z.string(), tree: Sha });
const ContentBody = z.object({ type: z.literal("file"), encoding: z.literal("base64"), content: z.string(), size: z.number() });
const TreeBody = z.object({ truncated: z.boolean(), tree: z.array(z.object({ path: z.string(), type: z.string() })) });
const PullBody = z.object({ html_url: z.string().url(), number: z.number() });

const HELD_MS = 60_000;
/** One Accept asks GitHub many things. The sign-in is looked up once for all of them, and kept in memory only that long. */
export function heldBriefly(find: (repo: string) => Promise<string | null>): (repo: string) => Promise<string | null> {
  const held = new Map<string, Promise<string | null>>();
  return (repo) => {
    const known = held.get(repo);
    if (known) return known;
    const asked = find(repo).catch(() => null);
    held.set(repo, asked);
    setTimeout(() => held.delete(repo), HELD_MS).unref();
    // None found: the next try looks again, since the person may have signed in.
    void asked.then((token) => token === null && held.delete(repo));
    return asked;
  };
}

/** Just what applying needs, through GitHub's REST API. The token never leaves this object. */
export function createGitHub(config: { token: string | ((repo: string) => Promise<string | null>); apiUrl?: string }, fetchFn: typeof fetch = fetch) {
  const base = (config.apiUrl ?? "https://api.github.com").replace(/\/$/, "");
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> => {
    let response: Response;
    // On one computer, each repo has the account that may push to it.
    const token = typeof config.token === "string" ? config.token : await config.token(path.split("/").slice(2, 4).map(decodeURIComponent).join("/"));
    if (!token) throw new GitHubError(0, NO_SIGN_IN);
    try {
      response = await fetchFn(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new GitHubError(0, "GitHub couldn't be reached.");
    }
    const json = await response.json().catch(() => null);
    return { status: response.status, json };
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const result = await call(method, path, body);
    if (result.status === 401 || result.status === 403) throw new GitHubError(result.status, REFUSED);
    if (result.status === 404) throw new GitHubError(404, "GitHub couldn't find the repo or branch, or the token can't see it.");
    if (result.status >= 300) throw new GitHubError(result.status, `GitHub refused the change (${result.status}).`);
    return result.json;
  };
  const repoPath = (r: RepoRef) => `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}`;
  const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

  return {
    async headOf(r: RepoRef, branch: string) {
      return RefBody.parse(await ok("GET", `${repoPath(r)}/git/ref/heads/${encodePath(branch)}`)).object.sha;
    },
    async treeOf(r: RepoRef, commit: string) {
      return CommitBody.parse(await ok("GET", `${repoPath(r)}/git/commits/${commit}`)).tree.sha;
    },
    /** Null when there's no such file there. */
    async fileAt(r: RepoRef, path: string, commit: string): Promise<string | null> {
      const result = await call("GET", `${repoPath(r)}/contents/${encodePath(path)}?ref=${commit}`);
      if (result.status === 404) return null;
      if (result.status === 401 || result.status === 403) throw new GitHubError(result.status, REFUSED);
      if (result.status >= 300) throw new GitHubError(result.status, `GitHub refused the change (${result.status}).`);
      const parsed = ContentBody.safeParse(result.json);
      if (!parsed.success) throw new PatchError(`${path} isn't an ordinary file in the repo.`);
      if (parsed.data.size > MAX_FILE_BYTES) throw new PatchError(`${path} is too large to change here.`);
      const bytes = Buffer.from(parsed.data.content, "base64");
      const text = bytes.toString("utf8");
      if (!Buffer.from(text, "utf8").equals(bytes)) throw new PatchError(`${path} isn't UTF-8 text, so it can't be changed here.`);
      return text;
    },
    /** Every file's path at a branch, up to `most`. */
    async paths(r: RepoRef, branch: string, most: number): Promise<{ files: string[]; more: boolean }> {
      const it = TreeBody.parse(await ok("GET", `${repoPath(r)}/git/trees/${encodeURIComponent(branch)}?recursive=1`));
      const files = it.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path);
      return { files: files.slice(0, most), more: it.truncated || files.length > most };
    },
    async blob(r: RepoRef, text: string) {
      return Sha.parse(await ok("POST", `${repoPath(r)}/git/blobs`, { content: Buffer.from(text, "utf8").toString("base64"), encoding: "base64" })).sha;
    },
    async tree(r: RepoRef, baseTree: string, entries: { path: string; mode: string; sha: string | null }[]) {
      return Sha.parse(await ok("POST", `${repoPath(r)}/git/trees`, { base_tree: baseTree, tree: entries.map((e) => ({ path: e.path, mode: e.mode, type: "blob", sha: e.sha })) })).sha;
    },
    async commit(r: RepoRef, message: string, tree: string, parent: string) {
      return Sha.parse(await ok("POST", `${repoPath(r)}/git/commits`, { message, tree, parents: [parent] })).sha;
    },
    async createBranch(r: RepoRef, branch: string, sha: string) {
      await ok("POST", `${repoPath(r)}/git/refs`, { ref: `refs/heads/${branch}`, sha });
    },
    /** Fast-forward only. False if the branch moved, so nothing is overwritten. */
    async fastForward(r: RepoRef, branch: string, sha: string): Promise<boolean> {
      const result = await call("PATCH", `${repoPath(r)}/git/refs/heads/${encodePath(branch)}`, { sha, force: false });
      if (result.status === 422 || result.status === 409) return false;
      if (result.status === 401 || result.status === 403) throw new GitHubError(result.status, REFUSED);
      if (result.status >= 300) throw new GitHubError(result.status, `GitHub refused the change (${result.status}).`);
      return true;
    },
    /** How many commits `branch` has gained since `sha`. */
    async aheadOf(r: RepoRef, sha: string, branch: string): Promise<number> {
      return z.object({ ahead_by: z.number().int().nonnegative() }).parse(await ok("GET", `${repoPath(r)}/compare/${sha}...${encodePath(branch)}`)).ahead_by;
    },
    /** A branch's open pull request. */
    async openPull(r: RepoRef, branch: string): Promise<string | null> {
      const query = new URLSearchParams({ state: "open", head: `${r.owner}:${branch}` });
      return z.array(PullBody).parse(await ok("GET", `${repoPath(r)}/pulls?${query}`))[0]?.html_url ?? null;
    },
    async pullRequest(r: RepoRef, input: { title: string; head: string; base: string; body: string }) {
      return PullBody.parse(await ok("POST", `${repoPath(r)}/pulls`, input)).html_url;
    },
  };
}
export type GitHub = ReturnType<typeof createGitHub>;

// ---------------------------------------------------------------------------------------------
// Accept

export type Applied = { how: Conduct; branch: string; url: string };
export type ApplyTask = { id: string; ownerSub?: string; title: string; instructions: string; repoRemote: string | null; repoBaseRef: string | null; /** The chat and project it's for, which may have an account of their own. */ sessionId?: string | null; projectId?: string | null; /** Set for an undo, whose work has a branch already. */ branch?: string };

export const NO_TOKEN = "Accept needs a GitHub token on the server. Save the patch to apply it yourself.";
export const NO_REPO = "This work has no repo, so its files stay with it. Save them, or mark it done.";
export const ALL_LEFT_OUT = "Every file is left out, so nothing would land. Put one back, or reject the changes.";
export const NOT_GITHUB = "Only GitHub repos can take changes from here yet. Save the patch to apply it yourself.";

/**
 * Applies an approved diff as a commit on a new branch, then pushes it to the base branch (personal
 * repos, fast-forward only) or opens a pull request (everyone else, and a personal repo whose branch
 * moved). Without a token it says why it can't, and does nothing.
 */
export function createApplier(options: { github: GitHub | null; /** GitHub as the account a task works as. Throws why it has to wait. */ as?: (task: ApplyTask, repo: RepoRef) => Promise<GitHub>; personalOwners: readonly string[] }) {
  const { github } = options;
  return {
    /** Null if Accept can apply this task's changes; otherwise why not. */
    blockedFor(task: Pick<ApplyTask, "repoRemote">): string | null {
      if (!task.repoRemote) return NO_REPO;
      if (!github) return NO_TOKEN;
      return githubRepo(task.repoRemote) ? null : NOT_GITHUB;
    },

    conductFor(task: Pick<ApplyTask, "repoRemote">): Conduct | null {
      const repo = task.repoRemote ? githubRepo(task.repoRemote) : null;
      return repo ? conductFor(profileFor(repo, options.personalOwners)) : null;
    },

    /** `leaveOut`: paths the person took out at review; the rest lands as one commit. */
    /**
     * Where the base branch is now, for a task that's starting, so its review can say how far the branch moved
     * since (pi-desktop's ↓N). Null when it can't be known: no token, no repo, off GitHub, or GitHub didn't answer.
     */
    async baseHead(task: Pick<ApplyTask, "repoRemote" | "repoBaseRef">): Promise<string | null> {
      const repo = task.repoRemote ? githubRepo(task.repoRemote) : null;
      if (!github || !repo || !task.repoBaseRef) return null;
      return github.headOf(repo, task.repoBaseRef).catch(() => null);
    },
    /** Commits on the base branch since `sha`, or null when that can't be known. */
    async behind(task: Pick<ApplyTask, "repoRemote" | "repoBaseRef">, sha: string): Promise<number | null> {
      const repo = task.repoRemote ? githubRepo(task.repoRemote) : null;
      if (!github || !repo || !task.repoBaseRef) return null;
      return github.aheadOf(repo, sha, task.repoBaseRef).catch(() => null);
    },
    async apply(task: ApplyTask, diff: string, leaveOut: readonly string[] = [], as?: "pull_request"): Promise<Applied> {
      if (!task.repoRemote || !task.repoBaseRef) throw new PatchError(NO_REPO);
      const repo = githubRepo(task.repoRemote);
      if (!github) throw new PatchError(NO_TOKEN);
      if (!repo) throw new PatchError(NOT_GITHUB);
      const hub = options.as ? await options.as(task, repo) : github;
      const conduct = as ?? conductFor(profileFor(repo, options.personalOwners));
      const out = new Set(leaveOut);
      const files = parsePatch(diff).filter((file) => !out.has(file.path) && !out.has(file.fromPath));
      if (files.length === 0) throw new PatchError(ALL_LEFT_OUT);

      const head = await hub.headOf(repo, task.repoBaseRef);
      const baseTree = await hub.treeOf(repo, head);
      const entries: { path: string; mode: string; sha: string | null }[] = [];
      for (const file of files) {
        const before = file.change === "added" ? null : await hub.fileAt(repo, file.fromPath, head);
        if (file.change !== "added" && before === null) throw new PatchError(`${file.fromPath} isn't in the repo any more: its branch has moved on.`);
        if (file.change === "added" && (await hub.fileAt(repo, file.path, head)) !== null) throw new PatchError(`${file.path} already exists: its branch has moved on.`);
        const after = applyHunks(before, file);
        if (file.change === "renamed" || file.change === "deleted") entries.push({ path: file.fromPath, mode: file.mode, sha: null });
        if (after !== null) entries.push({ path: file.path, mode: file.mode, sha: await hub.blob(repo, after) });
      }
      const tree = await hub.tree(repo, baseTree, entries);
      const message = `${task.title}\n\nMade by a Warpcore task (${task.id}) and approved in the app.`;
      const commit = await hub.commit(repo, message, tree, head);
      const branch = task.branch ?? `warpcore/task-${task.id.slice(0, 8)}`;
      await hub.createBranch(repo, branch, commit);

      if (conduct === "push" && (await hub.fastForward(repo, task.repoBaseRef, commit))) {
        return { how: "push", branch, url: `https://github.com/${repo.owner}/${repo.repo}/commit/${commit}` };
      }
      const url = await hub.pullRequest(repo, {
        title: task.title,
        head: branch,
        base: task.repoBaseRef,
        body: `${task.instructions.slice(0, 4000)}\n\n---\nMade by a Warpcore task and approved in the app. Review before merging.`,
      });
      return { how: "pull_request", branch, url };
    },
  };
}
export type Applier = ReturnType<typeof createApplier>;
