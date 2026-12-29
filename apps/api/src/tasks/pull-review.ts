import { createHash } from "node:crypto";
import type { PullReview } from "@warpcore/contracts/pulls";
import { z } from "zod";
import { ownedBy, readCodeOwners } from "./code-owners";
import { PULL_URL } from "./pulls";

/** One pull request, as the person deciding on it needs it: what it changes that's protected, and what stands in its way. */
export type PullReviews = { read: (url: string) => Promise<PullReview | null>; close: (url: string) => Promise<boolean> };

const API_MS = 10_000;
/** GitHub lists 100 files a page. Past this many, the review says so by sending the person to GitHub. */
const PAGES = 10;
const PER_PAGE = 100;
/** Where GitHub looks for the file, in its order. */
const OWNERS_AT = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"];

const Login = z.object({ login: z.string() }).nullable();
const Pull = z.object({ number: z.number(), title: z.string(), html_url: z.string().url(), state: z.string(), merged_at: z.string().nullable(), user: Login, head: z.object({ sha: z.string() }), base: z.object({ ref: z.string(), sha: z.string() }), changed_files: z.number() });
const Files = z.array(z.object({ filename: z.string(), previous_filename: z.string().optional(), additions: z.number(), deletions: z.number() }));
const Reviews = z.array(z.object({ state: z.string(), user: Login, commit_id: z.string().nullable() }));
const Rules = z.array(z.object({ type: z.string(), parameters: z.object({ require_code_owner_review: z.boolean().optional() }).nullish() }));
const Runs = z.object({ total_count: z.number(), check_runs: z.array(z.object({ status: z.string(), conclusion: z.string().nullable() })) });
const Content = z.object({ encoding: z.literal("base64"), content: z.string() });

export function createPullReviews({ token, fetchFn = fetch }: { token: (repo: string) => Promise<string | null>; fetchFn?: typeof fetch }): PullReviews {
  const call = async (repo: string, auth: string, path: string, init: RequestInit = {}) =>
    fetchFn(`https://api.github.com/repos/${repo}${path}`, { ...init, redirect: "error", headers: { authorization: `Bearer ${auth}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "warpcore", ...(init.body ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(API_MS) });
  const found = async (url: string) => {
    const [, repo, number] = PULL_URL.exec(url) ?? [];
    const auth = repo ? await token(repo).catch(() => null) : null;
    return repo && number && auth ? { repo, number, auth } : null;
  };

  return {
    async read(url) {
      const at = await found(url);
      if (!at) return null;
      const get = async <T extends z.ZodType>(shape: T, path: string): Promise<z.infer<T>> => {
        const response = await call(at.repo, at.auth, path);
        if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
        return shape.parse(await response.json());
      };
      try {
        const pull = await get(Pull, `/pulls/${at.number}`);
        const branch = encodeURIComponent(pull.base.ref);
        const pages = Math.min(PAGES, Math.max(1, Math.ceil(pull.changed_files / PER_PAGE)));
        const [files, reviews, rules, runs, owners] = await Promise.all([
          Promise.all(Array.from({ length: pages }, (_, page) => get(Files, `/pulls/${at.number}/files?per_page=${PER_PAGE}&page=${page + 1}`))).then((it) => it.flat()),
          get(Reviews, `/pulls/${at.number}/reviews?per_page=100`),
          // Not every plan has rules, and a repo without them merges by its checks alone.
          get(Rules, `/rules/branches/${branch}`).catch((error: Error) => (/ (403|404)$/.test(error.message) ? [] : Promise.reject(error))),
          get(Runs, `/commits/${pull.head.sha}/check-runs?per_page=100`).catch(() => null),
          // The base branch's list counts, never the pull request's own.
          ownersFile((path) => call(at.repo, at.auth, `/contents/${path}?ref=${pull.base.sha}`)),
        ]);
        const asks = rules.some((it) => it.type === "pull_request" && it.parameters?.require_code_owner_review);
        const listed = asks && owners ? readCodeOwners(owners) : [];
        const groups = new Map<string, PullReview["protected"][number]["files"]>();
        const approvers = new Set<string>();
        let ordinary = Math.max(0, pull.changed_files - files.length);
        for (const file of files) {
          // Moving a file out of a protected place is a change to that place.
          const rule = ownedBy(listed, file.filename) ?? (file.previous_filename ? ownedBy(listed, file.previous_filename) : null);
          if (!rule) {
            ordinary += 1;
            continue;
          }
          for (const it of rule.owners) approvers.add(it);
          const into = groups.get(rule.group) ?? groups.set(rule.group, []).get(rule.group)!;
          into.push({ path: file.filename, url: `${pull.html_url}/files#diff-${createHash("sha256").update(file.filename).digest("hex")}`, additions: file.additions, deletions: file.deletions });
        }
        const state = pull.merged_at ? "merged" : pull.state === "open" ? "open" : "closed";
        const by = (login: string | undefined) => login !== undefined && approvers.has(login.toLowerCase());
        // GitHub marks an approval DISMISSED once the pull request changes, and keeps the commit it was for.
        const last = [...reviews].reverse().find((it) => by(it.user?.login) && ["APPROVED", "DISMISSED", "CHANGES_REQUESTED"].includes(it.state));
        const approved = last?.state === "APPROVED" && last.commit_id === pull.head.sha;
        const before = last && last.state !== "CHANGES_REQUESTED" && last.commit_id && last.commit_id !== pull.head.sha ? last.commit_id : null;
        return {
          number: pull.number,
          title: pull.title,
          url: pull.html_url,
          repo: at.repo,
          state,
          waits: state === "open" && groups.size > 0 && !approved,
          own: by(pull.user?.login),
          changedSince: state === "open" && before ? `${pull.html_url}/files/${before}..${pull.head.sha}` : null,
          protected: [...groups].map(([group, some]) => ({ group, files: some })),
          ordinary,
          checks: checksOf(runs),
        };
      } catch {
        return null;
      }
    },

    async close(url) {
      const at = await found(url);
      if (!at) return false;
      return call(at.repo, at.auth, `/pulls/${at.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed" }) }).then((it) => it.ok, () => false);
    },
  };
}

async function ownersFile(ask: (path: string) => Promise<Response>): Promise<string | null> {
  for (const path of OWNERS_AT) {
    const response = await ask(path);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return Buffer.from(Content.parse(await response.json()).content, "base64").toString("utf8");
  }
  return null;
}

function checksOf(runs: z.infer<typeof Runs> | null): PullReview["checks"] {
  const counted = runs?.check_runs.filter((it) => it.conclusion !== "skipped") ?? [];
  const count = counted.length;
  if (count === 0) return { state: "none", count };
  if (counted.some((it) => it.conclusion && !["success", "neutral"].includes(it.conclusion))) return { state: "failed", count };
  return { state: counted.some((it) => it.status !== "completed") ? "running" : "passed", count };
}
