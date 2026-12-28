import { createHash } from "node:crypto";
import { PushDevice, type PushWords } from "@warpcore/contracts/push";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { automationRuns, automations, projects, pushDevices, pushKey, sessions, tasks } from "../db/schema";
import type { Tray } from "../notifications/tray";
import type { Sealer } from "../sources/seal";
import { authorization, encrypt, isPushService, makeSigningKey, type SigningKey } from "./message";

const KEY = "server";
const DEVICES_MAX = 20;
const LOOK_MS = 10_000;
/** The tray asks other services, so it's looked at less often. */
const TRAY_MS = 60_000;
/** A change can be saved a moment after its own time, so each look reaches back a little past the last one. */
const SLACK_MS = 60_000;
/** How long a push service holds one for a device that's off. After a day it's no news. */
const TTL_SECONDS = 24 * 3600;

const hashOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("base64url");
const binding = (ownerSub: string, hash: string) => `push:${ownerSub}:${hash}`;
const short = (text: string, max = 140) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

type Waiting = { kind: string; question?: string; summary?: string } | null;

/** What a task's state says to someone who isn't looking. Null: nothing worth a notification. A work task keeps its words to itself. */
export function wordsFor(task: { id: string; title: string; state: string; waiting: Waiting; work: boolean; done: boolean }): PushWords | null {
  const title =
    task.state === "failed" ? "Work failed" : task.state === "done" ? (task.done ? "Work done" : null) : task.state !== "needs_you" ? null : task.waiting?.kind === "question" ? "Warpcore has a question" : task.waiting?.kind === "proposal" ? "Changes to review" : "Work finished, take a look";
  if (!title) return null;
  const words = task.work ? "From a work project" : task.waiting?.kind === "question" && task.waiting.question ? `${task.title}: ${task.waiting.question}` : task.title;
  return { title, body: short(words), path: `/tasks/${task.id}${task.waiting?.kind === "proposal" ? "/review" : ""}`, tag: `task:${task.id}` };
}

/**
 * Notifications when something needs the person: a task that asks, fails or has work to review, a check-in's answer
 * they asked for, a reminder, something in the tray that stopped working. A look every few seconds, not a hook in every place that can change one, so nothing is
 * missed and an ask that answers itself says nothing. What the person already saw in the app stays quiet.
 */
export function createPush({ db, sealer, tray = null, fetchFn = fetch, now = Date.now }: { db: Db; sealer: Sealer | null; tray?: Pick<Tray, "look"> | null; fetchFn?: typeof fetch; now?: () => number }) {
  let signing: Promise<SigningKey> | null = null;
  /** What each open task last said, so it's said once. Null until the first look, which only learns. */
  let said: Map<string, string> | null = null;
  const began = now();
  let since = began;
  let toldRuns = new Set<string>();
  let trayAt = 0;

  /** What stopped working since the last look at each person's tray. Anything less waits in the tray. */
  const lookAtTrays = async (owners: string[]) => {
    if (!tray || now() - trayAt < TRAY_MS) return;
    trayAt = now();
    for (const sub of owners) {
      for (const it of await tray.look({ sub, owner: null })) {
        if (it.tone === "stopped") await send(sub, { title: it.title, body: short(it.body), path: "/notifications", tag: `notification:${it.id}` });
      }
    }
  };

  const signingKey = () =>
    (signing ??= (async () => {
      const made = await makeSigningKey();
      await db.insert(pushKey).values({ id: KEY, publicKey: made.publicKey, privateSealed: sealer!.seal(JSON.stringify(made.privateJwk), "push:key") }).onConflictDoNothing();
      const [row] = await db.select().from(pushKey).where(eq(pushKey.id, KEY));
      return { publicKey: row!.publicKey, privateJwk: JSON.parse(sealer!.open(row!.privateSealed, "push:key")) as SigningKey["privateJwk"] };
    })().catch((error: unknown) => {
      signing = null;
      throw error;
    }));

  /** To each of a person's devices. One that's gone is forgotten; any other failure is left, as the app shows it too. */
  const send = async (ownerSub: string, words: PushWords): Promise<void> => {
    if (!sealer) return;
    const rows = await db.select().from(pushDevices).where(eq(pushDevices.ownerSub, ownerSub));
    await Promise.all(
      rows.map(async (row) => {
        try {
          const device = PushDevice.parse(JSON.parse(sealer.open(row.deviceSealed, binding(ownerSub, row.endpointHash))));
          if (!isPushService(device.endpoint)) return;
          const response = await fetchFn(device.endpoint, {
            method: "POST",
            redirect: "error",
            headers: { authorization: await authorization(device.endpoint, await signingKey(), now()), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(TTL_SECONDS), urgency: "high" },
            body: new Uint8Array(encrypt(JSON.stringify(words), device.keys)),
            signal: AbortSignal.timeout(10_000),
          });
          if (response.status === 404 || response.status === 410) await db.delete(pushDevices).where(eq(pushDevices.endpointHash, row.endpointHash));
          else if (!response.ok) console.error(`a notification was refused: ${response.status}`);
        } catch (error) {
          // Never the address: it's what lets someone write to the device.
          console.error(`a notification failed: ${error instanceof Error ? error.name : "unknown"}`);
        }
      }),
    );
  };

  const look = async (): Promise<void> => {
    const owners = [...new Set((await db.select({ sub: pushDevices.ownerSub }).from(pushDevices)).map((it) => it.sub))];
    const from = new Date(Math.max(began, since - SLACK_MS));
    const next = now();
    const before = said;
    const rows = owners.length
      ? await db
          .select({ id: tasks.id, ownerSub: tasks.ownerSub, title: tasks.title, state: tasks.state, waiting: tasks.waiting, seenAt: tasks.seenAt, updatedAt: tasks.updatedAt, notify: projects.notify, side: projects.partition, chatSide: sessions.partition })
          .from(tasks)
          .leftJoin(projects, eq(projects.id, tasks.projectId))
          .leftJoin(sessions, eq(sessions.id, tasks.sessionId))
          .where(and(inArray(tasks.ownerSub, owners), inArray(tasks.state, ["needs_you", "failed", "done"])))
          .orderBy(desc(tasks.updatedAt))
          .limit(500)
      : [];
    const saying = new Map(rows.map((it) => [it.id, JSON.stringify([it.state, it.waiting])]));
    said = saying;
    since = next;
    await lookAtTrays(owners);
    // The first look since the server started: what waits already was said, or is on the screen.
    if (!before) return;
    for (const it of rows) {
      if (before.get(it.id) === saying.get(it.id) || it.notify === "nothing" || it.updatedAt < from) continue;
      if (it.seenAt && it.seenAt >= it.updatedAt) continue;
      const words = wordsFor({ ...it, waiting: it.waiting as Waiting, work: it.side === "work" || it.chatSide === "work", done: it.notify === "needs_you_and_done" });
      if (words) await send(it.ownerSub, words);
    }
    if (!owners.length) return void (toldRuns = new Set());
    const runs = await db
      .select({ id: automationRuns.id, ownerSub: automationRuns.ownerSub, outcome: automationRuns.outcome, message: automationRuns.message, sessionId: automationRuns.sessionId, title: automations.title, side: projects.partition, chatSide: sessions.partition })
      .from(automationRuns)
      .innerJoin(automations, eq(automations.id, automationRuns.automationId))
      .leftJoin(projects, eq(projects.id, automations.projectId))
      .leftJoin(sessions, eq(sessions.id, automationRuns.sessionId))
      .where(and(inArray(automationRuns.ownerSub, owners), inArray(automationRuns.outcome, ["reminded", "asked", "needs_approval"]), isNull(automationRuns.seenAt), gt(automationRuns.at, from)));
    const already = toldRuns;
    toldRuns = new Set(runs.map((it) => it.id));
    for (const it of runs) {
      if (already.has(it.id)) continue;
      const title = it.outcome === "reminded" ? "Reminder" : it.outcome === "asked" ? "Check-in" : "Needs your OK";
      await send(it.ownerSub, { title, body: it.side === "work" || it.chatSide === "work" ? "From a work project" : short(it.outcome === "reminded" ? it.message : it.title), path: it.sessionId ? `/c/${it.sessionId}` : "/", tag: `run:${it.id}` });
    }
  };

  return {
    /** Null without a key to keep things sealed with: then nobody is offered notifications. */
    publicKey: async () => (sealer ? (await signingKey()).publicKey : null),

    add: async (ownerSub: string, device: PushDevice): Promise<"ok" | "refused" | "unavailable"> => {
      if (!sealer) return "unavailable";
      if (!isPushService(device.endpoint)) return "refused";
      const endpointHash = hashOf(device.endpoint);
      const values = { ownerSub, deviceSealed: sealer.seal(JSON.stringify(device), binding(ownerSub, endpointHash)) };
      // The same browser signed in as someone else now is theirs.
      await db.insert(pushDevices).values({ endpointHash, ...values }).onConflictDoUpdate({ target: pushDevices.endpointHash, set: values });
      const old = await db.select({ hash: pushDevices.endpointHash }).from(pushDevices).where(eq(pushDevices.ownerSub, ownerSub)).orderBy(desc(pushDevices.createdAt)).offset(DEVICES_MAX);
      if (old.length) await db.delete(pushDevices).where(inArray(pushDevices.endpointHash, old.map((it) => it.hash)));
      return "ok";
    },

    remove: async (ownerSub: string, endpoint: string) => {
      await db.delete(pushDevices).where(and(eq(pushDevices.ownerSub, ownerSub), eq(pushDevices.endpointHash, hashOf(endpoint))));
    },

    look,

    start(): () => void {
      if (!sealer) return () => undefined;
      let busy = false;
      const run = async () => {
        if (busy) return;
        busy = true;
        await look().catch((error: unknown) => console.error(`looking for what to notify failed: ${error instanceof Error ? error.name : "unknown"}`));
        busy = false;
      };
      void run();
      const timer = setInterval(() => void run(), LOOK_MS);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}
export type Push = ReturnType<typeof createPush>;
