import type { AgentUsage, Usage, UsedTokens } from "@warpcore/contracts";
import type { Providers } from "../providers";
import type { UsageCounts, Total, Used } from "./counts";
import type { Reading } from "./limits";
import type { ServerLeft } from "./server-left";

/** An agent as whoever connects it knows it. */
export type Agent = Pick<AgentUsage, "id" | "name" | "kind" | "cost" | "usageUrl"> & {
  connected: boolean;
  /** Asks the agent what's left. Null: it never says. */
  read: (() => Promise<Reading>) | null;
};

const FRESH_MS = 2 * 60_000;
/** After a reply the number has moved, so it's asked for sooner. */
const MOVED_MS = 15_000;
/** The first look gets this long before the page is answered without it. */
const FIRST_MS = 4_000;

type Seen = { reading: Reading | null; checkedAt: number | null; triedAt: number; failed: boolean; moved: boolean; looking: Promise<void> | null };

const sum = (all: UsedTokens[]): UsedTokens =>
  all.reduce((a, b) => ({ inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, costUsd: a.costUsd === null ? b.costUsd : a.costUsd + (b.costUsd ?? 0) }), { inputTokens: 0, outputTokens: 0, costUsd: null });

/** GET /api/usage: what each agent has used here, and what's left of its limits as it last said. */
export function createUsage({ counts, agents, now = Date.now, firstMs = FIRST_MS }: { counts: UsageCounts; agents: () => Promise<Agent[]>; now?: () => number; firstMs?: number }) {
  const seen = new Map<string, Seen>();

  const look = (id: string, read: () => Promise<Reading>, it: Seen) =>
    (it.looking ??= (async () => {
      it.triedAt = now();
      it.moved = false;
      try {
        it.reading = await read();
        it.checkedAt = now();
        it.failed = false;
      } catch (err) {
        it.failed = true;
        console.error(`reading what's left on ${id} failed:`, err instanceof Error ? err.name : "unknown");
      } finally {
        it.looking = null;
      }
    })());

  const leftOn = async (agent: Agent): Promise<Pick<AgentUsage, "left" | "limits" | "checkedAt" | "extra" | "credits">> => {
    const nothing = { limits: [], checkedAt: null, extra: null, credits: null };
    if (!agent.connected) {
      // Someone else may sign in next, so what was read goes.
      seen.delete(agent.id);
      return { ...nothing, left: "signed-out" };
    }
    if (agent.kind === "local") return { ...nothing, left: "none" };
    if (!agent.read) return { ...nothing, left: "unavailable" };
    let it = seen.get(agent.id);
    if (!it) seen.set(agent.id, (it = { reading: null, checkedAt: null, triedAt: 0, failed: false, moved: false, looking: null }));
    const age = now() - it.triedAt;
    if (it.looking || age > FRESH_MS || (it.moved && age > MOVED_MS)) {
      const looking = look(agent.id, agent.read, it);
      // With a number to show, the newer one is there the next time the page asks.
      if (!it.reading) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([looking, new Promise((resolve) => (timer = setTimeout(resolve, firstMs)))]);
        clearTimeout(timer);
      }
    }
    const { reading } = it;
    if (!reading) return { ...nothing, left: "waiting" };
    const checkedAt = new Date(it.checkedAt!).toISOString();
    if (reading.left !== "known") return { ...nothing, left: reading.left, checkedAt };
    return { left: it.failed ? "stale" : "known", limits: reading.limits, extra: reading.extra, credits: reading.credits, checkedAt };
  };

  return {
    /** Counts what one call used. It goes on by itself: a count that can't be kept never holds up a reply. */
    add(used: Used): void {
      const it = seen.get(used.provider);
      if (it) it.moved = true;
      void counts.add(used).catch((err: unknown) => console.error("counting tokens failed:", err instanceof Error ? err.name : "unknown"));
    },

    async read(): Promise<Usage> {
      const today = new Date(now());
      today.setHours(0, 0, 0, 0);
      const week = new Date(today);
      week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
      const month = new Date(today);
      month.setDate(1);
      const [totals, known, costs] = await Promise.all([counts.totals(today, week), agents(), counts.costs(month)]);
      const by = new Map<string, Total[]>();
      for (const it of totals) by.set(it.provider, [...(by.get(it.provider) ?? []), it]);
      const gone = [...by.keys()].filter((id) => !known.some((it) => it.id === id));
      const all: Agent[] = [
        ...known.filter((it) => it.connected || by.has(it.id)),
        // Removed since, with work this week.
        ...gone.map((id): Agent => ({ id, name: id, kind: "key", cost: "estimate", usageUrl: null, connected: false, read: null })),
      ];
      return {
        todayFrom: today.toISOString(),
        weekFrom: week.toISOString(),
        agents: await Promise.all(
          all.map(async ({ id, name, kind, cost, usageUrl, connected, read }) => {
            const mine = by.get(id) ?? [];
            return {
              id,
              name,
              kind,
              cost,
              usageUrl,
              ...(await leftOn({ id, name, kind, cost, usageUrl, connected, read })),
              used: { today: sum(mine.map((it) => it.today)), week: sum(mine.map((it) => it.week)), monthUsd: costs.get(id) ?? null },
              models: mine.map(({ model, today, week }) => ({ model, today, week })),
            };
          }),
        ),
      };
    },
  };
}
export type UsageService = ReturnType<typeof createUsage>;

/** A server's agents: the providers its gateway has keys for. */
export const serverAgents = (providers: Pick<Providers, "list"> | null, left?: Pick<ServerLeft, "of">) => async (): Promise<Agent[]> =>
  ((await providers?.list().catch(() => null))?.providers ?? []).map((it) => ({
    id: it.id,
    name: it.label,
    kind: it.id === "ollama" || it.id === "lmstudio" ? "local" : "key",
    cost: "estimate",
    usageUrl: it.keysUrl || null,
    connected: it.connected,
    read: left?.of(it) ?? null,
  }));
