import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { UpdateModeRequest, type UpdateMode, type UpdateRecord, type UpdateStatus } from "@warpcore/contracts";
import { UpdateRefused, updateCommand, type Updates, type UpdateTasks } from "./service";

/**
 * Warpcore's service app (`warpcore-server`, docs/self-hosting-service-apps.md in snds/app-updates): it
 * runs Warpcore's updates. It downloads each signed release ahead of time, installs it by hand or
 * automatically, takes a backup before, waits for tasks holding a VM, runs the sandbox self-test after,
 * and rolls back. This API shows its status in Settings → Updates and passes on the owners' choices. It
 * never touches Docker itself.
 */

/** The service app's status, as `GET /v1/status` answers (snds/app-updates server-engine `Status`). */
const EngineRecord = z.object({
  at: z.number(),
  from: z.string().nullable(),
  to: z.string(),
  result: z.string(),
  backup: z.string().nullable(),
  automatic: z.boolean(),
  error: z.string().nullable(),
});
export const EngineStatus = z.object({
  app: z.string(),
  state: z.enum(["idle", "not_installed", "off", "checking", "up_to_date", "downloading", "available", "waiting", "updating", "updated", "rolling_back", "rolled_back", "failed"]),
  version: z.string().nullable(),
  offered: z.string().nullable(),
  downloaded: z.boolean(),
  by_hand: z.boolean().nullable(),
  previous: z.string().nullable(),
  step: z.string().nullable(),
  blockers: z.array(z.string()),
  supervisor_offered: z.string().nullable(),
  error: z.string().nullable(),
  off: z.string().nullable(),
  checked: z.number().nullable(),
  policy: z.object({ auto_check: z.boolean(), mode: z.string(), from: z.string().optional(), to: z.string().optional() }),
  history: z.array(EngineRecord),
  /** Only from the updater on the server itself (host.ts): whether the newer version changes the database. */
  host: z.object({ database: z.boolean() }).optional(),
});
export type EngineStatus = z.infer<typeof EngineStatus>;

/** The release page the status links to. */
const PAGE = "https://github.com/snds/releases/releases/tag/warpcore-server";

const iso = (unixSec: number) => new Date(unixSec * 1000).toISOString();

function modeOf(p: EngineStatus["policy"]): UpdateMode {
  if (p.mode === "window" && p.from && p.to) return { mode: "window", from: p.from, to: p.to };
  if (p.mode === "nothing_lost") return { mode: "nothing_lost" };
  return { mode: "manual" };
}

function recordOf(r: EngineStatus["history"][number]): UpdateRecord {
  const rollback = r.result === "rollback";
  return {
    version: r.to,
    from: r.from,
    at: iso(r.at),
    ok: r.result === "updated" || rollback,
    failedStep: r.result === "rolled_back" ? "after" : r.result === "failed" ? "before" : null,
    error: r.error,
    backup: r.backup,
    selfTest: null,
    kind: rollback ? "rollback" : "update",
    automatic: r.automatic,
  };
}

/** The service app's status, in the shape Settings → Updates reads. */
export function statusOf(e: EngineStatus, srcDir: string): UpdateStatus {
  const off = e.state === "off" ? (e.off ?? "Updates are off.") : e.state === "not_installed" ? "The service app sees no Warpcore containers on this server." : null;
  const state: UpdateStatus["state"] =
    e.state === "not_installed" || e.state === "off" || e.state === "idle"
      ? "idle"
      : e.state === "downloading"
        ? "available"
        : e.state === "updated"
          ? "up_to_date"
          : e.state;
  const byHand = e.by_hand === true;
  return {
    version: e.version,
    enabled: off === null,
    off,
    autoCheck: e.policy.auto_check,
    state,
    step: e.state === "downloading" ? "Downloading" : e.step,
    offered: e.offered,
    byHand,
    error: e.error,
    checkedAt: e.checked ? iso(e.checked) : null,
    link: PAGE,
    install: !e.offered ? null : byHand ? { kind: "command", command: updateCommand(srcDir), reason: "by-hand" } : { kind: "service-app" },
    canReload: false,
    blockers: e.blockers.map((title, i) => ({ id: String(i), title })),
    history: e.history.map(recordOf),
    serviceApp: { downloaded: e.downloaded, previous: e.previous, mode: modeOf(e.policy), serviceAppOffered: e.supervisor_offered, ...(e.host && { host: e.host }) },
  };
}

/** Busy states: while one lasts, no new task starts, even across this API's own restart. */
const BUSY = new Set(["waiting", "updating", "rolling_back"]);
/** How often to look while the service app is busy. */
const FOLLOW_MS = 3_000;

export type ServiceAppClient = {
  status(): Promise<EngineStatus>;
  call(method: "POST" | "PUT", path: string, body?: unknown): Promise<EngineStatus>;
};

/** The service app's API, on Warpcore's private network. Its token goes only there. */
export function createServiceAppClient(opts: { url: string; token: string; fetchFn?: typeof fetch }): ServiceAppClient {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = opts.url.replace(/\/+$/, "");
  const read = async (res: Response) => {
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new UpdateRefused((body as { error?: string } | null)?.error ?? `The service app answered ${res.status}.`);
    return EngineStatus.parse(body);
  };
  return {
    status: async () => read(await fetchFn(`${base}/v1/status`, { signal: AbortSignal.timeout(10_000) })),
    call: async (method, path, body) =>
      read(
        await fetchFn(`${base}${path}`, {
          method,
          headers: { authorization: `Bearer ${opts.token}`, "content-type": "application/json" },
          body: body === undefined ? "" : JSON.stringify(body),
          // A check downloads the release ahead of time, which can take minutes.
          signal: AbortSignal.timeout(path === "/v1/check" ? 30 * 60_000 : 30_000),
        }),
      ),
  };
}

/** Settings → Updates through the service app. */
export function createServiceAppUpdates(opts: {
  client: ServiceAppClient;
  srcDir: string;
  tasks?: UpdateTasks | null;
  followMs?: number;
}): Updates {
  const { client } = opts;
  let last: EngineStatus | null = null;
  let follower: ReturnType<typeof setInterval> | null = null;
  const unreachable = (err: unknown): UpdateStatus => ({
    version: last?.version ?? null,
    enabled: false,
    off: err instanceof UpdateRefused ? err.message : "The service app doesn't answer.",
    autoCheck: last?.policy.auto_check ?? true,
    state: "idle",
    step: null,
    offered: null,
    byHand: false,
    error: null,
    checkedAt: null,
    link: PAGE,
    install: null,
    canReload: false,
    blockers: [],
    history: last ? last.history.map(recordOf) : [],
    serviceApp: null,
  });
  /** While the service app is busy, hold new tasks; let them go when it's done. */
  const follow = (e: EngineStatus) => {
    last = e;
    if (!BUSY.has(e.state) || follower) return;
    opts.tasks?.hold(true);
    follower = setInterval(() => {
      void client.status().then(
        (next) => {
          last = next;
          if (BUSY.has(next.state)) return;
          if (follower) clearInterval(follower);
          follower = null;
          opts.tasks?.hold(false);
        },
        () => {},
      );
    }, opts.followMs ?? FOLLOW_MS);
    follower.unref?.();
  };
  const show = (e: EngineStatus) => (follow(e), statusOf(e, opts.srcDir));
  const run = async (method: "POST" | "PUT", path: string, body?: unknown) => show(await client.call(method, path, body));
  const status = async () => client.status().then(show, unreachable);
  return {
    status,
    check: () => run("POST", "/v1/check").catch((err) => (err instanceof UpdateRefused ? Promise.reject(err) : unreachable(err))),
    async setAutoCheck(on) {
      const now = await client.status();
      return run("PUT", "/v1/policy", { ...now.policy, auto_check: on });
    },
    update: () => run("POST", "/v1/update"),
    rollback: () => run("POST", "/v1/rollback"),
    async setMode(mode) {
      const now = await client.status();
      return run("PUT", "/v1/policy", { auto_check: now.policy.auto_check, ...mode });
    },
    reload: async () => {
      throw new UpdateRefused("The service app restarts Warpcore as part of an update; there's no separate restart.");
    },
    async start() {
      // Back from a restart in the middle of an update: hold new tasks until it ends.
      await client.status().then(follow, () => {});
      return () => {
        if (follower) clearInterval(follower);
        follower = null;
      };
    },
  };
}

/** Whether `got` is `Bearer <token>`, compared in constant time. */
function bearerOk(got: string | undefined, token: string) {
  const want = Buffer.from(`Bearer ${token}`);
  const have = Buffer.from(got ?? "");
  return have.length === want.length && timingSafeEqual(have, want);
}

/**
 * The calls the service app makes into Warpcore, on a port of their own that nginx never forwards: which
 * tasks hold a VM (an update waits for them), and holding new tasks while it runs.
 */
export function internalUpdateRoutes(opts: { token: string; tasks: UpdateTasks }) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    if (!bearerOk(c.req.header("authorization"), opts.token)) return c.json({ error: "this call needs the service app's token" }, 401);
    await next();
  });
  app.get("/internal/updates/blockers", async (c) => c.json({ blockers: (await opts.tasks.holdingVms()).map((b) => b.title) }));
  app.post("/internal/updates/hold", async (c) => {
    const body = z.object({ hold: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "hold: true or false" }, 400);
    opts.tasks.hold(body.data.hold);
    return c.json({ hold: body.data.hold });
  });
  return app;
}

export { UpdateModeRequest };
