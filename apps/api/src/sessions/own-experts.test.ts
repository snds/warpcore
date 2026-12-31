import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_OWN_EXPERTS, type OwnExpert } from "@warpcore/contracts/project-asks";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { experts as table } from "../db/schema";
import type { ChatMessage, Gateway, GatewayChunk } from "../gateway";
import { createContinue } from "../projects/continue";
import { createProjectStore } from "../projects/store";
import { composeInstructions } from "../tasks/runner";
import { mayBringIn } from "./bring-in-tool";
import { expertRoutes } from "./expert-routes";
import { expertCalled } from "./experts";
import { createOwnExperts } from "./own-experts";
import { createReplies } from "./replies";
import { createSessionStore } from "./store";
import { createThreads } from "./threads";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const experts = createOwnExperts(db);
const ALICE = "alice";
const SOUND = { name: "Sound", covers: "music, effects, and how they mix", words: "Keep it quiet by default." };
beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }), 60_000);
beforeEach(() => db.delete(table));
const add = async (it = SOUND) => (await experts.add(ALICE, it)) as OwnExpert;

describe("experts a person adds", () => {
  it("keeps names apart, from Warpcore's own too, and stops at a limit", async () => {
    const it = await add();
    expect(await experts.add(ALICE, { ...SOUND, name: "front-end" })).toEqual({ wrong: "Another expert has that name." });
    expect(await experts.add(ALICE, { ...SOUND, name: "sound" })).toHaveProperty("wrong");
    expect(await experts.save(ALICE, it.id, { ...SOUND, covers: "music" })).toMatchObject({ name: "Sound", covers: "music" });
    expect(await experts.save("mallory", it.id, SOUND)).toBeNull();
    expect(await experts.remove("mallory", it.id)).toBeNull();
    for (let n = 1; n < MAX_OWN_EXPERTS; n++) await add({ ...SOUND, name: `Sound ${n}` });
    expect(await experts.add(ALICE, { ...SOUND, name: "One more" })).toHaveProperty("wrong");
  });

  it("takes a removed one out of reach and brings it back, and is found in any script", async () => {
    const it = await add();
    expect(expertCalled("the sound", await experts.list(ALICE))).toBeNull();
    expect(expertCalled("SOUND", await experts.list(ALICE))).toBe(it.id);
    await experts.remove(ALICE, it.id);
    expect(await experts.list(ALICE)).toMatchObject([{ removed: true }]);
    expect(expertCalled("Sound", await experts.list(ALICE))).toBeNull();
    expect(await experts.save(ALICE, it.id, SOUND)).toMatchObject({ removed: false });
    const other = await add({ ...SOUND, name: "音" });
    expect(expertCalled("音", await experts.list(ALICE))).toBe(other.id);
    expect(expertCalled("", await experts.list(ALICE))).toBeNull();
  });

  it("can be put in charge only by whoever added it", async () => {
    const it = await add();
    const mine = await store.create(ALICE, { partition: "personal" });
    const theirs = await store.create("mallory", { partition: "personal" });
    expect(await store.update(ALICE, mine.id, { expert: it.id })).toMatchObject({ expert: it.id });
    expect(await store.update("mallory", theirs.id, { expert: it.id })).toBeNull();
    expect(mayBringIn({ kind: "conversation", expert: it.id })).toBe(true);
  });

  it("is offered to a project's chat, leads the thread it's given, and works by the person's words", async () => {
    const seen: { system: string; all: string }[] = [];
    const gateway: Gateway = {
      aliases: () => [{ alias: "draft", description: "", model: "ollama_chat/m", fallback: "m" }],
      spend: async () => null,
      stream: async (_alias, messages: ChatMessage[]) => {
        const system = messages.filter((one) => one.role === "system").map((one) => one.content).join("\n");
        seen.push({ system, all: messages.map((one) => one.content).join("\n") });
        const chunks = async function* (): AsyncGenerator<GatewayChunk> {
          if (system.includes("This chat runs one of") && messages.at(-1)!.role === "user" && !system.includes("threads have stopped")) yield { toolCalls: [{ id: "c1", name: "start_thread", arguments: JSON.stringify({ title: "Door creak", instructions: "Make a creak.", expert: "sound" }) }] };
          else yield { text: "Done." };
        };
        return { model: "m", routing: "primary", chunks: chunks() };
      },
    };
    const it = await add();
    const project = await createProjectStore(db).ensure(ALICE, "Game", undefined, "personal");
    const chat = await createContinue(db).projectChat(ALICE, project);
    const threads = createThreads(db, store);
    const replies = createReplies(store, gateway, null, threads.tools, null, null, null, threads);
    await store.append(ALICE, chat, { role: "user", content: "A creaking door", alias: "draft" });
    await replies.start(ALICE, chat, "draft");
    await vi.waitFor(async () => expect((await store.list(ALICE)).find((one) => one.title === "Door creak")).toMatchObject({ expert: it.id }));
    expect(seen[0]!.all).toContain("- Sound: music, effects, and how they mix");
    await vi.waitFor(() => expect(seen.some((one) => one.system.includes("You're the Sound expert in charge") && one.system.includes("Keep it quiet by default."))).toBe(true));
    expect(composeInstructions({ instructions: "Fix it", plan: [], expert: it.id, ownExpert: it }, [])).toContain("You're the Sound expert in charge");
  });

  it("answers over HTTP", async () => {
    const app = new Hono<{ Variables: AccessVariables }>();
    app.use(async (c, next) => (c.set("identity", { sub: ALICE, email: null } as never), next()));
    app.route("/", expertRoutes(experts, null));
    const send = (method: string, path: string, body?: object) => app.request(path, { method, ...(body && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
    expect((await send("POST", "/experts", { name: " ", covers: "x", words: "" })).status).toBe(400);
    const made = await send("POST", "/experts", SOUND);
    expect(made.status).toBe(201);
    const { expert } = (await made.json()) as { expert: OwnExpert };
    expect((await send("POST", "/experts", SOUND)).status).toBe(400);
    expect((await send("PUT", `/experts/${expert.id}`, { ...SOUND, name: "Audio" })).status).toBe(200);
    expect((await send("PUT", "/experts/nope", SOUND)).status).toBe(404);
    expect((await send("POST", `/experts/${expert.id}/remove`)).status).toBe(200);
    expect((await send("POST", `/experts/${expert.id}/remove`)).status).toBe(404);
    expect(await (await send("GET", "/experts")).json()).toMatchObject({ experts: [{ name: "Audio", removed: true }] });
  });
});
