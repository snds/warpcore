import { Spend, SpendCaps } from "@warpcore/contracts";
import type { Area } from "./kit";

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

export type SpendWorld = { spend: Spend; caps: SpendCaps };

export const spend: Area<SpendWorld> = {
  world: { spend: SPEND, caps: CAPS },
  handlers: {
    "GET /spend": ({ world }) => ({ spend: world.spend }),
    "GET /spend/caps": ({ world }) => ({ caps: world.caps }),
  },
};
