import type { WorkPull } from "@warpcore/contracts/pulls";
import { z } from "zod";
import { checksOf, Pull, PULL_FIELDS, pullStanding } from "../local/tools/branches";

/**
 * Where the pull requests that work opened stand, for the sidebar. Asked of GitHub at most once a minute, one
 * question per repo. One that merged or closed is never asked about again: it's shown a while longer, then dropped.
 */

type Result = { taskId: string; sessionId: string | null; projectId: string; url: string };
export type PullReader = (results: Result[]) => Promise<WorkPull[]>;
type Known = Pick<WorkPull, "state" | "waits" | "endedAt">;

const ASK_MS = 60_000;
const API_MS = 8_000;
/** How long one that ended still shows. */
const ENDED_MS = 3 * 24 * 60 * 60_000;
/** The newest ones. Past this a sidebar says nothing useful. */
const MOST = 40;
export const PULL_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})\/pull\/(\d{1,9})$/;
const Answer = z.object({ data: z.object({ repository: z.record(z.string(), Pull.nullable()).nullable() }) });

export function createPullReader({ token, fetchFn = fetch, now = Date.now }: { token: (repo: string) => Promise<string | null>; fetchFn?: typeof fetch; now?: () => number }): PullReader {
  const known = new Map<string, Known>();
  const asked = new Map<string, { at: number; done: Promise<void> }>();

  const ask = async (repo: string, numbers: number[]) => {
    const auth = await token(repo).catch(() => null);
    if (!auth) return;
    const [owner, name] = repo.split("/");
    try {
      const response = await fetchFn("https://api.github.com/graphql", {
        method: "POST",
        redirect: "error",
        headers: { authorization: `Bearer ${auth}`, accept: "application/json", "user-agent": "warpcore", "content-type": "application/json" },
        body: JSON.stringify({ query: `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${numbers.map((it) => `p${it}:pullRequest(number:${it}){${PULL_FIELDS}}`).join(" ")}}}`, variables: { owner, name } }),
        signal: AbortSignal.timeout(API_MS),
      });
      if (!response.ok) return;
      for (const pull of Object.values(Answer.parse(await response.json()).data.repository ?? {})) if (pull) {
        const checks = checksOf(pull);
        const state = pullStanding({ ...pull, checks });
        known.set(`${repo}#${pull.number}`, { state, waits: state === "open" && pull.mergeStateStatus === "BLOCKED" && checks === "SUCCESS" && pull.reviewDecision !== "APPROVED", endedAt: pull.closedAt });
      }
    } catch {
      // What was known stands until GitHub answers again.
    }
  };

  return async (results) => {
    const rows = results.flatMap((it) => {
      const [, repo, number] = PULL_URL.exec(it.url) ?? [];
      return repo ? [{ ...it, repo, number: Number(number), key: `${repo}#${number}` }] : [];
    }).slice(0, MOST);
    const open = new Map<string, Set<number>>();
    for (const it of rows) if (!known.get(it.key)?.endedAt) open.set(it.repo, (open.get(it.repo) ?? new Set()).add(it.number));
    await Promise.all(
      [...open].map(([repo, numbers]) => {
        const last = asked.get(repo);
        const fresh = last && now() - last.at < ASK_MS && ![...numbers].some((it) => !known.has(`${repo}#${it}`) && now() - last.at > 5_000);
        if (fresh) return last.done;
        const done = ask(repo, [...numbers]);
        asked.set(repo, { at: now(), done });
        return done;
      }),
    );
    return rows.flatMap(({ repo: _repo, key, ...it }) => {
      const at = known.get(key);
      return at && (!at.endedAt || now() - Date.parse(at.endedAt) < ENDED_MS) ? [{ ...it, ...at }] : [];
    });
  };
}
