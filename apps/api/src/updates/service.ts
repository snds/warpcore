import type { UpdateStatus } from "@warpcore/contracts";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import { CHECK_EVERY_MS, CheckFailed, channelOf, fetchManifest, isNewer, parseVersion, WARPCORE_FEED, type Feed } from "./rules";

/** Where the every-6-hours switch is kept. */
export type SwitchStore = { get(): Promise<boolean>; set(on: boolean): Promise<void> };

const AUTO_KEY = "updates.autoCheck";

/** The switch in `app_settings`, on unless turned off. */
export function dbSwitch(db: Db): SwitchStore {
  return {
    async get() {
      const [row] = await db.select().from(appSettings).where(eq(appSettings.key, AUTO_KEY));
      return row?.value !== false;
    },
    async set(on) {
      await db
        .insert(appSettings)
        .values({ key: AUTO_KEY, value: on })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: on, updatedAt: new Date() } });
    },
  };
}

/** Single quotes, so a path is one word to the shell whatever it holds. */
const quote = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

/**
 * What to paste on the server to update. The server builds from its checkout, as its deploys do today: its
 * Docker has no sign-in to the registry (the restart helper alone holds that, D12).
 */
export function updateCommand(srcDir: string): string {
  return `cd ${quote(srcDir)} && git pull && WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/compose.yaml up -d --build`;
}

export type Updates = {
  status(): UpdateStatus;
  /** Checks now; a check already running is joined, not repeated. */
  check(): Promise<UpdateStatus>;
  setAutoCheck(on: boolean): Promise<UpdateStatus>;
  /** Reads the switch, checks once if it's on, then every 6 hours while it stays on. Returns the stop. */
  start(): Promise<() => void>;
};

export function createUpdates(opts: {
  /** The running version (WARPCORE_VERSION); null for a build made without one. */
  version: string | null;
  srcDir: string;
  switch: SwitchStore;
  feed?: Feed;
  fetchFn?: typeof fetch;
  now?: () => number;
  everyMs?: number;
}): Updates {
  const feed = opts.feed ?? WARPCORE_FEED;
  const now = opts.now ?? Date.now;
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
    offered: null,
    byHand: false,
    error: null,
    checkedAt: null,
    link: off === null ? page : null,
    install: null,
  };
  let running: Promise<UpdateStatus> | null = null;

  const check = (): Promise<UpdateStatus> => {
    if (!endpoint || !opts.version) return Promise.resolve(status);
    if (running) return running;
    status = { ...status, state: "checking", error: null };
    const current = opts.version;
    running = fetchManifest(endpoint, feed.hosts, opts.fetchFn)
      .then((m) => {
        const newer = isNewer(current, m.version);
        // A by-hand change in any build since this one means the checkout is pulled too.
        const byHand = newer && (m.byHand || (!!m.byHandAt && isNewer(current, m.byHandAt)));
        status = {
          ...status,
          state: newer ? "available" : "up_to_date",
          offered: newer ? m.version : null,
          byHand,
          install: newer ? { kind: "command", command: updateCommand(opts.srcDir) } : null,
        };
      })
      .catch((err: unknown) => {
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

  return {
    status: () => status,
    check,
    async setAutoCheck(on) {
      await opts.switch.set(on);
      status = { ...status, autoCheck: on };
      schedule();
      return status;
    },
    async start() {
      status = { ...status, autoCheck: await opts.switch.get().catch(() => true) };
      schedule();
      if (status.autoCheck) void check();
      return () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
    },
  };
}
