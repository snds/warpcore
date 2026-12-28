import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { openZip } from "../imports/zip";

/**
 * The workspace's own GitHub job, which saves a change for this server (the workspace's skill-order-spec.md, section 5).
 * The server can start it and read its answer. It can't write files: the job checks the change again, and anything new
 * waits for the person to merge it.
 */
const WORKFLOW = "sources-save.yml";
const BRANCH = "sources/approve-";
const PATIENCE_MS = 30_000;
const ANSWER_MAX = 1024 * 1024;

const Result = z.object({
  status: z.enum(["saved", "needs-approval", "stale", "retry", "refused", "unchanged"]),
  why: z.array(z.string()).catch([]),
  link: z.string().startsWith("https://github.com/").optional(),
});
export type SaveResult = z.infer<typeof Result>;
export type SaveRequest = { request_id: string; base: string; change: string; consent: string };

/** `token`: GitHub doesn't take it for this. `away`: no answer, so nothing is known. `failed`: anything else. */
export class JobFailed extends Error {
  constructor(readonly trouble: "token" | "away" | "failed", message: string) {
    super(message);
  }
}

export type SaveJob = {
  /** Throws unless the token can see the job and the pull requests. */
  check(): Promise<void>;
  /** The run that was started. */
  start(ask: SaveRequest): Promise<number>;
  /** Null while it's running, `none` when it ended without an answer: then nothing was saved. */
  answer(run: number): Promise<SaveResult | null | "none">;
  /** What the person did with a change that waits for them. */
  approval(requestId: string): Promise<{ state: "waiting" | "yes" | "no"; link?: string }>;
};

export function gitHubJob(repo: string, token: string, fetchFn: typeof fetch = fetch): SaveJob {
  const ask = async (path: string, init: RequestInit = {}) => {
    const answer = await fetchFn(`https://api.github.com/repos/${repo}${path}`, {
      ...init,
      signal: AbortSignal.timeout(PATIENCE_MS),
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) },
    }).catch((error: unknown) => {
      throw new JobFailed("away", error instanceof Error ? error.message : "no answer");
    });
    if (answer.ok) return answer;
    // GitHub says 403 for a limit too, and that passes by itself.
    const limited = answer.status === 429 || answer.headers.get("x-ratelimit-remaining") === "0" || answer.headers.has("retry-after");
    throw new JobFailed(limited || answer.status >= 500 ? "away" : [401, 403, 404].includes(answer.status) ? "token" : "failed", `GitHub answered ${answer.status} for ${path.split("?")[0]}`);
  };
  const read = async <T>(shape: z.ZodType<T>, path: string, init?: RequestInit): Promise<T> => {
    const it = shape.safeParse(await (await ask(path, init)).json().catch(() => null));
    if (!it.success) throw new JobFailed("failed", `GitHub's answer for ${path.split("?")[0]} wasn't the expected shape`);
    return it.data;
  };

  return {
    check: async () => {
      await ask(`/actions/workflows/${WORKFLOW}`);
      await ask("/pulls?per_page=1");
    },
    start: async (inputs) => {
      const body = JSON.stringify({ ref: "main", inputs, return_run_details: true });
      return (await read(z.object({ workflow_run_id: z.number().int() }), `/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body })).workflow_run_id;
    },
    answer: async (run) => {
      const { status } = await read(z.object({ status: z.string() }), `/actions/runs/${run}`);
      if (status !== "completed") return null;
      const { artifacts } = await read(z.object({ artifacts: z.array(z.object({ id: z.number().int(), name: z.string(), expired: z.boolean(), size_in_bytes: z.number() })) }), `/actions/runs/${run}/artifacts?name=result`);
      const found = artifacts.find((it) => it.name === "result" && !it.expired && it.size_in_bytes <= ANSWER_MAX);
      if (!found) return "none";
      // The download itself is on another host. fetch leaves the token behind when it's sent there.
      const packed = Buffer.from(await (await ask(`/actions/artifacts/${found.id}/zip`)).arrayBuffer());
      const folder = await mkdtemp(join(tmpdir(), "warpcore-save-"));
      try {
        await writeFile(join(folder, "result.zip"), packed);
        const zip = await openZip(join(folder, "result.zip"));
        try {
          const entry = zip.entries.find((it) => it.name === "result.json" && it.size <= ANSWER_MAX);
          const result = Result.safeParse(entry && JSON.parse((await zip.read(entry)).toString("utf8")));
          return result.success ? result.data : "none";
        } finally {
          await zip.close();
        }
      } catch {
        return "none";
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
    approval: async (requestId) => {
      const head = encodeURIComponent(`${repo.split("/")[0]}:${BRANCH}${requestId}`);
      const pulls = await read(z.array(z.object({ state: z.string(), merged_at: z.string().nullable(), html_url: z.string().startsWith("https://github.com/") })), `/pulls?state=all&base=main&head=${head}`);
      if (pulls.some((it) => it.merged_at)) return { state: "yes" };
      const open = pulls.find((it) => it.state === "open");
      if (open) return { state: "waiting", link: open.html_url };
      return { state: pulls.length ? "no" : "waiting" };
    },
  };
}
