import type { Session } from "@warpcore/contracts";
import { z } from "zod";
import { QUOTED_SOURCES, quoteData } from "../prompt/quote";
import type { SkillKit } from "../sessions/expert-skills";
import type { ChatTool } from "../sessions/replies";
import { FIND_TOOLS_TOOL } from "../sessions/toolbox";
import { bestOf } from "../workspace/skills";

/**
 * The person's connected apps and skills, for an agent at work in a repo. A chat's agent is handed new tools as it finds
 * them (sessions/toolbox.ts). One in a repo is a vendor's own program, whose list of tools is fixed when it starts, and
 * each has its own way to ask for a yes. So it gets a few tools that never change, and one of them uses any ability by
 * name. The rules are read here, for the ability itself, at each use: nothing an agent's program allows counts.
 */
export type WorkTool = { name: string; description: string; inputSchema: object; use: (given: unknown, signal: AbortSignal) => Promise<{ isError?: boolean; text: string }> };
/** `note`: what the agent is told of them as it starts. */
export type WorkKit = { tools: WorkTool[]; note: string };

export const USE_TOOL = "use_tool";
const MOST = 8;
const LISTED = 80;
/** Of what an app said. Every agent's program takes this much. */
const TEXT = 50_000;

const plain = (text: string, most: number) => text.replace(/["“”?|[\]\s]+/g, " ").trim().slice(0, most);
/** What the person is asked before an ability that asks first. Made here, so a yes to it can't be a yes to something else. */
export const appQuestion = (action: string, app: string) => `Can this use "${plain(action, 80)}" in ${plain(app, 60)}?`;
/** Never answered by itself, also not in work that was started with "don't ask": the rule is the app's. */
export const isAppQuestion = (question: string) => /^\s*can this use ["“].+["”] in .+\?\s*$/is.test(question);
const flat = (text: string) => text.trim().toLowerCase().replace(/[“”]/g, '"').replace(/\s+/g, " ");
export const sameQuestion = (a: string, b: string) => flat(a) === flat(b);
/** A yes the person typed instead of pressing Allow. Anything more than that is for the agent to read, and allows nothing. */
export const isPlainYes = (text: string) => /^(y|yes|yep|yeah|sure|ok|okay|allow( it)?|go ahead|do it)([, ]+(please|go ahead|once|this time))?[.!]*$/i.test(text.trim());

export type WorkToolParts = {
  /** Each app's abilities in this chat now, with its rules. */
  abilities: () => Promise<ChatTool[]>;
  /** Apps that are connected and not used in this project. */
  unused: () => Promise<string[]>;
  /** What may be used in this project from now on, as the person was asked. */
  allowed: () => Promise<string[]>;
  /** The question the person said yes to, this once, right before this run. */
  yes: () => Promise<{ id: string; question: string } | null>;
  skills: SkillKit | null;
  owner: { ownerSub: string; sessionId: string };
};

/** Yeses already used. One is for one use, whichever agent the work goes on with. */
const spent = new Set<string>();

const Find = z.object({ need: z.string().trim().max(300).nullish(), names: z.array(z.string().trim().max(100)).max(20).nullish() });
const Use = z.object({ name: z.string().trim().min(1).max(100), arguments: z.union([z.record(z.string(), z.unknown()), z.string()]).nullish() });

export async function createWorkTools({ abilities, unused, allowed, yes, skills, owner }: WorkToolParts): Promise<WorkKit> {
  const wrong = (text: string) => ({ isError: true, text });
  /** The question for each ability that asks first. Two that look the same to a person are told apart by name. */
  const questionFor = (all: ChatTool[], it: ChatTool): string | null => {
    if (!it.ask) return null;
    const { app, action } = it.ask;
    const twin = all.some((other) => other !== it && other.ask && sameQuestion(appQuestion(other.ask.action, other.ask.app), appQuestion(action, app)));
    return appQuestion(twin ? `${action.slice(0, 40)} (${it.name.slice(0, 38)})` : action, app);
  };

  const find: WorkTool = {
    name: FIND_TOOLS_TOOL,
    description: `Finds what the person's connected apps can do, with what each ability takes. Use one with ${USE_TOOL}. New ones show up here as soon as they're connected.`,
    inputSchema: {
      type: "object",
      properties: {
        need: { type: "string", description: 'What it should do and in which app, in two to six plain words, such as "search Notion pages".' },
        names: { type: "array", items: { type: "string" }, description: "Or exact names, from a list this gave you." },
      },
    },
    async use(given) {
      const asked = Find.safeParse(given ?? {}).data;
      const need = asked?.need ?? "";
      if (!need && !asked?.names?.length) return wrong("Say what you need in a few words.");
      const all = await abilities();
      const named = all.filter((it) => asked?.names?.includes(it.name)).slice(0, MOST);
      const best = named.length ? [] : bestOf(all.map((it) => ({ name: it.name, about: `${it.of ?? ""} ${it.description}`, path: it.name })), need, MOST).map((it) => it.name);
      const found = named.length ? named : best.flatMap((name) => all.find((it) => it.name === name) ?? []);
      if (found.length) {
        // An app's own words, so they're quoted.
        const lines = found.map((it) => JSON.stringify({ name: it.name, about: it.description, takes: it.parameters, ...(it.ask && { asks_the_person_first: true }) }));
        while (lines.length > 1 && lines.join("\n").length > TEXT) lines.pop();
        return { text: `Use one with ${USE_TOOL}, by its name.\n${quoteData(QUOTED_SOURCES.connectedApp, lines.join("\n").slice(0, TEXT))}` };
      }
      const off = await unused();
      return {
        text: [
          all.length ? `Nothing matched those words. If one of these does it, ask again with its name.\n${quoteData(QUOTED_SOURCES.connectedApp, all.slice(0, LISTED).map((it) => it.name).join("\n"))}` : "None of the person's apps can be used here.",
          ...(off.length ? [`Connected, but not used in this project:\n${quoteData(QUOTED_SOURCES.connectedApp, off.join("\n"))}`] : []),
          "If the work can't go on without an app that isn't here, end with a question to the person that names the app and what for. They connect it, or turn it on for this project, in Settings.",
        ].join("\n\n"),
      };
    },
  };

  const use: WorkTool = {
    name: USE_TOOL,
    description: `Uses one ability of a connected app, by a name ${FIND_TOOLS_TOOL} gave. Look there first for what it takes.`,
    inputSchema: { type: "object", properties: { name: { type: "string" }, arguments: { type: "object", description: "What the ability takes.", additionalProperties: true } }, required: ["name"] },
    async use(given, signal) {
      const asked = Use.safeParse(given).data;
      if (!asked) return wrong("It needs the ability's name, and its arguments as an object.");
      const all = await abilities();
      const it = all.find((one) => one.name === asked.name);
      if (!it) return wrong(`There's no ability by that name now. Look with ${FIND_TOOLS_TOOL}.`);
      const question = questionFor(all, it);
      if (question && !(await allowed()).some((one) => sameQuestion(one, question))) {
        const said = await yes();
        if (!said || spent.has(said.id) || !sameQuestion(said.question, question)) {
          return wrong(`Nothing was done: the person has to say yes to this first. Do what you can without it. Then stop, and make the last line of your final message exactly this, with nothing added:\nNEEDS_INPUT: ${question}\nIf they say yes, you go on from here and can use it. Don't look for another way to do it.`);
        }
        spent.add(said.id);
      }
      const args = typeof asked.arguments === "string" ? asked.arguments : JSON.stringify(asked.arguments ?? {});
      const text = await it.run(args, { ...owner, identity: null, signal });
      return { text: text.length > TEXT ? `${text.slice(0, TEXT)}\n[The rest is cut.]` : text };
    },
  };

  const guides = (skills?.tools ?? []).map(
    (it): WorkTool => ({
      name: it.name,
      description: it.description,
      inputSchema: it.parameters,
      use: async (given, signal) => ({ text: await it.run(JSON.stringify(given ?? {}), { ...owner, identity: null, signal }) }),
    }),
  );
  const names = [...new Set((await abilities()).flatMap((it) => it.of ?? []))].map((it) => plain(it, 60));
  return {
    tools: [find, use, ...guides],
    note: [
      `You also have tools from Warpcore: ${[find, use, ...guides].map((it) => it.name).join(", ")}. ${names.length ? `The person's connected apps are ${names.join(", ")}.` : "The person has no connected apps in use here yet."} Reach them with ${FIND_TOOLS_TOOL}, then ${USE_TOOL}, whenever the work needs one, also in the middle of it. Never say you can't reach an app before you look. The task is what you're here for: change something in an app only when the task asks for it.`,
      ...(skills ? [skills.rule] : []),
    ].join("\n"),
  };
}

/** What a run gets, by its task's id. Null: nothing. */
export type KitFor = (taskId: string) => Promise<WorkKit | null>;

export type KitParts = {
  load: (taskId: string) => Promise<{ ownerSub: string; sessionId: string | null; projectTag: string | null } | null>;
  session: (ownerSub: string, id: string) => Promise<Session | null>;
  apps: { abilities: (ownerSub: string, session: Session) => Promise<ChatTool[]>; unused: (ownerSub: string, session: Session) => Promise<string[]> } | null;
  allowances: (ownerSub: string, projectTag: string | null) => Promise<string[]>;
  yes: (taskId: string) => Promise<{ id: string; question: string } | null>;
  skills: (ownerSub: string, session: Session) => Promise<SkillKit | null>;
};

export const createKits = ({ load, session: find, apps, allowances, yes, skills }: KitParts): KitFor => async (taskId) => {
  const task = await load(taskId);
  const session = task?.sessionId ? await find(task.ownerSub, task.sessionId) : null;
  // A work chat's words stay on this computer, so it gets no apps (dec-08).
  if (!task || !session || session.partition === "work") return null;
  const { ownerSub, projectTag } = task;
  const kit = await skills(ownerSub, session).catch(() => null);
  if (!apps && !kit) return null;
  return createWorkTools({
    // Cards for a chat aren't among them: there's no chat here to show one in.
    abilities: async () => (apps ? (await apps.abilities(ownerSub, session)).filter((it) => it.of) : []),
    unused: async () => (apps ? apps.unused(ownerSub, session) : []),
    allowed: () => allowances(ownerSub, projectTag),
    yes: () => yes(taskId),
    skills: kit,
    owner: { ownerSub, sessionId: session.id },
  });
};
