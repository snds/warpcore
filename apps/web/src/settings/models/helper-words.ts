import type { ThisComputer } from "@warpcore/contracts/this-computer";

type Helper = ThisComputer["helper"];

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`);

/** How often to look again while it downloads. */
export const HELPER_POLL_MS = 1_500;

/** Still on its way: worth looking again. */
export const helperComing = ({ state }: Helper) => !["ready", "missing", "off"].includes(state);

export const helperShare = ({ got, size: all }: Helper) => (all > 0 ? Math.min(100, Math.floor((got / all) * 100)) : 0);

/** The helper's one line, in setup and in Settings. `place` is "this Mac" or the like. */
export function helperLine(helper: Helper, place = "this computer"): string {
  if (helper.state === "getting" || helper.state === "waiting") return `Names chats and sorts imports · ${size(helper.got)} of ${size(helper.size)}`;
  if (helper.state === "paused") return "Can't download right now. It goes on by itself.";
  if (helper.state === "no-space") return `Free up ${size(helper.short)} on ${place} and it goes on by itself.`;
  return "Names chats and sorts imports, free and private";
}
