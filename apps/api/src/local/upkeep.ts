import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ChangeUpkeepNetwork, UpkeepNetwork } from "@warpcore/contracts/this-computer";

/**
 * What the workspace's nightly upkeep may reach from this computer. One saved value, which Synapse, the workspace's own
 * timer and Warpcore share, so a switch turned off here is off in all three.
 */
export interface Upkeep {
  /** Null when no upkeep is set up on this computer. */
  network(): Promise<UpkeepNetwork | null>;
  change(to: ChangeUpkeepNetwork): Promise<UpkeepNetwork | null>;
}

const OFF: UpkeepNetwork = { github: false, trackers: false };
const isObject = (it: unknown): it is Record<string, unknown> => typeof it === "object" && it !== null && !Array.isArray(it);

export function createUpkeep(base = join(homedir(), ".config", "snds-workspace")): Upkeep {
  const file = join(base, "upkeep-settings.json");
  const here = () => access(join(base, "lib", "current", "09-tools", "upkeep.py")).then(() => true, () => false);

  /** Read as upkeep reads it: with no file both are on, and with one that can't be read both are off. */
  async function read(): Promise<{ saved: Record<string, unknown>; network: UpkeepNetwork }> {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (err) {
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      return { saved: {}, network: missing ? { github: true, trackers: true } : OFF };
    }
    let saved: unknown;
    try {
      saved = JSON.parse(text);
    } catch {
      return { saved: {}, network: OFF };
    }
    if (!isObject(saved)) return { saved: {}, network: OFF };
    if (!isObject(saved.network)) return { saved, network: OFF };
    const { github = true, trackers = true } = saved.network;
    return { saved, network: typeof github === "boolean" && typeof trackers === "boolean" ? { github, trackers } : OFF };
  }

  // One change at a time, so two quick ones both count.
  let last: Promise<unknown> = Promise.resolve();
  async function save(to: ChangeUpkeepNetwork) {
    if (!(await here())) return null;
    const { saved, network } = await read();
    const next = { github: to.github ?? network.github, trackers: to.trackers ?? network.trackers };
    await mkdir(base, { recursive: true });
    const part = `${file}.${randomUUID()}`;
    await writeFile(part, `${JSON.stringify({ ...saved, schema_version: 1, network: next }, null, 2)}\n`);
    await rename(part, file);
    return next;
  }

  return {
    network: async () => ((await here()) ? (await read()).network : null),
    change: (to) => {
      const next = last.then(() => save(to));
      last = next.catch(() => {});
      return next;
    },
  };
}
