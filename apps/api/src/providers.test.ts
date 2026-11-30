import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createApp } from "./app";
import { createProviders, tryOrder, ProviderError, type ProviderList, type Providers } from "./providers";
import type { SessionStore } from "./sessions/store";

const KEY = "sk-the-real-provider-key";
const LIST: ProviderList = {
  providers: [
    { id: "acme", label: "Acme", keysUrl: "https://acme.test/keys", connected: true, aliases: [{ alias: "draft", model: "acme/small" }], plan: "paid", plans: ["paid"], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false },
    { id: "other", label: "Other", keysUrl: "https://other.test/keys", connected: false, aliases: [{ alias: "draft", model: "other/small" }], plan: "free", plans: ["free"], trains: true, rateLimited: false, signIn: null, needsAccountId: false, custom: false },
  ],
  hidden: [],
  order: {},
};

describe("the client", () => {
  const client = (respond: () => Response | Promise<Response>) => {
    const fetchFn = vi.fn(async () => respond());
    return { fetchFn, providers: createProviders({ url: "http://admin.test", token: "admin-token" }, fetchFn as unknown as typeof fetch) };
  };

  it("sends the admin token, and the key only in the body", async () => {
    const { fetchFn, providers } = client(() => Response.json(LIST));
    await providers.connect("acme", { apiKey: KEY });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://admin.test/providers/acme");
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer admin-token");
    expect(init.body).toBe(JSON.stringify({ apiKey: KEY }));
  });

  it("goes to the right place for each change", async () => {
    const { fetchFn, providers } = client(() => Response.json(LIST));
    await providers.edit("acme", { plan: "free" });
    await providers.remove("acme");
    await providers.disconnect("acme");
    await providers.restore();
    await providers.restore("acme");
    const seen = fetchFn.mock.calls.map((c) => {
      const [url, init] = c as unknown as [string, RequestInit];
      return `${init.method} ${url.replace("http://admin.test", "")} ${init.body ?? ""}`.trim();
    });
    expect(seen).toEqual(['PATCH /providers/acme {"plan":"free"}', "DELETE /providers/acme", "DELETE /providers/acme/key", "POST /providers/restore {}", 'POST /providers/restore {"id":"acme"}']);
  });

  it("passes on what went wrong as a code", async () => {
    const { providers } = client(() => Response.json({ error: "key_rejected" }, { status: 422 }));
    await expect(providers.connect("acme", { apiKey: KEY })).rejects.toMatchObject({ code: "key_rejected" });
  });

  it("doesn't trust an unknown error, or carry its words", async () => {
    const { providers } = client(() => Response.json({ error: `gateway said ${KEY}` }, { status: 500 }));
    const err = (await providers.connect("acme", { apiKey: KEY }).catch((e: unknown) => e)) as ProviderError;
    expect(err.code).toBe("unavailable");
    expect(err.message).not.toContain(KEY);
  });

  it("names hosted models for connected providers only", async () => {
    const { providers } = client(() => Response.json(LIST));
    expect(await providers.hostedByAlias()).toEqual({ draft: ["acme/small"] });
  });

  it("asks less often than a page loads, but at once after a change", async () => {
    const { fetchFn, providers } = client(() => Response.json(LIST));
    await providers.hostedByAlias();
    await providers.hostedByAlias();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await providers.remove("acme");
    await providers.hostedByAlias();
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("never holds up the alias list when it's down", async () => {
    const { providers } = client(() => {
      throw new TypeError("connection refused");
    });
    expect(await providers.hostedByAlias()).toEqual({});
  });
});

describe("the routes", () => {
  const fake = (over: Partial<Providers> = {}): Providers => ({
    list: async () => LIST,
    connect: async () => LIST,
    edit: async () => LIST,
    remove: async () => LIST,
    disconnect: async () => LIST,
    restore: async () => LIST,
    add: async () => LIST,
    reorder: async () => LIST,
    startSignIn: async () => "https://openrouter.ai/auth?code_challenge=x",
    finishSignIn: async () => LIST,
    hostedByAlias: async () => ({}),
    scan: async () => ({ found: [] }),
    ...over,
  });

  const gateway = {
    aliases: () => [
      { alias: "draft", description: "d", model: "ollama_chat/a", fallback: "anthropic/b" },
      { alias: "frontier", description: "f", model: "anthropic/o", fallback: "anthropic/o" },
    ],
    stream: async () => {
      throw new Error("unused");
    },
    spend: async () => null,
  };

  const appWith = (providers: Providers | null, owner = true): Hono =>
    createApp({ devNoAuth: true }, {} as unknown as SessionStore, gateway as never, providers, null, undefined, null, null, null, null, null, {
      isOwner: () => owner,
      appUrl: "https://app.example.com/",
    }) as unknown as Hono;

  const send = (app: Hono, method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const put = (app: Hono, body: unknown, id = "acme") => send(app, "PUT", `/providers/${id}`, body);

  it("lists providers, and says whether this person can change them", async () => {
    expect(await (await appWith(fake()).request("/api/providers")).json()).toEqual({ ...LIST, canEdit: true });
    expect(await (await appWith(fake(), false).request("/api/providers")).json()).toEqual({ ...LIST, canEdit: false });
  });

  it("says when the setting isn't set up", async () => {
    expect((await appWith(null).request("/api/providers")).status).toBe(503);
  });

  it("connects, and doesn't send the key back", async () => {
    const connect = vi.fn(async () => LIST);
    const res = await put(appWith(fake({ connect })), { apiKey: KEY });
    expect(res.status).toBe(200);
    expect(connect).toHaveBeenCalledWith("acme", { apiKey: KEY });
    expect(await res.text()).not.toContain(KEY);
  });

  it("lets only owners change anything", async () => {
    const spies = { connect: vi.fn(async () => LIST), edit: vi.fn(async () => LIST), remove: vi.fn(async () => LIST), restore: vi.fn(async () => LIST), add: vi.fn(async () => LIST), startSignIn: vi.fn(async () => "x"), scan: vi.fn(async () => ({ found: [] })), reorder: vi.fn(async () => LIST) };
    const app = appWith(fake(spies), false);
    for (const [method, path, body] of [
      ["PUT", "/providers/acme", { apiKey: KEY }],
      ["PATCH", "/providers/acme", { plan: "free" }],
      ["DELETE", "/providers/acme", undefined],
      ["DELETE", "/providers/acme/key", undefined],
      ["POST", "/providers/restore", {}],
      ["POST", "/providers", { label: "x", baseUrl: "https://x.example.com", trains: true, allowLocal: false, models: { draft: "m" } }],
      ["POST", "/providers/openrouter/sign-in", {}],
      ["POST", "/providers/scan", {}],
      ["PUT", "/job-groups/draft/order", { providers: ["acme"] }],
    ] as const) {
      expect((await send(app, method, path, body)).status, `${method} ${path}`).toBe(403);
    }
    for (const spy of Object.values(spies)) expect(spy).not.toHaveBeenCalled();
  });

  it("reorders a job group, passing only provider ids", async () => {
    const reorder = vi.fn(async () => LIST);
    const app = appWith(fake({ reorder }));
    expect((await send(app, "PUT", "/job-groups/draft/order", { providers: ["acme", "other"] })).status).toBe(200);
    expect(reorder).toHaveBeenCalledWith("draft", ["acme", "other"]);
    for (const body of [{}, { providers: ["../x"] }, { providers: ["acme"], model: "evil" }]) {
      expect((await send(app, "PUT", "/job-groups/draft/order", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(reorder).toHaveBeenCalledTimes(1);
  });

  it("refuses a body with no key, or a malformed account ID", async () => {
    const connect = vi.fn(async () => LIST);
    for (const body of [{}, { apiKey: "" }, { apiKey: 1 }, { apiKey: "x".repeat(600) }, { apiKey: KEY, accountId: "../x" }]) {
      expect((await put(appWith(fake({ connect })), body)).status).toBe(400);
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it("edits, adds custom endpoints and restores, passing only what's allowed", async () => {
    const edit = vi.fn(async () => LIST);
    const add = vi.fn(async () => LIST);
    const restore = vi.fn(async () => LIST);
    const app = appWith(fake({ edit, add, restore }));
    expect((await send(app, "PATCH", "/providers/acme", { label: "Mine", models: { draft: null } })).status).toBe(200);
    expect(edit).toHaveBeenCalledWith("acme", { label: "Mine", models: { draft: null } });
    expect((await send(app, "PATCH", "/providers/acme", { api_base: "https://evil.example.com" })).status).toBe(400);
    expect((await send(app, "PATCH", "/providers/acme", {})).status).toBe(400);

    const endpoint = { label: "LAN box", baseUrl: "http://10.0.0.5:11434/v1", trains: false, allowLocal: true, models: { draft: "llama-4" } };
    expect((await send(app, "POST", "/providers", endpoint)).status).toBe(200);
    expect(add).toHaveBeenCalledWith(endpoint);
    expect((await send(app, "POST", "/providers", { ...endpoint, models: {} })).status).toBe(400);
    expect((await send(app, "POST", "/providers", { ...endpoint, extra: 1 })).status).toBe(400);

    expect((await send(app, "POST", "/providers/restore", { id: "acme" })).status).toBe(200);
    expect(restore).toHaveBeenCalledWith("acme");
  });

  it("looks for computers for an owner, and answers what was found", async () => {
    const found = [{ host: "10.0.0.5", kind: "ollama" as const, baseUrl: "http://10.0.0.5:11434/v1", models: ["llama3.1:8b"] }];
    const app = appWith(fake({ scan: async () => ({ found }) }));
    const res = await send(app, "POST", "/providers/scan", {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found });
  });

  it.each([
    ["key_rejected", 422, "refused that key"],
    ["provider_unreachable", 502, "couldn't be reached"],
    ["not_found", 404, "No such provider"],
    ["local_address", 400, "local address"],
    ["needs_key", 409, "with the key"],
    ["unavailable", 503, "can't be changed right now"],
  ] as const)("says %s in words", async (code, status, words) => {
    const res = await put(
      appWith(
        fake({
          connect: async () => {
            throw new ProviderError(code);
          },
        }),
      ),
      { apiKey: KEY },
    );
    expect(res.status).toBe(status);
    const body = await res.text();
    expect(body).toContain(words);
    expect(body).not.toContain(KEY);
  });

  it("removes, and disconnects without removing", async () => {
    const remove = vi.fn(async () => LIST);
    const disconnect = vi.fn(async () => LIST);
    const app = appWith(fake({ remove, disconnect }));
    expect((await send(app, "DELETE", "/providers/acme")).status).toBe(200);
    expect(remove).toHaveBeenCalledWith("acme");
    expect((await send(app, "DELETE", "/providers/acme/key")).status).toBe(200);
    expect(disconnect).toHaveBeenCalledWith("acme");
  });

  describe("Sign in with OpenRouter", () => {
    it("starts with a callback on the app's own address", async () => {
      const startSignIn = vi.fn(async () => "https://openrouter.ai/auth?code_challenge=x");
      const res = await send(appWith(fake({ startSignIn })), "POST", "/providers/openrouter/sign-in", {});
      expect(await res.json()).toEqual({ url: "https://openrouter.ai/auth?code_challenge=x" });
      expect(startSignIn).toHaveBeenCalledWith("https://app.example.com/api/providers/openrouter/callback");
    });

    it("finishes on the server and goes back to Settings", async () => {
      const finishSignIn = vi.fn(async () => LIST);
      const state = "a".repeat(32);
      const res = await appWith(fake({ finishSignIn })).request(`/api/providers/openrouter/callback?state=${state}&code=abc123`);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/?settings=providers&signin=connected");
      expect(finishSignIn).toHaveBeenCalledWith(state, "abc123");
    });

    it("says it failed, without trying, for a bad state, a non-owner, or a refusal", async () => {
      const finishSignIn = vi.fn(async () => LIST);
      const failed = "/?settings=providers&signin=failed";
      expect((await appWith(fake({ finishSignIn })).request("/api/providers/openrouter/callback?state=nope&code=abc")).headers.get("location")).toBe(failed);
      expect((await appWith(fake({ finishSignIn }), false).request(`/api/providers/openrouter/callback?state=${"a".repeat(32)}&code=abc`)).headers.get("location")).toBe(failed);
      expect(finishSignIn).not.toHaveBeenCalled();
      const refusing = fake({
        finishSignIn: async () => {
          throw new ProviderError("key_rejected");
        },
      });
      expect((await appWith(refusing).request(`/api/providers/openrouter/callback?state=${"a".repeat(32)}&code=abc`)).headers.get("location")).toBe(failed);
    });
  });

  it("says in the alias list which hosted models back an alias", async () => {
    const res = await appWith(fake({ hostedByAlias: async () => ({ draft: ["acme/small"] }) })).request("/api/aliases");
    const { aliases } = (await res.json()) as { aliases: { alias: string; hosted?: string[] }[] };
    expect(aliases.find((a) => a.alias === "draft")?.hosted).toEqual(["acme/small"]);
    expect(aliases.find((a) => a.alias === "frontier")?.hosted).toBeUndefined();
  });
});

describe("the order a job group tries its providers in", () => {
  const p = (id: string, plan: "free" | "paid", trains = false) => ({ id, label: id, keysUrl: "", connected: true, aliases: [{ alias: "general", model: `${id}/m` }], plan, plans: [plan], trains, rateLimited: false, signIn: null, needsAccountId: false, custom: false });
  const ids = (list: { id: string }[]) => list.map((x) => x.id);

  it("is free before paid until someone reorders it", () => {
    expect(ids(tryOrder([p("paid1", "paid"), p("free1", "free")], "general", []))).toEqual(["free1", "paid1"]);
  });

  it("follows the person's order, and puts unplaced providers after it", () => {
    expect(ids(tryOrder([p("a", "free"), p("b", "paid"), p("c", "free")], "general", ["b"]))).toEqual(["b", "a", "c"]);
  });

  it("always tries a plan that may train on prompts last, wherever it was placed", () => {
    expect(ids(tryOrder([p("t", "free", true), p("a", "paid")], "general", ["t", "a"]))).toEqual(["a", "t"]);
  });

  it("leaves out providers that don't back the group", () => {
    expect(ids(tryOrder([p("a", "free")], "coding", []))).toEqual([]);
  });
});
