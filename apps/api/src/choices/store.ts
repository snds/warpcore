import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ChoiceChange, ChoiceDevice, Choices, ChoicesKept } from "@warpcore/contracts/sync";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";

const Kept = ChoicesKept.extend({ choices: Choices });
type Kept = z.infer<typeof Kept>;

const CHANGES = 50;
const DEVICES = 20;
/** Everything one person has here, changes too. The oldest changes go first. */
const MOST_CHARS = 4_000_000;
/** Trying out sizes one after another is one change, not ten. */
const ONE_CHANGE_MS = 5 * 60_000;
const GONE_MS = 90 * 24 * 60 * 60_000;

export class TooMuch extends Error {}

/** Each choice goes the way it changed. Changed on both sides, the one already here stands, and the other is `lost`. */
export function joinChoices(base: Choices, here: Choices, mine: Choices): { both: Choices; lost: Choices } {
  const [both, lost] = [new Map(Object.entries(here)), new Map<string, string>()];
  for (const name of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    const [was, now, theirs] = [Object.hasOwn(base, name) ? base[name] : undefined, Object.hasOwn(mine, name) ? mine[name] : undefined, Object.hasOwn(here, name) ? here[name] : undefined];
    if (now === was || now === theirs) continue;
    if (theirs !== was) {
      if (now !== undefined) lost.set(name, now);
    } else if (now === undefined) both.delete(name);
    else both.set(name, now);
  }
  return { both: Object.fromEntries(both), lost: Object.fromEntries(lost) };
}

const changed = (from: Choices, to: Choices): ChoiceChange["changes"] =>
  Object.fromEntries([...new Set([...Object.keys(from), ...Object.keys(to)])].sort().filter((it) => from[it] !== to[it]).map((it) => [it, [from[it] ?? null, to[it] ?? null]]));

/** Adds one change to the list, or goes on with the last when it's the same device still at the same thing. */
function note(kept: Kept, to: Choices, device: string, at: Date): void {
  const changes = changed(kept.choices, to);
  const names = Object.keys(changes);
  if (names.length === 0) return;
  const last = kept.changes[0];
  if (last && last.device === device && at.getTime() - Date.parse(last.at) < ONE_CHANGE_MS && Object.keys(last.changes).join("\n") === names.join("\n")) {
    kept.changes.shift();
    const still = Object.entries(changes).map(([it, [, now]]) => [it, [last.changes[it]![0], now]] as const);
    if (still.some(([, [was, now]]) => was !== now)) kept.changes.unshift({ ...last, at: at.toISOString(), changes: Object.fromEntries(still.map(([it, both]) => [it, [...both]])) });
  } else kept.changes.unshift({ id: randomUUID(), at: at.toISOString(), device, changes });
  kept.choices = to;
}

/** A person's choices on every device, by their Access subject: one `app_settings` row each. */
export function createChoiceStore(db: Db, now: () => number = Date.now) {
  const keyOf = (sub: string) => `choices:${sub}`;
  const read = (value: unknown): Kept => Kept.catch({ choices: {}, devices: [], changes: [] }).parse(value);

  /** One at a time for each person, so two devices at once both count. */
  const change = <T>(sub: string, work: (kept: Kept, at: Date) => T): Promise<T> =>
    db.transaction(async (tx) => {
      const mine = eq(appSettings.key, keyOf(sub));
      await tx.insert(appSettings).values({ key: keyOf(sub), value: {} }).onConflictDoNothing();
      const [row] = await tx.select().from(appSettings).where(mine).for("update");
      const kept = read(row?.value);
      const at = new Date(now());
      const answer = work(kept, at);
      kept.changes = kept.changes.slice(0, CHANGES);
      while (JSON.stringify(kept).length > MOST_CHARS) if (!kept.changes.pop()) throw new TooMuch();
      await tx.update(appSettings).set({ value: kept, updatedAt: at }).where(mine);
      return answer;
    });
  const seen = (kept: Kept, device: ChoiceDevice, at: Date) => {
    const others = kept.devices.filter((it) => it.id !== device.id && at.getTime() - Date.parse(it.at) < GONE_MS);
    kept.devices = [{ ...device, at: at.toISOString() }, ...others].slice(0, DEVICES);
  };

  return {
    async kept(sub: string): Promise<ChoicesKept> {
      const [row] = await db.select().from(appSettings).where(eq(appSettings.key, keyOf(sub)));
      const { devices, changes } = read(row?.value);
      return { devices, changes };
    },
    async choices(sub: string): Promise<Choices> {
      const [row] = await db.select().from(appSettings).where(eq(appSettings.key, keyOf(sub)));
      return read(row?.value).choices;
    },
    /** What a device changed since it last asked, joined with what the others did. Only a name: what the server had, which isn't a device. */
    join: (sub: string, device: ChoiceDevice | string, base: Choices, mine: Choices): Promise<Choices> =>
      change(sub, (kept, at) => {
        if (typeof device !== "string") seen(kept, device, at);
        const name = typeof device === "string" ? device : device.name;
        const { both, lost } = joinChoices(base, kept.choices, mine);
        // What didn't win is kept as a change of its own, just before what did, so the person can go back to it.
        if (Object.keys(lost).length > 0) {
          const winner = kept.changes.find((it) => Object.keys(lost).some((one) => Object.hasOwn(it.changes, one)))?.device ?? name;
          const theirs = { ...both, ...lost };
          note(kept, theirs, name, at);
          kept.changes.unshift({ id: randomUUID(), at: at.toISOString(), device: winner, changes: changed(theirs, both) });
          kept.choices = both;
        } else note(kept, both, name, at);
        return kept.choices;
      }),
    /** Everything as it was right after that change. Going back is a change too. Null: that one isn't kept anymore. */
    back: (sub: string, to: string, device: ChoiceDevice): Promise<Choices | null> =>
      change(sub, (kept, at) => {
        const until = kept.changes.findIndex((it) => it.id === to);
        if (until < 0) return null;
        seen(kept, device, at);
        const then = new Map(Object.entries(kept.choices));
        for (const { changes } of kept.changes.slice(0, until)) for (const [name, [was]] of Object.entries(changes)) if (was === null) then.delete(name);
          else then.set(name, was);
        const [choices, before] = [Object.fromEntries(then), kept.choices];
        const changes = changed(before, choices);
        if (Object.keys(changes).length > 0) kept.changes.unshift({ id: randomUUID(), at: at.toISOString(), device: device.name, changes });
        kept.choices = choices;
        return choices;
      }),
  };
}
export type ChoiceStore = ReturnType<typeof createChoiceStore>;
