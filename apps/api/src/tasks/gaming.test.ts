import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AliasInfo, Checkpoint, EngineAdapter, EngineEvent, SandboxHandle, TaskSpec, TaskView } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import type { SandboxClient } from "../engines/sandbox-client";
import type { TaskKeys } from "../engines/task-keys";
import { createSessionStore } from "../sessions/store";
import { gamingMove, homeAssistantSignal, lanesFrom, manualSignal } from "./gaming";
import { createTaskRunner } from "./runner";
import { createTaskStore } from "./store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const REPO = { remote: "https://github.com/octocat/Hello-World.git", baseRef: "master" };
const ALIASES: AliasInfo[] = [
  { alias: "coding", description: "", model: "ollama_chat/qwen3-coder:30b", fallback: "anthropic/claude-sonnet-5-5" },
  { alias: "coding-fallback", description: "", model: "anthropic/claude-sonnet-5-5", fallback: "anthropic/claude-sonnet-5-5" },
  { alias: "general", description: "", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "strongest", description: "", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];
const lanes = lanesFrom(ALIASES, ["coding-fallback"]);

/**
 * An engine whose steps end when the test says. A pause takes effect at the next step boundary, as the
 * adapters' contract says: the stream ends there and the pause resolves with where it stood.
 */
class SteppingEngine implements EngineAdapter {
  id = "claude-code" as const;
  calls: { alias: string; from: number }[] = [];
  private open = new Map<string, () => void>();
  private pauses = new Map<string, { resolve: (checkpoint: Checkpoint) => void; reject: (error: Error) => void }>();
  private live = new Set<string>();
  constructor(private steps = 2) {}

  private async *run(taskId: string, alias: string, from: number): AsyncGenerator<EngineEvent> {
    this.calls.push({ alias, from });
    this.live.add(taskId);
    try {
      for (let step = from; step < this.steps; step++) {
        yield { type: "step_started", step, title: `Step ${step}` };
        await new Promise<void>((done) => this.open.set(taskId, done));
        yield { type: "step_done", step, summary: `Did step ${step}` };
        const pause = this.pauses.get(taskId);
        if (pause) {
          this.pauses.delete(taskId);
          pause.resolve({ taskId, step, taskFile: "work so far", stepLog: [], summary: `Paused after step ${step}`, createdAt: new Date(0).toISOString() });
          return;
        }
      }
    } finally {
      this.live.delete(taskId);
      this.pauses.get(taskId)?.reject(new Error("the task ended before it could pause"));
      this.pauses.delete(taskId);
    }
  }
  /** True while a step is open, waiting on `finishStep`. */
  inStep = (taskId: string) => this.open.has(taskId);
  finishStep(taskId: string) {
    const done = this.open.get(taskId);
    this.open.delete(taskId);
    done?.();
  }
  start(task: TaskSpec, _sandbox: SandboxHandle) {
    return this.run(task.id, task.alias, 0);
  }
  resume(checkpoint: Checkpoint, alias: string, _sandbox: SandboxHandle) {
    return this.run(checkpoint.taskId, alias, checkpoint.step + 1);
  }
  pause(taskId: string): Promise<Checkpoint> {
    if (!this.live.has(taskId)) return Promise.reject(new Error("that task isn't running"));
    return new Promise((resolve, reject) => this.pauses.set(taskId, { resolve, reject }));
  }
  async cancel(taskId: string) {
    this.finishStep(taskId);
  }
}

const sandboxes: SandboxClient = {
  async create() {
    return { id: "s", workdir: "/work", gateway: { baseUrl: "http://gw", apiKey: "placeholder" }, exec: async function* () {}, stop: async () => undefined };
  },
};
const keyAliases: string[] = [];
const keys: TaskKeys = {
  issue: async ({ alias }) => {
    keyAliases.push(alias);
    return "sk-task";
  },
  revoke: async () => 0.01,
};

let engine: SteppingEngine;
let signal: ReturnType<typeof manualSignal>;

function setup() {
  const store = createTaskStore(db);
  const runner = createTaskRunner({ store, parts: { adapter: engine, sandboxes, keys }, gaming: { signal, lanes } });
  const stopFollowing = runner.followGaming();
  const app = createApp({ verify: async (token: string) => ({ email: `${token}@example.com`, sub: token }) }, createSessionStore(db), null, null, null, undefined, null, { store, runner }, null);
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: "alice", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return (await response.json().catch(() => null)) as { task: TaskView; trace: { event: { type: string; how?: string; alias?: string } }[] };
  };
  const task = async (id: string) => (await call("GET", `/tasks/${id}`)).task;
  const gamingTrace = async (id: string) => (await call("GET", `/tasks/${id}`)).trace.filter((entry) => entry.event.type === "gaming").map((entry) => entry.event);
  /** A planned task, started. */
  async function started(options: { alias?: string; policy?: string; urgent?: boolean } = {}) {
    const session = (await call("POST", "/sessions", { title: "Work" })) as unknown as { session: { id: string } };
    const made = await call("POST", `/sessions/${session.session.id}/tasks`, { instructions: "Tidy up", repo: REPO, ...options });
    await call("POST", `/tasks/${made.task.id}/start`);
    return made.task.id;
  }
  return { store, runner, stopFollowing, task, gamingTrace, started };
}

/** Lets the runner's promises run until `check` holds. */
async function until(check: () => boolean | Promise<boolean>) {
  for (let tries = 0; tries < 500; tries++) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 2));
  }
  throw new Error("timed out");
}

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
});
beforeEach(async () => {
  await db.execute(sql`delete from sessions`);
  engine = new SteppingEngine();
  signal = manualSignal(false);
  keyAliases.length = 0;
});

describe("what a game asks of a task", () => {
  it("holds or moves only tasks on the desktop's model, and moves only where there's somewhere to go", () => {
    expect(gamingMove({ alias: "coding", policy: "pause", urgent: true }, lanes)).toBe("pause");
    expect(gamingMove({ alias: "coding", policy: "migrate", urgent: false }, lanes)).toBe("migrate");
    expect(gamingMove({ alias: "coding", policy: "auto", urgent: false }, lanes)).toBe("pause");
    expect(gamingMove({ alias: "coding", policy: "auto", urgent: true }, lanes)).toBe("migrate");
    // No general-fallback in this gateway, so it holds rather than staying under the game.
    expect(gamingMove({ alias: "general", policy: "migrate", urgent: false }, lanes)).toBe("pause");
    expect(gamingMove({ alias: "strongest", policy: "pause", urgent: false }, lanes)).toBe("none");
    expect(gamingMove({ alias: "coding-fallback", policy: "pause", urgent: false }, lanes)).toBe("none");
  });

  it("finds the desktop's aliases by their model's provider", () => {
    expect(ALIASES.map((info) => lanes.onDesktop(info.alias))).toEqual([true, false, true, false]);
    expect(lanes.migrateTo("coding")).toBe("coding-fallback");
    expect(lanes.migrateTo("general")).toBeNull();
    // Only where moving is set up: a fallback alias the task keys can't use would fail the task.
    expect(lanesFrom(ALIASES, []).migrateTo("coding")).toBeNull();
  });
});

describe("the runner while the desktop games", () => {
  it("pauses a task at its next step, holds it through the game, and picks it up from there after", async () => {
    const { started, task, gamingTrace, runner } = setup();
    const id = await started({ policy: "pause" });
    await until(() => engine.inStep(id));

    signal.set(true);
    engine.finishStep(id);
    await until(async () => (await task(id)).state === "paused");
    expect((await task(id)).gaming).toMatchObject({ how: "paused", fromAlias: "coding" });
    expect((await task(id)).stepsDone).toBe(1);

    signal.set(false);
    await until(() => engine.inStep(id));
    expect((await task(id)).state).toBe("working");
    engine.finishStep(id);
    await runner.settled();

    const done = await task(id);
    // D13 (T1.7): a run that ends with no changes waits on the person with its result.
    expect(done).toMatchObject({ state: "needs_you", waiting: { kind: "result" }, alias: "coding", gaming: null, stepsDone: 2 });
    expect(engine.calls).toEqual([
      { alias: "coding", from: 0 },
      { alias: "coding", from: 1 },
    ]);
    expect(await gamingTrace(id)).toEqual([
      { type: "gaming", how: "paused" },
      { type: "gaming", how: "resumed" },
    ]);
  });

  it("moves an urgent task to its fallback at once, and leaves it there when the game ends", async () => {
    const { started, task, gamingTrace, runner } = setup();
    const id = await started({ urgent: true });
    await until(() => engine.inStep(id));

    signal.set(true);
    engine.finishStep(id);
    await until(() => engine.calls.length === 2 && engine.inStep(id));
    expect(engine.calls[1]).toEqual({ alias: "coding-fallback", from: 1 });
    expect(keyAliases).toEqual(["coding", "coding-fallback"]);

    signal.set(false);
    engine.finishStep(id);
    await runner.settled();
    expect(await task(id)).toMatchObject({ state: "needs_you", waiting: { kind: "result" }, alias: "coding-fallback", gaming: { how: "migrated", fromAlias: "coding" } });
    expect(engine.calls).toHaveLength(2);
    expect(await gamingTrace(id)).toEqual([{ type: "gaming", how: "migrated", alias: "coding-fallback" }]);
  });

  it("doesn't start a task under a game: it waits, or starts on the fallback", async () => {
    const { started, task, runner } = setup();
    signal.set(true);
    const waits = await started();
    const moves = await started({ policy: "migrate" });
    await until(() => engine.inStep(moves));
    expect(await task(waits)).toMatchObject({ state: "paused", gaming: { how: "paused" } });
    expect(engine.calls).toEqual([{ alias: "coding-fallback", from: 0 }]);
    engine.finishStep(moves);
    await until(() => engine.inStep(moves));
    engine.finishStep(moves);

    signal.set(false);
    await until(() => engine.inStep(waits));
    expect(engine.calls.at(-1)).toEqual({ alias: "coding", from: 0 });
    engine.finishStep(waits);
    await until(() => engine.inStep(waits));
    engine.finishStep(waits);
    await runner.settled();
    expect((await task(waits)).state).toBe("needs_you");
  });

  it("leaves tasks the game doesn't touch alone", async () => {
    const { started, task, runner } = setup();
    const id = await started({ alias: "strongest" });
    await until(() => engine.inStep(id));
    signal.set(true);
    engine.finishStep(id);
    await until(() => engine.inStep(id));
    engine.finishStep(id);
    await runner.settled();
    expect(await task(id)).toMatchObject({ state: "needs_you", waiting: { kind: "result" }, gaming: null });
    expect(engine.calls).toHaveLength(1);
  });

  it("finishes a run that ends before it reaches a step boundary as it would have", async () => {
    engine = new SteppingEngine(1);
    const { started, task, runner } = setup();
    const id = await started();
    await until(() => engine.inStep(id));
    // The pause is asked, but the run ends on its own before the engine can stop at a boundary.
    engine.pause = () => Promise.reject(new Error("the task ended before it could pause"));
    signal.set(true);
    engine.finishStep(id);
    await runner.settled();
    expect((await task(id)).state).toBe("needs_you");
  });

  it("stops a held task, and a restart after the game lets what it held go on", async () => {
    const first = setup();
    const stopped = await first.started();
    const held = await first.started();
    await until(() => engine.inStep(stopped) && engine.inStep(held));
    signal.set(true);
    engine.finishStep(stopped);
    engine.finishStep(held);
    await until(async () => (await first.task(held)).state === "paused" && (await first.task(stopped)).state === "paused");
    await first.runner.stop(stopped);
    expect(await first.task(stopped)).toMatchObject({ state: "stopped", outcome: "Stopped." });
    first.stopFollowing();

    // The API restarts after the game has ended.
    signal = manualSignal(false);
    const second = setup();
    await second.runner.recover();
    await until(() => engine.inStep(held));
    expect(engine.calls.at(-1)).toEqual({ alias: "coding", from: 1 });
    engine.finishStep(held);
    await second.runner.settled();
    expect((await second.task(held)).state).toBe("needs_you");
    expect((await second.task(stopped)).state).toBe("stopped");
  });
});

describe("gamewatch's sensor in Home Assistant", () => {
  it("follows the sensor, keeps the last reading through an outage, and never asks without a token", async () => {
    const answers: (string | Error)[] = ["gaming", new Error("down"), "normal"];
    const asked: { url: string; auth: string }[] = [];
    let token: string | undefined = "ha-token";
    const fetchFn = (async (url: string, init: RequestInit) => {
      asked.push({ url, auth: new Headers(init.headers).get("authorization") ?? "" });
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify({ state: next }));
    }) as unknown as typeof fetch;
    const logged: string[] = [];
    const ha = homeAssistantSignal({ url: "http://ha.local:8123/", token: () => token, fetchFn, log: (line) => logged.push(line) });
    const seen: boolean[] = [];
    ha.onChange((on) => seen.push(on));

    await ha.poll();
    expect(ha.gaming()).toBe(true);
    await ha.poll();
    expect(ha.gaming()).toBe(true);
    await ha.poll();
    expect(ha.gaming()).toBe(false);
    expect(seen).toEqual([true, false]);
    expect(asked[0]).toEqual({ url: "http://ha.local:8123/api/states/sensor.warpcore_desktop", auth: "Bearer ha-token" });
    expect(logged).toHaveLength(1);
    expect(logged.join()).not.toContain("ha-token");

    token = undefined;
    await ha.poll();
    expect(asked).toHaveLength(3);
  });
});
