import { Spend, SpendCaps } from "@warpcore/contracts";
import { answer, type Area } from "./kit";

/** Spend's part of the stand-in: today's spend against the daily cap, each alias, and the caps. */

const SPEND = Spend.parse({
  todayUsd: 3.4,
  capUsd: 10,
  warning: false,
  state: "ok",
  aliases: [
    { alias: "general", todayUsd: 0, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 1.3, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 2.1, capUsd: 10, state: "ok" },
  ],
});
const CAPS = SpendCaps.parse({ dailyUsd: 10, taskUsd: 2 });

/** The day's cap is spent: paid models are paused until 00:00 UTC. */
export const PAUSED = Spend.parse({
  todayUsd: 10,
  capUsd: 10,
  warning: true,
  state: "paused",
  aliases: [
    { alias: "general", todayUsd: 0, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 3.9, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 6.1, capUsd: 10, state: "ok" },
  ],
});

/** Near today's cap: the warning, before anything is paused. */
export const NEAR_CAP = Spend.parse({
  todayUsd: 8.2,
  capUsd: 10,
  warning: true,
  state: "ok",
  aliases: [
    { alias: "general", todayUsd: 0, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 3.1, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 5.1, capUsd: 10, state: "ok" },
  ],
});

/** Spend's page near the cap (Warpcore U-20, warning): the day at 85%, one alias near its own cap. */
export const SPEND_WARNING = Spend.parse({
  todayUsd: 8.5,
  capUsd: 10,
  warning: true,
  state: "warning",
  aliases: [
    { alias: "general", todayUsd: 0, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 0.3, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 8.2, capUsd: 10, state: "warning" },
  ],
});

/** Spend's page at the cap (Warpcore U-20, paused): paid models wait until 00:00 UTC. */
export const SPEND_PAUSED = Spend.parse({
  todayUsd: 10,
  capUsd: 10,
  warning: true,
  state: "paused",
  aliases: [
    { alias: "general", todayUsd: 0, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 1.3, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 8.7, capUsd: 10, state: "warning" },
  ],
});

export type SpendWorld = {
  spend: Spend;
  caps: SpendCaps;
  /** The spend read fails (503). Only the scene that draws it. */
  spendFails?: boolean;
  /** The caps read fails (503). Only the scene that draws it. */
  capsFail?: boolean;
};

export const spend: Area<SpendWorld> = {
  world: { spend: SPEND, caps: CAPS },
  handlers: {
    "GET /spend": ({ world }) => (world.spendFails ? answer(503, { error: { code: "unavailable", message: "Spend can't be read right now." } }) : { spend: world.spend }),
    "GET /spend/caps": ({ world }) => (world.capsFail ? answer(503, { error: { code: "unavailable", message: "Caps can't be read right now." } }) : { caps: world.caps }),
  },
};
