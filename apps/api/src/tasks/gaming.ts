import type { AliasInfo, TaskPolicy } from "@warpcore/contracts";

/**
 * inf-10: what the runner does with a task while the desktop games. The desktop's model server stops for a
 * game (inf-09's gamewatch says when), so a task on a desktop alias either holds at its last checkpoint
 * (`pause`) and goes on when the game ends, or moves to its alias's fallback (`migrate`) and finishes there.
 * `auto`, the default, moves urgent tasks and holds the rest (dec-03). Tasks on aliases the game doesn't touch
 * carry on.
 */

/** Whether the desktop is gaming, and word when that changes. Gamewatch's sensor in production; a fake in tests. */
export interface GamingSignal {
  gaming(): boolean;
  /** Called with each change, not the current value. Returns what unsubscribes. */
  onChange(listener: (gaming: boolean) => void): () => void;
}

/** Which aliases a game takes away, and where a task on one can go instead. */
export type Lanes = {
  onDesktop(alias: string): boolean;
  /** An alias the game doesn't use, for a task to move to, or null if there's none. */
  migrateTo(alias: string): string | null;
};

export type GamingMove = "pause" | "migrate" | "none";

/** What a task does when gaming starts, or when it would start during a game. */
export function gamingMove(task: { alias: string; policy: TaskPolicy; urgent: boolean }, lanes: Lanes): GamingMove {
  if (!lanes.onDesktop(task.alias)) return "none";
  const wants = task.policy === "auto" ? (task.urgent ? "migrate" : "pause") : task.policy;
  // With nowhere to go, holding is the move that leaves the game alone.
  return wants === "migrate" && lanes.migrateTo(task.alias) ? "migrate" : "pause";
}

/** Model providers that run on the desktop, in LiteLLM's terms. */
export const DESKTOP_PROVIDERS = ["ollama", "ollama_chat"];

/**
 * Lanes from the gateway's aliases. An alias is on the desktop when its model is served there. It moves to
 * `<alias>-fallback` only when that's one of `targets`, the aliases set up for it: the same cloud model the
 * gateway's own fallback would reach, but named, so the task stays there rather than switching back mid-job
 * when the desktop returns.
 */
export function lanesFrom(aliases: AliasInfo[], targets: string[], providers: string[] = DESKTOP_PROVIDERS): Lanes {
  const local = new Set(aliases.filter((info) => providers.includes(info.model.split("/")[0] ?? "")).map((info) => info.alias));
  const allowed = new Set(targets);
  return {
    onDesktop: (alias) => local.has(alias),
    migrateTo: (alias) => (allowed.has(`${alias}-fallback`) ? `${alias}-fallback` : null),
  };
}

/** A signal set by hand: the fake for tests, and "never gaming" where there's no desktop to watch. */
export function manualSignal(initial = false) {
  let gaming = initial;
  const listeners = new Set<(gaming: boolean) => void>();
  return {
    gaming: () => gaming,
    onChange(listener: (gaming: boolean) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(next: boolean) {
      if (next === gaming) return;
      gaming = next;
      for (const listener of listeners) listener(next);
    },
  };
}

/**
 * Gamewatch's Home Assistant sensor, read every `pollMs`. Its state is `gaming` while the desktop games, and
 * gamewatch already waits out a relaunch before it says `normal`. If Home Assistant can't be reached, the last
 * reading stands, so a blip doesn't resume tasks under a game. The token is read from the environment each
 * time and never logged.
 */
export function homeAssistantSignal(options: { url: string; token: () => string | undefined; sensor?: string; pollMs?: number; fetchFn?: typeof fetch; log?: (line: string) => void }) {
  const sensor = options.sensor ?? "sensor.warpcore_desktop";
  const doFetch = options.fetchFn ?? fetch;
  const log = options.log ?? ((line: string) => console.warn(line));
  const signal = manualSignal(false);
  let failing = false;

  async function poll(): Promise<void> {
    const token = options.token();
    if (!token) return;
    try {
      const response = await doFetch(`${options.url.replace(/\/$/, "")}/api/states/${sensor}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`Home Assistant answered ${response.status}`);
      const body = (await response.json()) as { state?: unknown };
      failing = false;
      signal.set(String(body.state ?? "").toLowerCase() === "gaming");
    } catch (error) {
      if (!failing) log(`gaming signal: can't read ${sensor}, keeping the last reading: ${error instanceof Error ? error.message : "unknown"}`);
      failing = true;
    }
  }

  return {
    gaming: signal.gaming,
    onChange: signal.onChange,
    /** One reading now. Await it before the runner recovers, so a restart mid-game doesn't resume what it held. */
    poll,
    /** Reads every `pollMs`. Returns what stops it. */
    start() {
      const timer = setInterval(() => void poll(), options.pollMs ?? 15_000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}
