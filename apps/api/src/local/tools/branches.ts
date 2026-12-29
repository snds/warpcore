import { GitHubRepoName, type BranchStanding, type RepoBranch, type RepoBranches } from "@warpcore/contracts/this-computer";
import { z } from "zod";

/** A repo's branches and where each stands, for the chat box's repo chip. Everything here only reads. */

type Git = (args: string[]) => Promise<{ ok: boolean; out: string } | null>;
type Here = { name: string; /** False for what is only this computer's last look at GitHub. */ own: boolean; pushed: boolean; gone: boolean; ahead: number; behind: number; changed: boolean; at: string };
type There = { main: string; branches: { name: string; at: string }[]; pulls: { branch: string; state: BranchStanding; pull: NonNullable<RepoBranch["pull"]>; at: string }[] };

const MOST = 100;
const API_MS = 8_000;
const FIELDS = ["%(refname)", "%(upstream:short)", "%(upstream:track,nobracket)", "%(HEAD)", "%(committerdate:iso-strict)"].join("%09");

/** The branches in the copy on this computer. Null when git couldn't read it. */
export async function branchesHere(git: Git): Promise<Here[] | null> {
  // A repo's own settings can name a program to run for `status`: not for a list.
  const quiet = (args: string[]) => git(["-c", "core.fsmonitor=false", ...args]);
  const [refs, status] = await Promise.all([
    quiet(["for-each-ref", "--sort=-committerdate", `--count=${MOST * 3}`, `--format=${FIELDS}`, "refs/heads", "refs/remotes/origin"]),
    quiet(["status", "--porcelain", "--untracked-files=no", "--ignore-submodules=all"]),
  ]);
  if (!refs?.ok) return null;
  const rows = refs.out.split("\n").filter(Boolean).map((it) => it.split("\t"));
  const remote = new Set(rows.flatMap(([ref = ""]) => (ref.startsWith("refs/remotes/origin/") ? [ref.slice("refs/remotes/origin/".length)] : [])));
  const own = rows.flatMap(([ref = "", upstream = "", track = "", head = "", at = ""]) => {
    if (!ref.startsWith("refs/heads/")) return [];
    const name = ref.slice("refs/heads/".length);
    const count = (word: string) => Number(new RegExp(`${word} (\\d+)`).exec(track)?.[1] ?? 0);
    return [{ name, own: true, pushed: remote.has(name) || upstream !== "", gone: track === "gone", ahead: count("ahead"), behind: count("behind"), changed: head === "*" && Boolean(status?.ok && status.out.trim()), at }];
  });
  const named = new Set(own.map((it) => it.name));
  const others = rows.flatMap(([ref = "", , , , at = ""]) => {
    const name = ref.startsWith("refs/remotes/origin/") ? ref.slice("refs/remotes/origin/".length) : "HEAD";
    return name === "HEAD" || named.has(name) ? [] : [{ name, own: false, pushed: true, gone: false, ahead: 0, behind: 0, changed: false, at }];
  });
  return [...own, ...others];
}

export const Pull = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string().url(),
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  isDraft: z.boolean(),
  mergeable: z.string(),
  mergeStateStatus: z.string(),
  reviewDecision: z.string().nullish(),
  headRefName: z.string(),
  isCrossRepository: z.boolean(),
  closedAt: z.string().nullable(),
  updatedAt: z.string(),
  commits: z.object({ nodes: z.array(z.object({ commit: z.object({ statusCheckRollup: z.object({ state: z.string() }).nullable() }) })) }),
});
const Answer = z.object({
  data: z.object({
    repository: z.object({
      defaultBranchRef: z.object({ name: z.string() }).nullable(),
      refs: z.object({ nodes: z.array(z.object({ name: z.string(), target: z.object({ committedDate: z.string().optional() }).nullable() })) }).nullable(),
      pullRequests: z.object({ nodes: z.array(Pull) }),
    }),
  }),
});
/** What's asked of each pull request: `Pull`, as GitHub writes it. */
export const PULL_FIELDS = "number title url state isDraft mergeable mergeStateStatus reviewDecision headRefName isCrossRepository closedAt updatedAt commits(last:1){nodes{commit{statusCheckRollup{state}}}}";
const QUERY = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{name} refs(refPrefix:"refs/heads/",first:${MOST}){nodes{name target{... on Commit{committedDate}}}} pullRequests(first:50,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${PULL_FIELDS}}}}}`;

export const checksOf = (pull: Pick<z.infer<typeof Pull>, "commits">) => pull.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null;
type PullStanding = Extract<BranchStanding, "conflict" | "failed" | "ready" | "checks" | "open" | "draft" | "merged" | "closed">;

/** Where a pull request stands, the thing most in its way first. */
export function pullStanding(it: Pick<z.infer<typeof Pull>, "state" | "isDraft" | "mergeable" | "mergeStateStatus"> & { checks: string | null }): PullStanding {
  if (it.state === "MERGED") return "merged";
  if (it.state === "CLOSED") return "closed";
  if (it.mergeable === "CONFLICTING") return "conflict";
  if (it.checks === "FAILURE" || it.checks === "ERROR") return "failed";
  if (it.checks === "PENDING" || it.checks === "EXPECTED") return "checks";
  if (it.isDraft) return "draft";
  return it.mergeStateStatus === "CLEAN" ? "ready" : "open";
}

/** Its branches and newest pull requests, as GitHub has them now. Null when it didn't answer. */
export async function branchesOnGitHub(repo: string, token: string, fetchFn: typeof fetch): Promise<There | null> {
  const [owner, name] = repo.split("/");
  try {
    const response = await fetchFn("https://api.github.com/graphql", {
      method: "POST",
      redirect: "error",
      headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": "warpcore", "content-type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { owner, name } }),
      signal: AbortSignal.timeout(API_MS),
    });
    if (!response.ok) return null;
    const { repository: it } = Answer.parse(await response.json()).data;
    return {
      main: it.defaultBranchRef?.name ?? "main",
      branches: (it.refs?.nodes ?? []).map((ref) => ({ name: ref.name, at: ref.target?.committedDate ?? "" })),
      pulls: it.pullRequests.nodes
        // A fork's branch can share a name with one here.
        .filter((pull) => !pull.isCrossRepository)
        .map((pull) => ({
          branch: pull.headRefName,
          state: pullStanding({ ...pull, checks: checksOf(pull) }),
          pull: { number: pull.number, title: pull.title, url: pull.url, endedAt: pull.closedAt },
          at: pull.updatedAt,
        })),
    };
  } catch {
    return null;
  }
}

/** One list from both: main first, then the ones changed last. A merged branch that's gone from GitHub stays only if it's here. */
export function putTogether(repo: string, guess: string, here: Here[] | null, there: There | null): RepoBranches {
  const main = there?.main ?? guess;
  const own = new Map((here ?? []).map((it) => [it.name, it] as const));
  const on = new Map((there?.branches ?? []).map((it) => [it.name, it] as const));
  // Fewer than asked for means that's all of them, so one that isn't listed isn't on GitHub.
  const all = there !== null && there.branches.length < MOST;
  const pulls = new Map<string, There["pulls"][number]>();
  for (const it of there?.pulls ?? []) {
    const had = pulls.get(it.branch);
    const over = (state: BranchStanding) => state === "merged" || state === "closed";
    if (!had || (over(had.state) && !over(it.state))) pulls.set(it.branch, it);
  }
  const names = new Set([main, ...own.keys(), ...on.keys()]);
  const rows = [...names].flatMap((name) => {
    const mine = own.get(name);
    const pushed = on.has(name) || (!all && (mine?.pushed ?? true) && !mine?.gone);
    const pull = name === main ? undefined : pulls.get(name);
    // Deleted on GitHub since this computer last looked.
    if (!pushed && !mine?.own && name !== main) return [];
    const ended = pull?.state === "merged" || pull?.state === "closed";
    const state: BranchStanding =
      name === main ? "main"
      : pull && !ended ? pull.state
      : mine?.changed ? "changed"
      : mine && mine.ahead > 0 ? "unpushed"
      : pull ? pull.state
      : !pushed ? "unpushed"
      : mine && mine.behind > 0 ? "behind"
      : "branch";
    return [{ at: [mine?.at, on.get(name)?.at].filter(Boolean).sort().at(-1) ?? "", row: { name, state, ahead: mine?.ahead ?? 0, behind: mine?.behind ?? 0, pull: pull?.pull ?? null } satisfies RepoBranch }];
  });
  rows.sort((a, b) => Number(b.row.name === main) - Number(a.row.name === main) || Date.parse(b.at || "0") - Date.parse(a.at || "0") || a.row.name.localeCompare(b.row.name));
  return { repo: GitHubRepoName.parse(repo), main, asked: there !== null, branches: rows.slice(0, MOST).map((it) => it.row) };
}
