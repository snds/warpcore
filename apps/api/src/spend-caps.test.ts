import { describe, expect, it } from "vitest";
import type { SpendCaps } from "@warpcore/contracts";
import { createApp } from "./app";
import type { Gateway } from "./gateway";
import type { SessionStore } from "./sessions/store";
import { createSpendCaps, SpendCapsError, type SpendCapsClient } from "./spend-caps";

const CONFIG = { url: "http://admin", token: "admin-token" };

describe("the caps client", () => {
  it("reads and sets through provider-admin, with its token", async () => {
    const seen: { url: string; method: string; auth: string | null; body: unknown }[] = [];
    const client = createSpendCaps(CONFIG, async (url, init) => {
      seen.push({ url: String(url), method: init?.method ?? "GET", auth: new Headers(init?.headers).get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null });
      return Response.json(init?.body ? JSON.parse(String(init.body)) : { dailyUsd: 10, taskUsd: 2 });
    });
    expect(await client.get()).toEqual({ dailyUsd: 10, taskUsd: 2 });
    expect(await client.set({ dailyUsd: 25, taskUsd: 3 })).toEqual({ dailyUsd: 25, taskUsd: 3 });
    expect(seen).toEqual([
      { url: "http://admin/caps", method: "GET", auth: "Bearer admin-token", body: null },
      { url: "http://admin/caps", method: "PUT", auth: "Bearer admin-token", body: { dailyUsd: 25, taskUsd: 3 } },
    ]);
  });

  it("tells a refusal from an outage", async () => {
    await expect(createSpendCaps(CONFIG, async () => Response.json({ error: "invalid" }, { status: 400 })).get()).rejects.toMatchObject({ code: "invalid" });
    await expect(createSpendCaps(CONFIG, async () => Response.json({ error: "gateway_error" }, { status: 502 })).get()).rejects.toMatchObject({ code: "unavailable" });
    await expect(
      createSpendCaps(CONFIG, async () => {
        throw new TypeError("fetch failed");
      }).get(),
    ).rejects.toMatchObject({ code: "unavailable" });
    // Something that isn't a pair of caps is an outage, not a value to show.
    await expect(createSpendCaps(CONFIG, async () => Response.json({ dailyUsd: 99, taskUsd: 2 })).get()).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("a Warpcore that counts no spending", () => {
  it("says so for both, rather than that something is down", async () => {
    const gateway = { aliases: () => [], stream: async () => Promise.reject(new Error("unused")), spend: async () => null, untracked: true } satisfies Gateway;
    const app = createApp({ devNoAuth: true }, {} as SessionStore, gateway);
    for (const path of ["/api/spend", "/api/spend/caps"]) {
      const answer = await app.request(path);
      expect(answer.status).toBe(404);
      expect(await answer.json()).toMatchObject({ error: { code: "not_found" } });
    }
  });
});

describe("/api/spend/caps", () => {
  const appWith = (caps: SpendCapsClient | null) => createApp({ devNoAuth: true }, {} as SessionStore, null, null, null, undefined, null, null, null, caps);
  let stored: SpendCaps = { dailyUsd: 10, taskUsd: 2 };
  const fake: SpendCapsClient = {
    get: async () => stored,
    set: async (caps) => (stored = caps),
  };
  const put = (app: ReturnType<typeof appWith>, body: unknown) =>
    app.request("/api/spend/caps", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("reads and sets both caps", async () => {
    const app = appWith(fake);
    expect(await (await app.request("/api/spend/caps")).json()).toEqual({ caps: { dailyUsd: 10, taskUsd: 2 } });
    const response = await put(app, { dailyUsd: 50, taskUsd: 0 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ caps: { dailyUsd: 50, taskUsd: 0 } });
  });

  for (const [name, body] of [
    ["a daily cap over $50", { dailyUsd: 51, taskUsd: 2 }],
    ["a task cap over $10", { dailyUsd: 10, taskUsd: 11 }],
    ["a negative cap", { dailyUsd: -1, taskUsd: 2 }],
    ["fractions of a cent", { dailyUsd: 1.234, taskUsd: 2 }],
    ["nothing", null],
  ] as const) {
    it(`refuses ${name}`, async () => {
      stored = { dailyUsd: 10, taskUsd: 2 };
      expect((await put(appWith(fake), body)).status).toBe(400);
      expect(stored).toEqual({ dailyUsd: 10, taskUsd: 2 });
    });
  }

  it("is unavailable, in few words, without the key service or when it's down", async () => {
    expect((await appWith(null).request("/api/spend/caps")).status).toBe(503);
    const down = appWith({
      get: async () => {
        throw new SpendCapsError("unavailable");
      },
      set: async () => {
        throw new SpendCapsError("unavailable");
      },
    });
    expect((await down.request("/api/spend/caps")).status).toBe(503);
    expect((await put(down, { dailyUsd: 1, taskUsd: 1 })).status).toBe(503);
  });
});
