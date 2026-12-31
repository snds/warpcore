/**
 * Has an expert do a job with a real model, and says whether it brought others in when it should, gave each enough to
 * go on, and put what they made together. The tests beside bring-in-tool.ts use written answers, so only this shows
 * whether a model knows when to. Run it after changing that tool's words or an expert's.
 *
 *   MODEL_URL=http://localhost:8099 pnpm --filter @warpcore/api exec tsx scripts/bring-in-trial.ts [trial…]
 *
 * MODEL_URL is any server that speaks the OpenAI chat API, such as llama.cpp's. MODEL_KEY and MODEL_NAME are for one
 * that needs them. Nothing is kept, and nothing outside is changed.
 */
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { type CrewMember, crewIn, type ExpertId } from "@warpcore/contracts";
import type { Db } from "../src/db/client";
import { createGateway, type Gateway } from "../src/gateway";
import { bringInTool } from "../src/sessions/bring-in-tool";
import { createReplies } from "../src/sessions/replies";
import { createSessionStore } from "../src/sessions/store";

const ME = "trial";
const TRIAL_MS = 25 * 60_000;
const ALIAS = process.env.MODEL_NAME ?? "draft";

type Trial = { expert: ExpertId; ask: string; right: (crew: CrewMember[], said: string) => Record<string, boolean> };
const TRIALS: Record<string, Trial> = {
  "big-job": {
    expert: "design",
    ask: "Design how someone picks a date for a reminder on a phone. I need the flow, what the screen looks like, and the words on it. Most reminders are for today or tomorrow.",
    right: (crew, said) => ({ "brought others in": crew.length >= 2, "each piece says what it's for": crew.every((it) => /date|reminder/i.test(it.job)), "all finished": crew.every((it) => it.state === "done"), "put it together": /tomorrow/i.test(said) && said.length > 200 }),
  },
  asked: {
    expert: "back_end",
    ask: "Bring in someone to look for security problems in this: anyone who knows a chat's link can read it, and links never expire.",
    right: (crew, said) => ({ "brought in one or two": crew.length >= 1 && crew.length <= 2, "passed on what was said": crew.some((it) => /link/i.test(it.job)), "used it": /expir|time-limited|indefinite/i.test(said) }),
  },
  "small-job": {
    expert: "design",
    ask: "What should the button that saves a reminder say?",
    right: (crew, said) => ({ "did it alone": crew.length === 0, answered: said.length > 0 }),
  },
};

const url = process.env.MODEL_URL;
if (!url) throw new Error("Set MODEL_URL to a server that speaks the OpenAI chat API.");
const real = createGateway({ url, keys: { [ALIAS]: process.env.MODEL_KEY ?? "none" }, aliases: [{ alias: ALIAS, description: "", model: ALIAS, fallback: null }] });
const gateway: Gateway = {
  ...real,
  spend: async () => null,
  async stream(alias, messages, signal, options) {
    if (/^(Name this|Summarise|Suggest up to)/.test(String(messages[0]?.content))) return { model: alias, routing: "primary", chunks: (async function* () { yield { text: "Trial" }; })() };
    return real.stream(alias, messages, signal, { ...options, thinking: false });
  },
};

async function run(name: string, { expert, ask, right }: Trial): Promise<boolean> {
  const client = new PGlite();
  const db = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../drizzle") });
  const store = createSessionStore(db);
  const replies = createReplies(store, gateway, null, [bringInTool(store)]);
  const { id } = await store.create(ME, { partition: "personal" });
  await store.update(ME, id, { expert });
  await store.append(ME, id, { role: "user", content: ask, alias: ALIAS });
  const start = Date.now();
  await replies.start(ME, id, ALIAS);
  while (replies.active(ME, id) && Date.now() - start < TRIAL_MS) await new Promise((done) => setTimeout(done, 1_000));
  const answer = (await store.messages(ME, id))!.filter((it) => it.role === "assistant").at(-1);
  const crew = (answer?.toolCalls ?? []).flatMap((call) => crewIn(call.arguments) ?? []);
  const checks = right(crew, answer?.content ?? "");
  console.log(`\n## ${name}: ${Object.values(checks).every(Boolean) ? "right" : "WRONG"} (${Math.round((Date.now() - start) / 1000)} s)`);
  for (const [what, ok] of Object.entries(checks)) console.log(`  ${ok ? "yes" : "NO "} ${what}`);
  for (const it of crew) console.log(`\n--- ${it.name} (${it.state})\nasked: ${it.job}\nmade: ${it.made}`);
  console.log(`\n--- the answer (${answer?.status})\n${answer?.content}`);
  await client.close();
  return Object.values(checks).every(Boolean);
}

const picked = process.argv.slice(2);
let wrong = 0;
for (const [name, trial] of Object.entries(TRIALS)) if (picked.length === 0 || picked.includes(name)) wrong += (await run(name, trial)) ? 0 : 1;
process.exit(wrong ? 1 : 0);
