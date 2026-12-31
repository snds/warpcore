import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { WorkspaceRepo, type WorkspaceRepoTrouble } from "@warpcore/contracts/workspace-repo";
import { readRemote } from "../local/tools/github";
import type { Tools } from "../local/tools/tools";
import type { YourServerLink } from "../local/your-server";
import { JobFailed } from "./job";
import type { WorkspaceRepoPort } from "./routes";

/**
 * Connecting the server's copy of the workspace repo from the desktop app, in one press: this computer knows which repo
 * it is and is signed in to GitHub, so it adds the server's key there. This computer's sign-in never goes to the server.
 */
export type WorkspaceForServer = WorkspaceRepoPort & { /** The workspace's own repo on GitHub, as owner/name. */ offer(): Promise<string | null> };
const PATIENCE_MS = 15_000;

export function createWorkspaceForServer({ dir, tools, server, fetchFn = fetch }: {
  /** The workspace on this computer, or null. */
  dir: string | null;
  tools: Pick<Tools, "repos" | "signInFor" | "git">;
  server: Pick<YourServerLink, "ask">;
  fetchFn?: typeof fetch;
}): WorkspaceForServer {
  /** Its repo on GitHub. Never a work one: that isn't for the person's own server. */
  const offer = async (): Promise<string | null> => {
    if (!dir) return null;
    const seen = (await tools.repos()).find((it) => resolve(it.dir) === resolve(dir));
    if (seen) return seen.kind === "work" ? null : seen.repo;
    const config = await readFile(join(dir, ".git", "config"), "utf8").catch(() => "");
    const url = /\[remote "origin"\][^[]*?\n\s*url\s*=\s*(\S+)/.exec(config)?.[1];
    return (url && readRemote(url)?.repo) || null;
  };
  /** Its list of integrations is here and was never committed. A pull would put the server's over it without a word. */
  const unsaved = async (): Promise<boolean> => {
    if (!dir || !(await readFile(join(dir, "sources.lock")).then(() => true, () => false))) return false;
    const said = await tools.git(dir, ["ls-files", "--", "sources.lock"]);
    return !said?.ok || !said.out.trim();
  };
  const gitHub = async (repo: string, path: string, init: { method?: string; body?: unknown } = {}) => {
    const token = await tools.signInFor(repo);
    if (!token) return null;
    return fetchFn(`https://api.github.com/repos/${repo}/keys${path}`, {
      method: init.method ?? "GET",
      signal: AbortSignal.timeout(PATIENCE_MS),
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    }).catch(() => null);
  };
  const said = (answer: unknown, more: Partial<WorkspaceRepo> = {}): WorkspaceRepo | null => {
    const it = WorkspaceRepo.safeParse(answer);
    return it.success ? { ...it.data, ...more } : null;
  };
  /** GitHub's own form of a key has no name at its end. */
  const bare = (key: string) => key.split(" ").slice(0, 2).join(" ");
  const ask = async (path = "", body?: unknown, method?: string) => said(await server.ask(`/workspace-repo${path}`, body, method));
  const view = async () => {
    const now = await ask();
    return now && now.state !== "on" ? { ...now, offer: await offer() } : now;
  };
  const refuse = async (trouble: WorkspaceRepoTrouble) => said(await view(), { trouble });

  return {
    offer,
    view,
    sync: () => ask("/sync", {}, "POST"),
    // The token goes from the person's page straight through to their server, and isn't kept here.
    saveChanges: async (token) => {
      const now = await ask("/saves", { token }, "POST");
      if (!now) throw new JobFailed("token", "the server turned it down");
      return now;
    },
    stopSaving: () => ask("/saves", undefined, "DELETE"),
    connect: async (repo) => {
      // Only this computer's own workspace: nothing on the page can have a key added anywhere else.
      if ((await offer())?.toLowerCase() !== repo.toLowerCase()) return view();
      if (await unsaved()) return refuse("not-saved");
      const now = await ask("", { repo }, "POST");
      if (!now?.key) return now;
      const added = await gitHub(repo, "", { method: "POST", body: { title: "Warpcore server", key: now.key, read_only: true } });
      if (!added) return refuse("unreachable");
      // 422: it's there already, from a try that stopped halfway.
      if (!added.ok && added.status !== 422) return refuse("cant-add-key");
      return ask("/sync", {}, "POST");
    },
    disconnect: async () => {
      const [was, repo] = [await ask(), await offer()];
      const now = await ask("", undefined, "DELETE");
      if (was?.repo && now?.state === "off" && repo?.toLowerCase() === was.repo.toLowerCase() && was.publicKey) {
        const keys = await gitHub(repo, "?per_page=100");
        const list = keys?.ok ? ((await keys.json().catch(() => [])) as { id?: unknown; key?: unknown }[]) : [];
        const mine = Array.isArray(list) ? list.find((it) => typeof it.key === "string" && bare(it.key) === bare(was.publicKey!)) : undefined;
        if (typeof mine?.id === "number") await gitHub(repo, `/${mine.id}`, { method: "DELETE" });
      }
      return now && { ...now, offer: repo };
    },
  };
}
