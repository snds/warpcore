import { readdir } from "node:fs/promises";
import { UpdateRecord, type UpdateBlocker, type UpdateMode, type UpdateStatus } from "@warpcore/contracts";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import { HelperRefused, type HelperClient, type StatusReply } from "./helper";
import { CHECK_EVERY_MS, CheckFailed, channelOf, fetchManifest, isNewer, parseVersion, WARPCORE_FEED, type Feed, type Manifest } from "./rules";

/** An update under way, kept so the API that comes back after the restart can say how it ended. */
const Pending = z.object({ to: z.string(), from: z.string().nullable(), startedAt: z.number() });
type Pending = z.infer<typeof Pending>;

/** What survives a restart: the switch, an update under way, and recent updates. */
export type UpdateMemory = {
  autoCheck(): Promise<boolean>;
  setAutoCheck(on: boolean): Promise<void>;
  pending(): Promise<Pending | null>;
  setPending(pending: Pending | null): Promise<void>;
  history(): Promise<UpdateRecord[]>;
  record(entry: UpdateRecord): Promise<UpdateRecord[]>;
};

const KEYS = { auto: "updates.autoCheck", pending: "updates.pending", history: "updates.history" };
const KEEP = 10;

/** All of it in `app_settings`. */
export function dbMemory(db: Db): UpdateMemory {
  const get = async (key: string) => (await db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
  const put = (key: string, value: unknown) =>
    db
      .insert(appSettings)
      .values({ key, value })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  const history = async () => z.array(UpdateRecord).catch([]).parse((await get(KEYS.history)) ?? []);
  return {
    autoCheck: async () => (await get(KEYS.auto)) !== false,
    setAutoCheck: async (on) => void (await put(KEYS.auto, on)),
    pending: async () => Pending.nullable().catch(null).parse((await get(KEYS.pending)) ?? null),
    setPending: async (pending) => void (pending ? await put(KEYS.pending, pending) : await db.delete(appSettings).where(eq(appSettings.key, KEYS.pending))),
    history,
    async record(entry) {
      const next = [entry, ...(await history())].slice(0, KEEP);
      await put(KEYS.history, next);
      return next;
    },
  };
}

/** The same, in memory, for tests and a server without a database. */
export function memoryMemory(): UpdateMemory & { state: { auto: boolean; pending: Pending | null; history: UpdateRecord[] } } {
  const state = { auto: true, pending: null as Pending | null, history: [] as UpdateRecord[] };
  return {
    state,
    autoCheck: async () => state.auto,
    setAutoCheck: async (on) => void (state.auto = on),
    pending: async () => state.pending,
    setPending: async (p) => void (state.pending = p),
    history: async () => state.history,
    record: async (e) => (state.history = [e, ...state.history].slice(0, KEEP)),
  };
}

/** The tasks an update waits for, and the switch that stops new ones starting while it runs. */
export type UpdateTasks = { holdingVms(): Promise<UpdateBlocker[]>; hold(on: boolean): void };

/** The backup the helper's `before` step took: backup.sh names each by when it started, in UTC. */
export type Backups = { takenBetween(fromSec: number, toSec: number): Promise<string | null> };

const BACKUP_NAME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;

export function backupsIn(dir: string): Backups {
  return {
    async takenBetween(fromSec, toSec) {
      const names = await readdir(dir).catch(() => [] as string[]);
      const taken = names
        .map((name) => {
          const m = BACKUP_NAME.exec(name);
          return m ? { name, at: Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) / 1000 } : null;
        })
        .filter((b): b is { name: string; at: number } => !!b && b.at >= fromSec && b.at <= toSec)
        .sort((a, b) => a.at - b.at);
      return taken[0]?.name ?? null;
    },
  };
}

/** Single quotes, so a path is one word to the shell whatever it holds. */
const quote = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

/**
 * What to paste on the server: for a build that changes files no image carries, or with no helper. It
 * builds from the checkout, as deploys always have; the host's own Docker has no registry sign-in.
 */
export function updateCommand(srcDir: string): string {
  return `cd ${quote(srcDir)} && git pull && WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/warpcore.yaml up -d --build`;
}

/** An update or reload that can't start now, and why, in a sentence to show as is. */
export class UpdateRefused extends Error {}

export type Updates = {
  status(): Promise<UpdateStatus>;
  /** Checks now; a check already running is joined, not repeated. */
  check(): Promise<UpdateStatus>;
  setAutoCheck(on: boolean): Promise<UpdateStatus>;
  /** Starts the update through the helper, and returns at once: this API is one of the services it recreates. */
  update(): Promise<UpdateStatus>;
  /** Restarts web, api and sandbox through the helper. */
  reload(): Promise<UpdateStatus>;
  /** Service app only: back to the version it kept. */
  rollback(): Promise<UpdateStatus>;
  /** Service app only: by hand, or automatically in a window or when nothing would be lost. */
  setMode(mode: UpdateMode): Promise<UpdateStatus>;
  /** Reads what survived the last restart, checks once if the switch is on, then every 6 hours. Returns the stop. */
  start(): Promise<() => void>;
};

/** How often to ask the helper how an update is going. */
const FOLLOW_MS = 3_000;
/** After this, an update that never reported back is written down as unknown. */
const GIVE_UP_MS = 45 * 60_000;

export function createUpdates(opts: {
  /** The running version (WARPCORE_VERSION); null for a build made without one. */
  version: string | null;
  srcDir: string;
  memory: UpdateMemory;
  helper?: HelperClient | null;
  tasks?: UpdateTasks | null;
  backups?: Backups | null;
  feed?: Feed;
  fetchFn?: typeof fetch;
  now?: () => number;
  everyMs?: number;
  followMs?: number;
}): Updates {
  const feed = opts.feed ?? WARPCORE_FEED;
  const now = opts.now ?? Date.now;
  const helper = opts.helper ?? null;
  const memory = opts.memory;
  const parsed = opts.version ? parseVersion(opts.version) : null;
  const channel = parsed ? channelOf(parsed) : null;
  const endpoint = channel === "main" ? feed.mainEndpoint : channel === "stable" ? feed.stableEndpoint : null;
  const page = channel === "stable" ? feed.stablePage : feed.mainPage;
  const off = !opts.version
    ? "Built here from source, so there's no version to compare."
    : !parsed
      ? "This build's version can't be read."
      : !endpoint
        ? "Updates for tagged releases come later."
        : null;

  let status: UpdateStatus = {
    version: opts.version,
    enabled: off === null,
    off,
    autoCheck: true,
    state: "idle",
    step: null,
    offered: null,
    byHand: false,
    error: null,
    checkedAt: null,
    link: off === null ? page : null,
    install: null,
    canReload: helper !== null,
    blockers: [],
    history: [],
  };
  let manifest: Manifest | null = null;
  let running: Promise<UpdateStatus> | null = null;
  const busy = () => status.state === "updating" || status.state === "reloading";

  const check = (): Promise<UpdateStatus> => {
    if (!endpoint || !opts.version || busy()) return Promise.resolve(status);
    if (running) return running;
    status = { ...status, state: "checking", error: null };
    const current = opts.version;
    running = fetchManifest(endpoint, feed.hosts, opts.fetchFn)
      .then((m) => {
        const newer = isNewer(current, m.version);
        manifest = newer ? m : null;
        // A by-hand change in any build since this one means the checkout is pulled too.
        const byHand = newer && (m.byHand || (!!m.byHandAt && isNewer(current, m.byHandAt)));
        status = {
          ...status,
          state: newer ? "available" : "up_to_date",
          offered: newer ? m.version : null,
          byHand,
          install: !newer ? null : helper && !byHand ? { kind: "helper" } : { kind: "command", command: updateCommand(opts.srcDir), reason: byHand ? "by-hand" : "no-helper" },
        };
      })
      .catch((err: unknown) => {
        manifest = null;
        const error = err instanceof CheckFailed ? err.message : "Couldn't check.";
        status = { ...status, state: "failed", error, offered: null, byHand: false, install: null };
      })
      .then(() => {
        status = { ...status, checkedAt: new Date(now()).toISOString() };
        running = null;
        return status;
      });
    return running;
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  const schedule = () => {
    if (timer) clearInterval(timer);
    timer = null;
    if (!status.autoCheck || !endpoint) return;
    timer = setInterval(() => void check(), opts.everyMs ?? CHECK_EVERY_MS);
    timer.unref?.();
  };

  /** Asks the tasks and refuses while any hold a VM, naming them. */
  async function noBlockers(doing: string) {
    const blockers = (await opts.tasks?.holdingVms()) ?? [];
    status = { ...status, blockers };
    if (blockers.length) throw new UpdateRefused(`${doing} waits for ${blockers.map((b) => b.title).join(", ")}.`);
  }

  // ---- Following an update, through this API's own restart ----

  let follower: ReturnType<typeof setInterval> | null = null;
  let pending: Pending | null = null;

  async function finish(last: { ok: boolean; started: number; finished: number; failedStep: string | null; error: string | null; after: { ok: boolean; output: string } | null } | null) {
    if (!pending) return;
    const done = pending;
    pending = null;
    if (follower) clearInterval(follower);
    follower = null;
    // The backup exists when the `before` step passed: anything that stopped earlier, or at it, took none.
    const backupRan = !!last && (last.ok || ["tag", "recreate", "after"].includes(last.failedStep ?? ""));
    const backup = backupRan && opts.backups ? await opts.backups.takenBetween(last!.started - 5, last!.finished + 5).catch(() => null) : null;
    const entry: UpdateRecord = {
      version: done.to,
      from: done.from,
      at: new Date(done.startedAt).toISOString(),
      ok: last?.ok ?? false,
      failedStep: last?.ok ? null : (last?.failedStep ?? null),
      error: last ? (last.ok ? null : (last.error ?? "It stopped.")) : "It never reported back.",
      backup,
      selfTest: last?.after ?? null,
    };
    const history = await memory.record(entry).catch(() => [entry, ...status.history]);
    await memory.setPending(null).catch(() => {});
    opts.tasks?.hold(false);
    status = { ...status, state: "idle", step: null, history };
    void check();
  }

  const fromReport = (last: NonNullable<StatusReply["progress"]["last"]>) => ({
    ok: last.ok,
    started: last.started,
    finished: last.finished,
    failedStep: last.failed_step ?? null,
    error: last.error?.message ?? null,
    after: last.after ? { ok: last.after.ok, output: last.after.output.split("\n").slice(-20).join("\n") } : null,
  });

  async function look() {
    if (!pending || !helper) return;
    if (now() - pending.startedAt > GIVE_UP_MS) return finish(null);
    const reply = await helper.status().catch(() => null);
    if (!reply || !pending) return;
    const { running: run, last } = reply.progress;
    if (run) {
      status = { ...status, state: "updating", step: run.step };
      return;
    }
    // The helper's own record of this update: one that started no earlier than this one did.
    if (last && last.operation === "update" && last.started >= Math.floor(pending.startedAt / 1000) - 60) await finish(fromReport(last));
  }

  function follow() {
    if (follower) return;
    follower = setInterval(() => void look(), opts.followMs ?? FOLLOW_MS);
    follower.unref?.();
  }

  return {
    async status() {
      const blockers = helper && !busy() ? ((await opts.tasks?.holdingVms().catch(() => [])) ?? []) : status.blockers;
      status = { ...status, blockers };
      return status;
    },
    check,
    async setAutoCheck(on) {
      await memory.setAutoCheck(on);
      status = { ...status, autoCheck: on };
      schedule();
      return status;
    },
    async update() {
      if (!helper) throw new UpdateRefused("The restart helper isn't set up.");
      if (busy()) throw new UpdateRefused("An update is already under way.");
      const offer = manifest;
      if (!offer || !opts.version || !isNewer(opts.version, offer.version)) throw new UpdateRefused("There's nothing newer. Check again.");
      if (status.byHand) throw new UpdateRefused("This one changes files no image carries. Use the command.");
      await noBlockers("Updating");
      pending = { to: offer.version, from: opts.version, startedAt: now() };
      await memory.setPending(pending);
      opts.tasks?.hold(true);
      status = { ...status, state: "updating", step: "request", error: null };
      const digests = Object.fromEntries(Object.values(offer.images).map((image) => [image.repository, image.digest]));
      void helper.update(offer.version, digests).then(
        () => look(),
        async (err: unknown) => {
          // A refusal before anything changed: say why. Anything else, the helper's own record says how it ended.
          if (err instanceof HelperRefused) {
            const report = await helper.status().catch(() => null);
            const last = report?.progress.last;
            if (last && last.operation === "update" && pending && last.started >= Math.floor(pending.startedAt / 1000) - 60) return finish(fromReport(last));
            const t = Math.floor(now() / 1000);
            return finish({ ok: false, started: t, finished: t, failedStep: null, error: err.message, after: null });
          }
          return look();
        },
      );
      follow();
      return status;
    },
    async rollback() {
      throw new UpdateRefused("Roll back needs Warpcore's service app.");
    },
    async setMode() {
      throw new UpdateRefused("Updating automatically needs Warpcore's service app.");
    },
    async reload() {
      if (!helper) throw new UpdateRefused("The restart helper isn't set up.");
      if (busy()) throw new UpdateRefused("An update is already under way.");
      await noBlockers("Reloading");
      opts.tasks?.hold(true);
      status = { ...status, state: "reloading", error: null };
      // This API restarts too, so the answer usually never comes; the page waits for the new one.
      void helper.restart().then(
        () => {
          opts.tasks?.hold(false);
          status = { ...status, state: "idle" };
        },
        (err: unknown) => {
          opts.tasks?.hold(false);
          status = { ...status, state: "idle", error: err instanceof Error ? err.message : "Couldn't reload." };
        },
      );
      return status;
    },
    async start() {
      status = { ...status, autoCheck: await memory.autoCheck().catch(() => true), history: await memory.history().catch(() => []) };
      pending = await memory.pending().catch(() => null);
      if (pending) {
        // Back from an update's restart: hold new tasks until the helper says how it ended.
        opts.tasks?.hold(true);
        status = { ...status, state: "updating", step: null };
        if (helper) {
          follow();
          void look();
        } else await finish(null);
      }
      schedule();
      if (status.autoCheck && !pending) void check();
      return () => {
        if (timer) clearInterval(timer);
        if (follower) clearInterval(follower);
        timer = follower = null;
      };
    },
  };
}
