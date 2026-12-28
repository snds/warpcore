import { cp, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { type WorkspaceRepo, WorkspaceRepoName, WorkspaceRepoTrouble } from "@warpcore/contracts/workspace-repo";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import type { SourcesEngine } from "../skill-sources/engine";
import type { Sealer } from "../sources/seal";
import { type Git, GitFailed, gitHubAddress, makeKey, withKey } from "./git";
import { mergeLock } from "./merge-lock";

/**
 * The server's own copy of the repo the person keeps their workspace in (Sean, 2026-12-28), brought up to date with
 * GitHub's every few minutes. See docs/workspace-repo.md.
 *
 * It only reads: the server's key can't write, because the person's computers run code from that repo. What's changed
 * here stays here, as commits on top of GitHub's version.
 */
const EVERY_MS = 5 * 60_000;
const LOCK = "sources.lock";
const ROW = "workspace:repo";
const BINDING = "workspace:repo";

const Kept = z.object({
  repo: WorkspaceRepoName,
  publicKey: z.string(),
  /** Sealed with the server's key. */
  key: z.string(),
  syncedAt: z.string().datetime().nullable(),
  trouble: WorkspaceRepoTrouble.nullable(),
});
type Kept = z.infer<typeof Kept>;

export type RepoMemory = { get(): Promise<unknown>; set(value: Kept | null): Promise<void> };
export const dbRepoMemory = (db: Db): RepoMemory => ({
  get: async () => (await db.select().from(appSettings).where(eq(appSettings.key, ROW)))[0]?.value ?? null,
  set: async (value) => {
    if (value) await db.insert(appSettings).values({ key: ROW, value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
    else await db.delete(appSettings).where(eq(appSettings.key, ROW));
  },
});

const exists = (path: string) => lstat(path).then(() => true, () => false);
const read = (path: string) => readFile(path, "utf8").catch(() => "");

/** The list, joined, with what was settled between two different answers in the log. */
function joined(base: string, ours: string, theirs: string): string {
  const { text, settled } = mergeLock(base, ours, theirs);
  if (settled.length) console.log(`workspace repo: changed here and on GitHub, so one was picked: ${settled.join(", ")}`);
  return text;
}

/** What the folder had before it was connected, added to the copy where nothing is in its way. The list is joined. */
async function carryOver(from: string, to: string): Promise<void> {
  const walk = async (rel: string): Promise<void> => {
    for (const entry of await readdir(join(from, rel), { withFileTypes: true })) {
      const path = rel ? join(rel, entry.name) : entry.name;
      if (path === ".git" || path === LOCK) continue;
      if (entry.isDirectory() && (await exists(join(to, path)))) await walk(path);
      else if (!(await exists(join(to, path)))) await cp(join(from, path), join(to, path), { recursive: true, verbatimSymlinks: true });
    }
  };
  await walk("");
  const [here, there] = await Promise.all([read(join(from, LOCK)), read(join(to, LOCK))]);
  if (here) await writeFile(join(to, LOCK), there ? joined("", here, there) : here);
}

export function createWorkspaceRepo({ dir, memory, sealer, allowed = () => true, address = gitHubAddress, now = () => new Date() }: {
  /** The workspace folder. Its copy is made beside it, so taking its place is one move. */
  dir: string;
  memory: RepoMemory;
  sealer: Sealer;
  /** The person's network switch: false stops the syncing, and nothing here is lost meanwhile. */
  allowed?: () => boolean;
  address?: (repo: string) => string;
  now?: () => Date;
}) {
  let kept: Kept | null = null;
  let timer: NodeJS.Timeout | undefined;
  let going = 0;

  const queue = () => {
    let last: Promise<unknown> = Promise.resolve();
    return <T>(work: () => Promise<T>): Promise<T> => {
      const mine = last.then(work, work);
      last = mine.catch(() => undefined);
      return mine;
    };
  };
  /** One sync, connect or disconnect at a time. */
  const inTurn = queue();
  /** Held only while files change, never while waiting for GitHub, so a change in the app isn't kept waiting. */
  const withFiles = queue();

  const save = async (next: Kept) => {
    kept = next;
    await memory.set(next);
  };
  const view = (): WorkspaceRepo => {
    const on = kept;
    const state = !on ? "off" : on.syncedAt ? "on" : "waiting";
    return {
      state,
      busy: going > 0,
      repo: on?.repo ?? null,
      offer: null,
      publicKey: on?.publicKey ?? null,
      key: on && (state === "waiting" || on.trouble === "no-access") ? on.publicKey : null,
      syncedAt: on?.syncedAt ?? null,
      trouble: on?.trouble ?? null,
    };
  };

  /** Everything changed here, as one commit on this server. The list is in it even where the repo's own rules leave it out. */
  const commit = async (at: Git) => {
    await at("add", "-A");
    if (await exists(join(dir, LOCK))) await at("add", "-f", LOCK);
    if (await at("status", "--porcelain")) await at("commit", "-q", "-m", "Update integrations from Warpcore");
  };

  /** Puts what was changed here on top of GitHub's. The list is joined; any other file changed on both sides is GitHub's. */
  const replay = async (at: Git, onto: string): Promise<void> => {
    let step = () => at("rebase", "-q", onto);
    // Each round is one of this server's commits that stopped.
    for (;;) {
      try {
        await step();
        return;
      } catch (error) {
        const files = (await at("diff", "--name-only", "-z", "--diff-filter=U")).split("\0").filter(Boolean);
        if (files.length === 0) {
          await at("rebase", "--abort").catch(() => undefined);
          throw error;
        }
        const side = (n: number, file: string) => at("show", `:${n}:${file}`).catch(() => null);
        for (const file of files) {
          // In a rebase, 2 is GitHub's and 3 is the commit being put on top.
          const theirs = await side(2, file);
          if (file === LOCK) await writeFile(join(dir, LOCK), joined((await side(1, file)) ?? "", (await side(3, file)) ?? "", theirs ?? ""));
          else {
            console.log(`workspace repo: ${file} changed here and on GitHub. GitHub's is used.`);
            if (theirs === null) await at("rm", "-q", "-f", "--", file);
            else await at("checkout", "-q", "--ours", "--", file);
          }
          if (file === LOCK || theirs !== null) await at("add", "-f", "--", file);
        }
        step = () => at("rebase", "--continue");
      }
    }
  };

  /** The copy, made beside the folder and then put in its place. What the folder had stays in `<folder>.before`. */
  const makeCopy = async (git: Git, repo: string, fresh: boolean) => {
    const [next, before] = [`${dir}.next`, `${dir}.before`];
    await rm(next, { recursive: true, force: true });
    await git("clone", "-q", "--no-tags", "--single-branch", address(repo), next);
    // Joined here by record, never by line: see merge-lock.ts.
    await mkdir(join(next, ".git", "info"), { recursive: true });
    await writeFile(join(next, ".git", "info", "attributes"), `${LOCK} merge=binary\n`);
    await withFiles(async () => {
      if (await exists(dir)) {
        if (fresh) await carryOver(dir, next);
        await rm(before, { recursive: true, force: true });
        await rename(dir, before);
      }
      await rename(next, dir);
    });
  };

  const run = async (was: Kept, git: Git) => {
    const at: Git = (...args) => git("-C", dir, ...args);
    // Connected before, the folder already has the repo and what was changed here since. Another repo's copy isn't mixed in.
    const had = await exists(join(dir, ".git"));
    const same = had && (await at("remote", "get-url", "origin").catch(() => "")).trim() === address(was.repo);
    if (!same) await makeCopy(git, was.repo, !had && was.syncedAt === null);
    // A restart in the middle of the last one.
    await rm(join(dir, ".git", "index.lock"), { force: true });
    if (await exists(join(dir, ".git", "rebase-merge"))) await at("rebase", "--abort");
    const branch = (await at("symbolic-ref", "--short", "HEAD")).trim();
    await at("fetch", "-q", "--no-tags", "origin", branch);
    await withFiles(async () => {
      await commit(at);
      await replay(at, `origin/${branch}`);
    });
  };

  const sync = () =>
    inTurn(async () => {
      if (!kept || !allowed()) return view();
      const was = kept;
      going++;
      try {
        const privateKey = sealer.open(Buffer.from(was.key, "base64"), BINDING);
        await withKey(privateKey, (git) => run(was, git));
        await save({ ...was, syncedAt: now().toISOString(), trouble: null });
      } catch (error) {
        const trouble = error instanceof GitFailed ? error.trouble : "failed";
        if (trouble === "failed") console.error(`workspace repo: ${error instanceof Error ? error.message : "unknown"}`);
        await save({ ...was, trouble });
      } finally {
        going--;
      }
      return view();
    });

  return {
    view,
    sync,
    start: async () => {
      kept = Kept.safeParse(await memory.get()).data ?? null;
      timer = setInterval(() => void sync(), EVERY_MS);
      timer.unref();
      void sync();
    },
    stop: () => clearInterval(timer),
    /** Makes the server's key for the repo, or tries again with the one it has. */
    connect: async (repo: string): Promise<WorkspaceRepo> => {
      await inTurn(async () => {
        if (kept?.repo.toLowerCase() === repo.toLowerCase()) return;
        const { publicKey, privateKey } = await makeKey();
        await save({ repo, publicKey, key: Buffer.from(sealer.seal(privateKey, BINDING)).toString("base64"), syncedAt: null, trouble: null });
      });
      return sync();
    },
    /** Forgets the key. The files stay, so integrations go on working here. */
    disconnect: (): Promise<WorkspaceRepo> =>
      inTurn(async () => {
        await memory.set(null);
        kept = null;
        return view();
      }),
    /** The engine, with its changes to the folder never made in the middle of a sync's. */
    around: (engine: SourcesEngine): SourcesEngine => ({
      ...engine,
      call: (method, params) => (method === "apply" || method === "undo" ? withFiles(() => engine.call(method, params)) : engine.call(method, params)),
    }),
  };
}
export type WorkspaceRepoSync = ReturnType<typeof createWorkspaceRepo>;
