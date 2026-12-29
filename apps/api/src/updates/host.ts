import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UpdateRefused, type Updates, type UpdateTasks } from "./service";
import { createServiceAppUpdates, type EngineStatus, type ServiceAppClient } from "./service-app";

/**
 * The updater on the server itself (deploy/host/update.sh): a script the server runs every minute, outside any
 * container. This API never touches Docker or the checkout. It reads what the script wrote (`status/status`, read-only
 * here), and leaves small files for it to read (`requests/`): a check, an update or going back, when updates go in,
 * and whether work is running. The script matches each value against a fixed pattern and takes nothing else from here.
 */

const FOLLOW_MS = 3_000;
/** The script looks every minute. Past this with nothing under way, it isn't running any more. */
const SILENT_SEC = 10 * 60;
/** The longest a build and a swap may take. */
const SILENT_BUSY_SEC = 2 * 60 * 60;
const BUSY = new Set(["updating", "rolling_back"]);
const STATES = new Set<string>(["checking", "up_to_date", "available", "waiting", "updating", "rolling_back", "rolled_back", "failed"]);

type Host = { status: EngineStatus; seen: number; request: string; ask: string; hold: boolean };
type Request = { id: string; action: "check" | "update" | "rollback" };
type Policy = EngineStatus["policy"];

/** Whether the script has been set up on this server: its first run writes the status. */
export const hostUpdaterIn = (dir: string | null): boolean => !!dir && existsSync(join(dir, "status", "status"));

const lines = (text: string) =>
  text.split("\n").flatMap((line): [string, string][] => {
    const at = line.indexOf("=");
    return at > 0 ? [[line.slice(0, at), line.slice(at + 1)]] : [];
  });

export function parseHostStatus(text: string): Host {
  const all = lines(text);
  const values = new Map(all.filter(([k]) => k !== "history"));
  const get = (key: string) => values.get(key) ?? "";
  const state = get("state");
  return {
    seen: Number(get("seen")) || 0,
    request: get("request"),
    ask: get("ask"),
    hold: get("hold") === "1",
    status: {
      app: "warpcore",
      state: STATES.has(state) ? (state as EngineStatus["state"]) : "idle",
      version: get("version") || null,
      offered: get("offered") || null,
      downloaded: true,
      by_hand: false,
      previous: get("previous") || null,
      step: get("step") || null,
      blockers: [],
      supervisor_offered: null,
      error: get("error") || null,
      off: null,
      checked: Number(get("checked")) || null,
      policy: { auto_check: true, mode: "nothing_lost" },
      history: all
        .filter(([k]) => k === "history")
        .flatMap(([, v]) => {
          const [at, from, to, result, backup, automatic, ...error] = v.split("|");
          if (!Number(at) || !to || !result) return [];
          return [{ at: Number(at), from: from || null, to, result, backup: backup || null, automatic: automatic === "1", error: error.join("|") || null }];
        }),
      host: { database: get("database") === "1" },
    },
  };
}

export function createHostUpdates(opts: { dir: string; srcDir: string; tasks: UpdateTasks; now?: () => number; followMs?: number }): Updates {
  const now = () => Math.floor((opts.now ?? Date.now)() / 1000);
  const at = (...parts: string[]) => join(opts.dir, ...parts);
  // Whole or not at all: the script may read at any moment.
  const put = async (name: string, values: Record<string, string>) => {
    const next = at("requests", `.${name}.next`);
    await writeFile(next, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(""), { mode: 0o644 });
    await rename(next, at("requests", name));
  };
  const read = async () => parseHostStatus(await readFile(at("status", "status"), "utf8"));
  const kept = async (name: string) => new Map(lines(await readFile(at("requests", name), "utf8").catch(() => "")));

  async function policy(): Promise<Policy> {
    const p = await kept("policy");
    const auto_check = p.get("auto_check") !== "0";
    const [mode, from, to] = [p.get("mode"), p.get("from"), p.get("to")];
    if (mode === "window" && from && to) return { auto_check, mode, from, to };
    // Until the owner chooses: by itself, when nothing would be lost.
    return { auto_check, mode: mode === "manual" ? "manual" : "nothing_lost" };
  }

  async function status(): Promise<EngineStatus> {
    const [host, chosen, request] = await Promise.all([read(), policy(), kept("request")]);
    const e: EngineStatus = { ...host.status, policy: chosen };
    if (now() - host.seen > (BUSY.has(e.state) ? SILENT_BUSY_SEC : SILENT_SEC)) return { ...e, state: "off", off: "The server stopped looking for updates.", offered: null };
    // Asked for, and not picked up yet.
    const id = request.get("id");
    if (id && id !== host.request && !BUSY.has(e.state)) {
      if (request.get("action") === "check") return { ...e, state: "checking" };
      return { ...e, state: request.get("action") === "rollback" ? "rolling_back" : "updating", step: "request", error: null };
    }
    if (e.state === "waiting") e.blockers = (await opts.tasks.holdingVms()).map((b) => b.title);
    return e;
  }

  async function ask(action: Request["action"]) {
    const e = await status();
    if (e.state === "off") throw new UpdateRefused(e.off!);
    if (BUSY.has(e.state)) throw new UpdateRefused("An update is already under way.");
    if (action === "update" && !e.offered) throw new UpdateRefused("There's nothing newer. Check again.");
    if (action === "rollback" && !e.previous) throw new UpdateRefused("There's no earlier version to go back to.");
    await put("request", { id: randomUUID(), action });
  }

  const client: ServiceAppClient = {
    status,
    async call(_method, path, body) {
      if (path === "/v1/policy") {
        const p = body as Policy;
        await put("policy", { auto_check: p.auto_check ? "1" : "0", mode: p.mode, ...(p.mode === "window" && p.from && p.to ? { from: p.from, to: p.to } : {}) });
      } else await ask(path === "/v1/check" ? "check" : path === "/v1/rollback" ? "rollback" : "update");
      return status();
    },
  };

  /** The script asks before it restarts anything: new work is held only when none is running. */
  let held = false;
  let answered = "";
  let looking = false;
  const hold = (on: boolean) => {
    if (held !== on) opts.tasks.hold(on);
    held = on;
  };
  async function answer() {
    if (looking) return;
    looking = true;
    try {
      const host = await read();
      if (host.ask && host.ask !== answered) {
        const free = (await opts.tasks.holdingVms()).length === 0;
        hold(free);
        await put("free", { id: host.ask, free: free ? "1" : "0" });
        answered = host.ask;
      } else if (!host.ask) hold(host.hold);
    } catch {
      // Not answering is an answer: the script changes nothing without one.
    } finally {
      looking = false;
    }
  }

  const updates = createServiceAppUpdates({ client, srcDir: opts.srcDir });
  return {
    ...updates,
    async start() {
      // Back from the restart in the middle of an update: hold new work until the script says it's done.
      await answer();
      const timer = setInterval(() => void answer(), opts.followMs ?? FOLLOW_MS);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}
