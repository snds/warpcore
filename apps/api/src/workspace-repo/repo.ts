import { cp, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { type WorkspaceRepo, WorkspaceRepoName, WorkspaceRepoTrouble } from "@warpcore/contracts/workspace-repo";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import type { SourcesEngine } from "../skill-sources/engine";
import type { Sealer } from "../sources/seal";
import { type Git, GitFailed, gitHubAddress, makeKey, withKey } from "./git";
import { MOST, moves, newCopies, pack, unsent, without } from "./change";
import { gitHubJob, JobFailed, type SaveJob, type SaveRequest } from "./job";
import { mergeLock, sameLock } from "./merge-lock";

/**
 * The server's own copy of the repo the person keeps their workspace in (Sean, 2026-12-28), brought up to date with
 * GitHub's every few minutes. See docs/workspace-repo.md.
 *
 * The server's key can't write, because the person's computers run code from that repo. What's changed here stays here,
 * as commits on top of GitHub's version. With a token for it, a change is also sent to the workspace's own GitHub job,
 * which checks it and saves it, or has the person merge it (job.ts).
 */
const EVERY_MS = 5 * 60_000;
const LOCK = "sources.lock";
const ROW = "workspace:repo";
const BINDING = "workspace:repo";
const TOKEN_BINDING = "workspace:repo:token";
/** Changes made close together are saved as one. */
const QUIET_MS = 2 * 60_000;
const LOOK_MS = 5_000;
/** The job takes about a minute. After this, the person is told it isn't saved, and later syncs go on looking. */
const ANSWER_MS = 15 * 60_000;
/** Tries at one change before it waits for the next sync, or for the person. */
const TRIES = 3;
const NOTICES = ".sy/notices";
const TOO_BIG = "It's too big to save from here. Add it on your computer.";

const Sent = z.object({ id: z.string(), base: z.string(), lock: z.string() });
const Saving = z.object({
  /** Sealed with the server's key. */
  token: z.string(),
  /** The change being saved now: one at a time. The same id sent again saves once. */
  sending: Sent.extend({ blob: z.string(), change: z.string(), consent: z.string(), run: z.number().nullable(), tries: z.number() }).nullable(),
  /** Changes that wait for the person's OK on GitHub. */
  waiting: z.array(Sent.extend({ link: z.string() })),
  /** Not sent again until the list here says something else. */
  refused: z.string().nullable(),
  trouble: z.enum(["token", "refused", "failed"]).nullable(),
  why: z.array(z.string()),
});
type Saving = z.infer<typeof Saving>;

const Kept = z.object({
  repo: WorkspaceRepoName,
  publicKey: z.string(),
  /** Sealed with the server's key. */
  key: z.string(),
  syncedAt: z.string().datetime().nullable(),
  trouble: WorkspaceRepoTrouble.nullable(),
  /** Null while changes stay on this server. */
  saving: Saving.nullable().default(null),
  /** The scripts and hooks the person said yes to, since the last save. The approval page on GitHub shows them. */
  consent: z.array(z.string()).default([]),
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

export function createWorkspaceRepo({ dir, memory, sealer, allowed = () => true, address = gitHubAddress, now = () => new Date(), job = gitHubJob, quiet = QUIET_MS, look = LOOK_MS }: {
  /** The workspace folder. Its copy is made beside it, so taking its place is one move. */
  dir: string;
  memory: RepoMemory;
  sealer: Sealer;
  /** The person's network switch: false stops the syncing, and nothing here is lost meanwhile. */
  allowed?: () => boolean;
  address?: (repo: string) => string;
  now?: () => Date;
  job?: (repo: string, token: string) => SaveJob;
  quiet?: number;
  look?: number;
}) {
  let kept: Kept | null = null;
  let timer: NodeJS.Timeout | undefined;
  let soon: NodeJS.Timeout | undefined;
  let changedAt = 0;
  let delivering = false;
  let stopped = false;
  /** Times in a row that GitHub's list had moved on by the time a change got there. */
  let stale = 0;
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

  const inOrder = queue();
  const save = (next: Kept) => {
    kept = next;
    return inOrder(() => memory.set(next));
  };
  /** Changes part of it. A save goes on while a sync does, so neither writes back what it read before. */
  const note = async (more: Partial<Kept>) => {
    if (kept) await save({ ...kept, ...more });
  };
  const noteSaving = async (more: Partial<Saving>) => {
    if (kept?.saving) await save({ ...kept, saving: { ...kept.saving, ...more } });
  };
  const jobNow = (): SaveJob | null => (kept?.saving ? job(kept.repo, sealer.open(Buffer.from(kept.saving.token, "base64"), TOKEN_BINDING)) : null);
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
      saves: on?.saving
        ? { busy: soon !== undefined || (on.saving.sending !== null && on.saving.trouble === null), waiting: on.saving.waiting.map(({ link }) => ({ link })), trouble: on.saving.trouble, why: on.saving.why }
        : null,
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

  /** Asks GitHub what the person did with each change that waits. No answer: it still waits. */
  const askApprovals = async () => {
    const answers = new Map<string, "yes" | "no">();
    const it = jobNow();
    for (const one of it ? kept!.saving!.waiting : []) {
      try {
        const { state, link } = await it!.approval(one.id);
        if (state !== "waiting") answers.set(one.id, state);
        else if (link && link !== one.link) await noteSaving({ waiting: kept!.saving!.waiting.map((w) => (w.id === one.id ? { ...w, link } : w)) });
      } catch (error) {
        if (error instanceof JobFailed && error.trouble === "token") await noteSaving({ trouble: "token", why: [] });
        else console.error(`workspace repo: ${error instanceof Error ? error.message : "unknown"}`);
        break;
      }
    }
    return answers;
  };

  /** Takes a change back out of this server's copy, because the person turned it down: the list, and the files it brought. */
  const takeBack = async (at: Git, onto: string, no: z.infer<typeof Sent>) => {
    const here = await read(join(dir, LOCK));
    const next = without(here, no);
    const theirs = async (path: string) => {
      await rm(join(dir, path), { recursive: true, force: true });
      await at("checkout", "-q", onto, "--", path).catch(() => undefined);
    };
    for (const { from, to } of moves(here, next)) {
      if (from) await rm(join(dir, from), { recursive: true, force: true });
      if (to) await theirs(to);
    }
    const sources = (lock: string) => ((lock.trim() ? JSON.parse(lock) : {}) as { sources?: { id: string }[] }).sources?.map((it) => it.id) ?? [];
    for (const gone of sources(here).filter((id) => !sources(next).includes(id) && /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(id))) await theirs(`${NOTICES}/${gone}`);
    if (sameLock(next, "")) await theirs(LOCK);
    else await writeFile(join(dir, LOCK), next);
    await commit(at);
  };

  /** What this server has and GitHub doesn't, made ready to send. */
  const prepare = async (at: Git, onto: string) => {
    if (!kept?.saving || kept.saving.sending) return;
    const gitHub = await at("show", `${onto}:${LOCK}`).catch(() => "");
    const lock = unsent(await read(join(dir, LOCK)), gitHub, kept.saving.waiting);
    if (!lock) {
      // Whatever was refused has been taken back, or saved from somewhere else.
      if (kept.saving.trouble) await noteSaving({ refused: null, trouble: null, why: [] });
      return;
    }
    if (kept.saving.refused !== null && sameLock(kept.saving.refused, lock)) return;
    const wait = changedAt + quiet - Date.now();
    if (wait > 0) {
      clearTimeout(soon);
      soon = setTimeout(() => {
        soon = undefined;
        void sync();
      }, wait);
      soon.unref();
      return;
    }
    const files: Record<string, string> = {};
    for (const { source, place } of newCopies(lock, gitHub)) {
      const skill = `${place}/SKILL.md`;
      if (await exists(join(dir, skill))) files[skill] = await readFile(join(dir, skill), "utf8");
      for (const file of await readdir(join(dir, NOTICES, source)).catch(() => [])) {
        const notice = `${NOTICES}/${source}/${file}`;
        if (!(await at("ls-tree", "--name-only", onto, "--", notice))) files[notice] = await readFile(join(dir, notice), "utf8");
      }
    }
    const sending = {
      id: randomUUID(),
      base: gitHub,
      lock,
      blob: gitHub ? (await at("rev-parse", `${onto}:${LOCK}`)).trim() : "",
      change: pack(lock, files),
      consent: JSON.stringify([...new Set(kept.consent)].slice(0, 100)),
      run: null,
      tries: 0,
    };
    if (sending.id.length + sending.blob.length + sending.change.length + sending.consent.length > MOST) await noteSaving({ refused: lock, trouble: "refused", why: [TOO_BIG] });
    else await noteSaving({ sending, refused: null, trouble: null, why: [] });
  };

  /** Sends what's ready and waits for the job's answer. Outside a sync's turn, since it takes minutes. */
  const deliver = async () => {
    if (delivering) return;
    delivering = true;
    let again = false;
    try {
      const until = Date.now() + ANSWER_MS;
      const it = jobNow();
      for (;;) {
        const now = kept?.saving?.sending;
        if (!it || !now || stopped || !allowed()) return;
        /** Disconnected, or started over, while GitHub was asked. */
        const over = () => kept?.saving?.sending?.id !== now.id;
        if (now.run === null) {
          const ask: SaveRequest = { request_id: now.id, base: now.blob, change: now.change, consent: now.consent };
          const run = await it.start(ask);
          if (over()) return;
          await noteSaving({ sending: { ...now, run } });
          continue;
        }
        const answer = await it.answer(now.run);
        if (over()) return;
        if (answer === null) {
          if (Date.now() > until) return void (await noteSaving({ trouble: "failed", why: [] }));
          await new Promise((done) => setTimeout(done, look).unref());
          continue;
        }
        const status = answer === "none" ? "none" : answer.status;
        if (status === "retry" || status === "none") {
          const tries = now.tries + 1;
          if (tries < TRIES) await noteSaving({ sending: { ...now, run: null, tries } });
          else return void (await noteSaving({ sending: null, refused: now.lock, trouble: "failed", why: [] }));
          continue;
        }
        const { why, link } = answer as Exclude<typeof answer, "none">;
        if (status === "refused" || (status === "needs-approval" && !link)) return void (await noteSaving({ sending: null, refused: now.lock, trouble: "refused", why }));
        if (status === "stale") {
          await noteSaving({ sending: null });
          again = ++stale < TRIES;
          return;
        }
        stale = 0;
        const { id, base, lock } = now;
        await note({ consent: [], saving: { ...kept!.saving!, sending: null, trouble: null, why: [], waiting: status === "needs-approval" ? [...kept!.saving!.waiting, { id, base, lock, link: link! }] : kept!.saving!.waiting } });
        again = true;
        return;
      }
    } catch (error) {
      console.error(`workspace repo: ${error instanceof Error ? error.message : "unknown"}`);
      // Out of reach: the next sync goes on from here.
      if (!(error instanceof JobFailed) || error.trouble !== "away") await noteSaving({ trouble: error instanceof JobFailed && error.trouble === "token" ? "token" : "failed", why: [] });
    } finally {
      delivering = false;
      if (again) void sync();
    }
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
    // Asked first, so what was merged is in what's fetched.
    const answers = await askApprovals();
    await at("fetch", "-q", "--no-tags", "origin", branch);
    const onto = `origin/${branch}`;
    await withFiles(async () => {
      await commit(at);
      await replay(at, onto);
      for (const one of kept?.saving?.waiting.filter((it) => answers.has(it.id)) ?? []) {
        if (answers.get(one.id) === "no") await takeBack(at, onto, one);
        await noteSaving({ waiting: kept!.saving!.waiting.filter((it) => it.id !== one.id) });
      }
      await prepare(at, onto);
    });
  };

  const syncOnce = () =>
    inTurn(async () => {
      if (!kept || !allowed()) return view();
      const was = kept;
      going++;
      try {
        const privateKey = sealer.open(Buffer.from(was.key, "base64"), BINDING);
        await withKey(privateKey, (git) => run(was, git));
        await note({ syncedAt: now().toISOString(), trouble: null });
      } catch (error) {
        const trouble = error instanceof GitFailed ? error.trouble : "failed";
        if (trouble === "failed") console.error(`workspace repo: ${error instanceof Error ? error.message : "unknown"}`);
        await note({ trouble });
      } finally {
        going--;
      }
      return view();
    });
  const sync = async (): Promise<WorkspaceRepo> => {
    const seen = await syncOnce();
    void deliver();
    return seen;
  };

  return {
    view,
    /** Asked for by the person, so what stopped for good goes again. */
    sync: async (): Promise<WorkspaceRepo> => {
      if (kept?.saving?.trouble === "failed") await noteSaving({ refused: null, trouble: null });
      return sync();
    },
    start: async () => {
      kept = Kept.safeParse(await memory.get()).data ?? null;
      timer = setInterval(() => void sync(), EVERY_MS);
      timer.unref();
      void sync();
    },
    stop: () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(soon);
    },
    /** From now on, changes made here are saved to GitHub too. Throws `JobFailed` when GitHub doesn't take the token for that. */
    saveChanges: async (token: string): Promise<WorkspaceRepo> => {
      const repo = kept?.repo;
      if (!repo) return view();
      await job(repo, token).check();
      await inTurn(async () => {
        if (kept?.repo !== repo) return;
        const sealed = Buffer.from(sealer.seal(token, TOKEN_BINDING)).toString("base64");
        // A new token for the old one's place goes on with what was sent.
        await note({ saving: { ...(kept.saving ?? { sending: null, waiting: [], refused: null }), token: sealed, trouble: null, why: [] } });
      });
      return sync();
    },
    /** Forgets the token. Changes stay here from now on, and what waits on GitHub still can be merged. */
    stopSaving: (): Promise<WorkspaceRepo> =>
      inTurn(async () => {
        clearTimeout(soon);
        soon = undefined;
        await note({ saving: null });
        return view();
      }),
    /** Makes the server's key for the repo, or tries again with the one it has. */
    connect: async (repo: string): Promise<WorkspaceRepo> => {
      await inTurn(async () => {
        if (kept?.repo.toLowerCase() === repo.toLowerCase()) return;
        const { publicKey, privateKey } = await makeKey();
        await save({ repo, publicKey, key: Buffer.from(sealer.seal(privateKey, BINDING)).toString("base64"), syncedAt: null, trouble: null, saving: null, consent: [] });
      });
      return sync();
    },
    /** Forgets the key. The files stay, so integrations go on working here. */
    disconnect: (): Promise<WorkspaceRepo> =>
      inTurn(async () => {
        clearTimeout(soon);
        soon = undefined;
        kept = null;
        await inOrder(() => memory.set(null));
        return view();
      }),
    /** The engine, with its changes to the folder never made in the middle of a sync's, and each one saved soon after. */
    around: (engine: SourcesEngine): SourcesEngine => {
      /** What the person said yes to, by proposal, until it's applied. */
      const said = new Map<string, string[]>();
      return {
        ...engine,
        call: async (method, params) => {
          if (method !== "apply" && method !== "undo") {
            const answer = await engine.call(method, params);
            const id = (answer as { proposal?: { id?: unknown } } | null)?.proposal?.id;
            if (typeof id === "string" && Array.isArray(params?.consent)) said.set(id, params.consent.filter((it): it is string => typeof it === "string"));
            return answer;
          }
          const answer = await withFiles(() => engine.call(method, params));
          const consent = said.get(String(params?.id)) ?? [];
          said.delete(String(params?.id));
          if (kept) {
            if (method === "apply" && consent.length) await note({ consent: [...new Set([...kept.consent, ...consent])] });
            changedAt = Date.now();
            if (kept.saving) void sync();
          }
          return answer;
        },
      };
    },
  };
}
export type WorkspaceRepoSync = ReturnType<typeof createWorkspaceRepo>;
