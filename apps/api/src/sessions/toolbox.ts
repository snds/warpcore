import { CONNECT_TOOL } from "@warpcore/contracts/question";
import { z } from "zod";
import { QUOTED_SOURCES, quoteData } from "../prompt/quote";
import { bestOf } from "../workspace/skills";
import type { ChatTool } from "./replies";

/**
 * What the person's connected apps can do, brought into a chat as it's needed (Sean, 2026-12-30: "I don't want
 * everything loaded all the time"). One app can have dozens of abilities, and each one offered costs every message, so
 * past a handful an agent starts with a tool that finds them. What it finds is there from its next step on, also in the
 * middle of a job. It works the same for every agent, since Warpcore hands out the tools, never the agent's own program.
 */
export const FIND_TOOLS_TOOL = "find_tools";
/** Up to this many are simply there: finding them would cost as much. */
const FEW = 6;
/** At once, from one search or for an app the person named. */
const MOST = 8;
const LISTED = 80;

const Args = z.object({ need: z.string().trim().max(300).nullish(), names: z.array(z.string().trim().max(100)).max(20).nullish() });

export type Toolbox = {
  /** What's offered now: those found so far, and the way to find more. */
  now(): ChatTool[];
  /** Any of them by name, for an agent that remembers one from before. */
  get(name: string): ChatTool | undefined;
};

/** `said`: the person's newest words. `kept`: names this chat used before, which are there again, and where new ones are added. */
export function createToolbox(abilities: ChatTool[], said: string, kept: Set<string>): Toolbox {
  const byName = new Map(abilities.map((it) => [it.name, it]));
  const get = (name: string) => byName.get(name);
  if (abilities.length <= FEW) return { now: () => abilities, get };

  const shelf = abilities.map((it) => ({ name: it.name, about: `${it.of ?? ""} ${it.description}`, path: it.name }));
  const best = (wanted: string, among = shelf) => bestOf(among, wanted, MOST).map((it) => it.name);
  const apps = [...new Set(abilities.flatMap((it) => it.of ?? []))];
  const loaded = new Set([...kept].filter((it) => byName.has(it)));
  const words = said.toLowerCase();
  for (const app of apps) {
    // The person named the app or put it in this chat, so what fits their words best is there from the start.
    if (!abilities.some((it) => it.of === app && it.byHand) && !new RegExp(`(^|[^\\p{L}\\p{N}])${app.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(words)) continue;
    const its = shelf.filter((it) => get(it.name)!.of === app);
    const fits = its.length <= MOST ? [] : best(said, its);
    for (const name of fits.length ? fits : its.slice(0, MOST).map((it) => it.name)) loaded.add(name);
  }

  const finder: ChatTool = {
    name: FIND_TOOLS_TOOL,
    description: `Gets you tools from the person's connected apps: ${apps.join(", ")}. They aren't all here from the start. Whenever a step needs one you don't have, also in the middle of a job, say what you need and use what it gives you in your next step. Never say you can't reach one of these apps before looking here.`,
    parameters: {
      type: "object",
      properties: {
        need: { type: "string", description: "What the tool should do and in which app, in two to six plain words, such as \"search Notion pages\"." },
        names: { type: "array", items: { type: "string" }, description: "Or exact names, from a list this gave you." },
      },
    },
    async run(args) {
      let asked: z.infer<typeof Args> | null = null;
      try {
        asked = Args.safeParse(JSON.parse(args || "{}")).data ?? null;
      } catch {
        // Said below.
      }
      const need = asked?.need?.trim() ?? "";
      const named = (asked?.names ?? []).filter((it) => byName.has(it)).slice(0, MOST);
      if (!need && !named.length) return JSON.stringify({ found: [], reason: "Say what you need in a few words." });
      const found = named.length ? named : best(need);
      if (found.length) {
        for (const name of found) loaded.add(name);
        return JSON.stringify({ found, next: "These are yours to call now." });
      }
      // An app's own names for things, so they're quoted.
      const all = abilities.slice(0, LISTED).map((it) => it.name).join("\n");
      return `Nothing matched those words. If one of these does it, ask again with its name. If it takes an app that isn't connected or used here, ask the person with ${CONNECT_TOOL} when you have it.\n${quoteData(QUOTED_SOURCES.connectedApp, all)}`;
    },
  };
  return {
    now: () => [finder, ...[...loaded].flatMap((it) => byName.get(it) ?? [])],
    get(name) {
      if (byName.has(name)) loaded.add(name);
      return get(name);
    },
  };
}
