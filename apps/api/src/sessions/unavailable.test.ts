import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { GatewayError, type Gateway } from "../gateway";
import { createSessionStore } from "./store";

describe("models unavailable (T1.8)", { timeout: 30_000 }, () => {
  it("says so in one plain line and promises no fallback, keeping the message", async () => {
    const client = new PGlite();
    const db = drizzle(client) as unknown as Db;
    await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
    const store = createSessionStore(db);
    const gateway: Gateway = {
      aliases: () => [{ alias: "general", description: "general", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" }],
      spend: async () => null,
      stream: async () => {
        throw new GatewayError("unreachable");
      },
    };
    const app = createApp({ verify: async (sub) => ({ email: `${sub}@example.com`, sub }) }, store, gateway);
    const call = (path: string, body?: unknown) =>
      app.request(`/api${path}`, { method: body === undefined ? "GET" : "POST", headers: { [ACCESS_HEADER]: "sean", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const chat = await store.create("sean", { title: "x", partition: "personal" });
    await call(`/sessions/${chat.id}/messages`, { content: "hello?" });
    const { reply } = (await (await call(`/sessions/${chat.id}/replies`, { alias: "general" })).json()) as { reply: { id: string } };
    const frames = await (await call(`/sessions/${chat.id}/replies/${reply.id}/events`)).text();
    expect(frames).toContain('"code":"models_unavailable"');
    expect(frames).toContain("Models are unavailable");
    expect(frames).not.toMatch(/fallback/i);
    expect((await store.messages("sean", chat.id))!.map((m) => m.content)).toEqual(["hello?"]);
  });
});
