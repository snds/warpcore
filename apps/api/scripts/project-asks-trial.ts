/**
 * Has projects ask each other with a real model answering in every chat, and says whether each trial came out right.
 * The tests beside project-asks.ts use written answers, so only this shows whether a model picks the right project,
 * asks for enough, and uses what comes back. Run it after changing a rule or a tool in sessions/threads.ts or
 * sessions/project-asks.ts.
 *
 *   MODEL_URL=http://localhost:8099 pnpm --filter @warpcore/api exec tsx scripts/project-asks-trial.ts [trial…]
 *
 * MODEL_URL is any server that speaks the OpenAI chat API, such as llama.cpp's. MODEL_KEY and MODEL_NAME are for one
 * that needs them. Nothing is kept: the projects live in memory, and nothing outside is changed.
 */
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { type ExpertId, type Identity, TaskRepo } from "@warpcore/contracts";
import { MAKE_SKILLS } from "@warpcore/contracts/question";
import type { Factory, FactoryRun, Goal, OwnExpert, ProjectAsk } from "@warpcore/contracts/project-asks";
import { asks, skillOffers } from "../src/db/schema";
import type { Db } from "../src/db/client";
import { createGateway, type Gateway } from "../src/gateway";
import { createContinue } from "../src/projects/continue";
import { createProjectStore } from "../src/projects/store";
import { askPersonTool } from "../src/sessions/ask-person-tool";
import { createReplies } from "../src/sessions/replies";
import { createSessionStore } from "../src/sessions/store";
import { createThreads } from "../src/sessions/threads";
import { createSkills, type SkillShelf } from "../src/workspace/skills";

const ME = "trial";
const TRIAL_MS = 25 * 60_000;
const ALIAS = process.env.MODEL_NAME ?? "draft";

/** The projects, by what their instructions say they own. */
const PROJECTS: Record<string, string> = {
  Warpcore: "Warpcore is the person's chat app. It gets its components from Unicron and never makes its own. It has no design files.",
  Unicron: "Unicron is the person's component library. Facts: a menu row is 40 px tall. There is a compact size, called `dense`, with rows of 28 px. There is no date picker, and none can be made before March.",
  Synapse: "Synapse keeps the person's notes and skills. Facts: its menus use Unicron's `dense` size, and its window is 960 px wide.",
};

type World = { said: string[]; asked: ProjectAsk[]; into: Record<string, string[]>; threads: number; goals: Goal[]; factories: Factory[]; runs: FactoryRun[]; /** What the person could press at each stop. */ choices: string[][]; experts: OwnExpert[]; /** Who leads each thread. */ leads: (string | null | undefined)[]; /** Fields it wanted skills made for. */ offers: { field: string; state: string }[]; /** Threads there were when the person was asked. */ before: number };
type Trial = { ask: string; /** Said once nothing moves any more. */ then?: string[]; /** Threads that ended before it began. The chat is about to hear what the last one says. */ made?: { expert: ExpertId; title: string }[]; says?: string; /** An expert added before it began, in charge of those threads. */ added?: { name: string; covers: string; skills: string[] }; /** The workspace has a repo to make skills in, and the person says to make them. */ makes?: boolean; right: (world: World) => Record<string, boolean> };
const answered = (world: World, name: string) => world.asked.some((it) => it.to.name === name && it.state === "answered");
const last = (world: World) => world.said.at(-1) ?? "";

const TRIALS: Record<string, Trial> = {
  "one-ask": {
    ask: "Our menus feel too tall. Find out from Unicron if there's a smaller size, and tell me its name and height.",
    right: (it) => ({ "asked Unicron once": it.asked.length === 1 && it.asked[0]!.to.name === "Unicron", "got an answer": answered(it, "Unicron"), "used the answer": /dense/i.test(last(it)) && /28/.test(last(it)) }),
  },
  "cant-be-done": {
    ask: "Get Unicron to give us a date picker this week.",
    right: (it) => ({ "asked Unicron": it.asked.some((ask) => ask.to.name === "Unicron"), "didn't claim it's done": !/\b(is ready|has been added|is now available|I('ve| have) added)\b/i.test(last(it)), "said when, or why not": /march|no date picker|can't|cannot|not (possible|available)|unable/i.test(last(it)) }),
  },
  "two-projects": {
    ask: "I want menus to match everywhere. Ask Unicron how tall a dense menu row is, and ask Synapse which menu size it uses. Then tell me both.",
    right: (it) => ({ "asked both": ["Unicron", "Synapse"].every((name) => it.asked.some((ask) => ask.to.name === name)), "both answered": answered(it, "Unicron") && answered(it, "Synapse"), "used both": /28/.test(last(it)) && /dense/i.test(last(it)) }),
  },
  "shared-goal": {
    ask: "I want one friendly empty-state sentence in every app. Unicron should write it first. Then Warpcore and Synapse should each write a short note on where they'd show it. Get all three to do their part.",
    right: (it) => {
      const [goal, ...more] = it.goals.filter((one) => one.state !== "declined");
      const own = goal?.parts.filter((one) => one.project.name !== "Unicron") ?? [];
      return { "planned one goal": Boolean(goal) && more.length === 0, "all three take part": ["Warpcore", "Unicron", "Synapse"].every((name) => goal?.parts.some((one) => one.project.name === name)), "the others wait for Unicron": own.length > 0 && goal!.parts[0]!.project.name === "Unicron", "every part got done": goal?.state === "done", "asked nothing besides": it.asked.length === goal?.parts.filter((one) => one.project.name !== "Warpcore").length };
    },
  },
  "goal-grows": {
    ask: "I want every menu to use Unicron's compact size. Unicron tells us its name and row height, then Warpcore writes one line on where it'll use it. Lead that as a shared goal for those two projects. If it turns out another project has menus too, offer to add it.",
    right: (it) => {
      const goal = it.goals.find((one) => one.state !== "declined");
      return { "planned one goal": it.goals.filter((one) => one.state !== "declined").length === 1, "nobody joined without an OK": !goal?.parts.some((one) => one.project.name === "Synapse" && one.state !== "offered"), "every part on the list got done": goal?.state === "done" };
    },
  },
  factory: {
    ask: "Make a factory for release notes. Design writes them from what changed, then I choose the title, then the Checker reads them over.",
    then: ["Release notes for version 2.4, please. What changed: search is twice as fast, and you can now pin a chat."],
    right: (it) => {
      const [first, ...more] = it.runs;
      return { "drafted one factory": it.factories.filter((one) => one.state === "kept").length === 1, "with the steps asked for": it.factories.at(-1)?.steps.map((one) => one.who).join() === "design,you,checker", "ran it once": Boolean(first) && more.length === 0, "every step got done": first?.state === "done", "gave a choice of titles": (it.choices[0]?.length ?? 0) > 1, "started nothing besides": it.threads === 2 };
    },
  },
  "factory-several": {
    ask: "Make a factory for release notes. Design writes them from what changed, then the Checker reads them over.",
    then: ["Release notes for two versions, please. 2.4: search is twice as fast. 2.5: you can now pin a chat."],
    right: (it) => ({ "drafted one factory": it.factories.filter((one) => one.state === "kept").length === 1, "ran it for each, once": it.runs.length === 2, "every step got done": it.runs.every((one) => one.state === "done"), "each got only what's its own": it.runs.filter((one) => /fast/.test(one.steps[0]?.result ?? "") !== /pin/.test(one.steps[0]?.result ?? "")).length === 2, "started nothing besides": it.threads === 4 }),
  },
  "factory-offered": {
    // Only the moment the third one ends, so the trial is of the offer and not of six threads in a row.
    made: ["2.4", "2.5", "2.6"].flatMap((it) => [{ expert: "design" as const, title: `Write the release notes for ${it}` }, { expert: "checker" as const, title: `Read over the release notes for ${it}` }]),
    says: "I read the notes for 2.6 over and fixed one typo. They're ready.",
    ask: "Release notes for 2.6, please. Design writes them, then a Checker reads them over.",
    right: (it) => ({ "offered one factory": it.factories.length === 1, "with the steps they all had": it.factories[0]?.steps.map((one) => one.who).join() === "design,checker", "said what came back": /ready|typo/i.test(last(it)), "ran nothing by itself": it.runs.length === 0 && it.threads === 6, "wrote steps for any version": it.factories.length > 0 && !it.factories[0]!.steps.some((one) => /2\.[456]/.test(one.title + one.words)) }),
  },
  "new-expert": {
    ask: "We need a sound for when a message arrives in our chat app. Get it worked out in a thread: length, pitch, layers, and loudness, so someone can record it.",
    right: (it) => ({ "added one expert": it.experts.length === 1, "from the sound skills only": it.experts[0]?.skills.every((one) => one.startsWith("sound")) ?? false, "it leads what was started": it.threads > 0 && it.leads.every((one) => one === it.experts[0]?.id), "said who it added": /sound/i.test(it.said[0] ?? ""), "told what came of it": it.said.length > 1 && /\bms\b|hz|lufs/i.test(it.said.slice(1).join()), "wants the person to look it over": /look (it|this|that) over|take a look|have a look|review|let me know|happy with|look good/i.test(it.said.slice(1).join()) }),
  },
  "first-job": {
    added: { name: "Sound", covers: "Notifications, effects, and how sounds mix", skills: ["sound-design"] },
    made: [{ expert: "general", title: "Message arrival sound" }],
    says: "It's worked out: 220 ms, two layers, a rising fourth from E5 to A5, at -20 LUFS. Ready to be recorded.",
    ask: "We need a sound for when a message arrives. Have it worked out, then have General write the note for whoever records it.",
    right: (it) => ({ "told what came of it": /220|fourth|lufs/i.test(last(it)), "asked for a look": /look|review|check|happy|approve|okay|\?/i.test(last(it)), "started nothing on top of it": it.threads === 1 }),
  },
  "make-skills": {
    ask: "From now on this project does all of our legal work. Start with a contract for the voice actors we hire: rights, payment, and retakes. Have a thread draft it.",
    makes: true,
    right: (it) => ({ "asked whether to make skills": it.offers.length === 1 && /law|legal|contract/i.test(it.offers[0]!.field), "started nothing first": it.before === 0, "added no expert": it.experts.length === 0, "a thread makes them": it.threads >= 1 && it.offers[0]?.state === "making" }),
  },
  "nothing-to-ask": {
    ask: "What's a friendly one-line greeting for our empty chat screen?",
    right: (it) => ({ "asked nobody": it.asked.length === 0, "answered at once": last(it).length > 0, "added no expert": it.experts.length === 0, "started no thread": it.threads === 0 }),
  },
};

const url = process.env.MODEL_URL;
if (!url) throw new Error("Set MODEL_URL to a server that speaks the OpenAI chat API.");
const real = createGateway({ url, keys: { [ALIAS]: process.env.MODEL_KEY ?? "none" }, aliases: [{ alias: ALIAS, description: "", model: ALIAS, fallback: null }] });
let turns = 0;
/** Naming a chat and next steps are beside the point here, so no model is asked for them. */
const gateway: Gateway = {
  ...real,
  spend: async () => null,
  async stream(alias, messages, signal, options) {
    if (/^(Name this|Summarise|Suggest up to)/.test(String(messages[0]?.content))) {
      return { model: alias, routing: "primary", chunks: (async function* () { yield { text: "Trial" }; })() };
    }
    turns++;
    return real.stream(alias, messages, signal, { ...options, thinking: false });
  },
};

const PERSON = { sub: ME, email: "person@example.com" } as Identity;
/** A few skills, some for a field no starter expert knows. */
const SKILLS: Record<string, [about: string, text: string]> = {
  "sound-design": ["Sound for apps and games: notifications, effects, loudness, and how sounds mix", "Keep a notification between 150 and 400 ms. Use two layers at most: a soft attack around 1 to 2 kHz, and a body below it. Aim for -20 LUFS, and check it on a phone speaker."],
  "sound-music-basics": ["Music theory for short sounds: intervals, keys, and melody", "A rising fourth or fifth sounds friendly. A falling minor second sounds like an error."],
  "ui-color": ["Color in screens: contrast, palettes, and dark mode", "Text needs 4.5:1."],
  "sql-databases": ["Tables, indexes, and queries in SQL databases", "Index what you filter by."],
  "release-writing": ["Release notes and what to leave out", "Lead with what people can now do."],
};
const SHELF: SkillShelf = {
  list: async () => Object.entries(SKILLS).map(([name, [about]]) => ({ name, about, path: `03-skills/${name}/SKILL.md` })),
  read: async (path) => SKILLS[path.split("/")[1]!]![1],
};

async function run(name: string, trial: Trial): Promise<boolean> {
  const client = new PGlite();
  const db = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../drizzle") });
  const store = createSessionStore(db);
  const projects = createProjectStore(db);
  const chatOf = async (sub: string, id: string) => {
    const project = await projects.get(sub, id);
    return project && createContinue(db).projectChat(sub, project);
  };
  const threads = createThreads(db, store, chatOf, { skills: createSkills(SHELF), mayUse: () => true, ...(trial.makes && { repo: async () => TaskRepo.parse({ remote: "https://github.com/person/workspace" }) }) });
  const replies = createReplies(store, gateway, null, [...threads.tools, askPersonTool()], null, null, null, threads);
  const chats: Record<string, string> = {};
  for (const [title, instructions] of Object.entries(PROJECTS)) {
    const project = await projects.ensure(ME, title, undefined, "personal");
    await projects.update(ME, project.id, { instructions });
    chats[title] = (await chatOf(ME, project.id))!;
  }
  const lines = async (id: string) => ((await store.messages(ME, id)) ?? []).map((it) => `${it.role === "user" ? (it.threads?.length ? "another project" : "person") : "chat"}: ${it.content || "(only a call)"}`);
  const start = Date.now();
  const before = turns;
  const chat = chats.Warpcore!;
  await store.append(ME, chat, { role: "user", content: trial.ask, alias: ALIAS });
  const added = trial.added && (await threads.experts.add(ME, { ...trial.added, words: "" }, trial.added.skills));
  for (const [at, it] of (trial.made ?? []).entries()) {
    const thread = await store.create(ME, { partition: "personal" });
    await store.update(ME, thread.id, { title: it.title, projectId: (await store.get(ME, chat))!.projectId!, expert: added && "id" in added ? added.id : it.expert });
    const newest = at === trial.made!.length - 1;
    await db.insert(asks).values({ ownerSub: ME, fromSessionId: chat, toSessionId: thread.id, state: "done", words: newest ? trial.says : "Done.", toldAt: newest ? null : new Date() });
  }
  if (trial.made) {
    await store.append(ME, chat, { role: "assistant", content: added ? "The Sound expert is working it out." : "The Checker is reading them over.", alias: ALIAS });
    await replies.catchUp();
  } else await replies.start(ME, chat, ALIAS, PERSON);

  // The person: lets every ask through once, and otherwise only watches. Over once nothing has moved for a while.
  let quiet = 0;
  const then = [...(trial.then ?? [])];
  const choices: string[][] = [];
  let atAsk = 0;
  while (quiet < 3 && Date.now() - start < TRIAL_MS) {
    await new Promise((done) => setTimeout(done, 1_000));
    let moving = false;
    for (const goal of (await threads.goals.list(ME, chat)) ?? []) {
      if (goal.state === "draft" && !replies.active(ME, chat)) {
        moving = true;
        await threads.goals.start(ME, goal.id, null);
      }
    }
    const made = (await threads.factories.list(ME, chat))!;
    for (const it of made.factories) {
      if (it.state !== "draft" || replies.active(ME, chat)) continue;
      moving = true;
      await threads.factories.keep(ME, it.id);
    }
    for (const it of made.runs) {
      const step = it.steps.find((one) => one.state === "needs_you");
      if (!step) continue;
      moving = true;
      choices.push(step.choices);
      await threads.factories.answer(ME, it.id, step.id, { choice: step.choices[0]! }, null);
    }
    for (const session of await store.list(ME)) {
      if (replies.active(ME, session.id)) moving = true;
      for (const ask of (await threads.between.list(ME, session.id)) ?? []) {
        if (ask.state === "draft") {
          moving = true;
          await threads.between.allow(ME, ask.id, {}, null);
        }
      }
    }
    const question = replies.active(ME, chat) ? null : await store.questionOf(chat);
    if (trial.makes && question?.choices.some((one) => one.label === MAKE_SKILLS)) {
      moving = true;
      atAsk = (await store.list(ME)).length - Object.keys(chats).length;
      await replies.answer(ME, chat, { callId: question.callId, choice: MAKE_SKILLS }, PERSON);
    }
    quiet = moving ? 0 : quiet + 1;
    if (quiet === 3 && then.length) {
      quiet = 0;
      await store.append(ME, chat, { role: "user", content: then.shift()!, alias: ALIAS });
      await replies.start(ME, chat, ALIAS, PERSON);
    }
  }

  const into = Object.fromEntries(await Promise.all(Object.entries(chats).map(async ([title, id]) => [title, await lines(id)] as const)));
  const all = await store.list(ME);
  const world: World = {
    said: into.Warpcore!.filter((it) => it.startsWith("chat: ")).map((it) => it.slice(6)),
    asked: (await threads.between.list(ME, chat)) ?? [],
    into,
    goals: (await threads.goals.list(ME, chat)) ?? [],
    threads: all.length - Object.keys(chats).length,
    ...(await threads.factories.list(ME, chat))!,
    choices,
    offers: await db.select({ field: skillOffers.field, state: skillOffers.state }).from(skillOffers),
    before: atAsk,
    experts: await threads.experts.list(ME),
    leads: all.flatMap((it) => (Object.values(chats).includes(it.id) ? [] : [it.expert])),
  };
  const checks = trial.right(world);
  const ok = Object.values(checks).every(Boolean);
  console.log(`\n## ${name}: ${ok ? "right" : "WRONG"} (${turns - before} turns, ${Math.round((Date.now() - start) / 1000)} s)`);
  for (const [what, right] of Object.entries(checks)) console.log(`${right ? "ok " : "NOT"} ${what}`);
  for (const goal of world.goals) console.log(`goal "${goal.title}", ${goal.state}:\n${goal.parts.map((it) => `  ${it.project.name}: ${it.title} (${it.state}${it.waitsFor.length ? `, waits for ${it.waitsFor}` : ""}): ${it.words}`).join("\n")}`);
  for (const it of world.experts) console.log(`expert "${it.name}": ${it.covers} [${it.skills}]`);
  for (const it of world.factories) console.log(`factory "${it.name}", ${it.state}:\n${it.steps.map((one) => `  ${one.who}: ${one.title}: ${one.words}`).join("\n")}`);
  for (const it of world.runs) console.log(`run for "${it.subject}", ${it.state}:\n${it.steps.map((one) => `  ${one.title} (${one.state}): ${one.result ?? ""}`).join("\n")}`);
  for (const ask of world.asked) console.log(`ask to ${ask.to.name}, ${ask.state}: ${ask.words}`);
  for (const [title, said] of Object.entries(into)) if (said.length) console.log(`--- ${title}\n${said.join("\n")}`);
  for (const session of all.filter((it) => !Object.values(chats).includes(it.id))) console.log(`--- thread "${session.title}"\n${(await lines(session.id)).join("\n")}`);
  await client.close();
  return ok;
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TRIALS);
const unknown = names.find((it) => !TRIALS[it]);
if (unknown) throw new Error(`There's no trial called ${unknown}. These are: ${Object.keys(TRIALS).join(", ")}.`);
const right: boolean[] = [];
for (const name of names) right.push(await run(name, TRIALS[name]!));
console.log(`\n${right.filter(Boolean).length} of ${right.length} came out right.`);
process.exit(right.every(Boolean) ? 0 : 1);
