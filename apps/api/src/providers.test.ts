import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createApp } from "./app";
import { createProviders, ProviderError, type Providers } from "./providers";
import type { SessionStore } from "./sessions/store";

const KEY = "sk-the-real-provider-key";
const LIST = [
  { id: "acme", label: "Acme", keysUrl: "https://acme.test/keys", connected: true, aliases: [{ alias: "draft", model: "acme/small" }] },
  { id: "other", label: "Other", keysUrl: "https://other.test/keys", connected: false, aliases: [{ alias: "draft", model: "other/small" }] },
];

describe("the client", () => {
  const client = (respond: () => Response | Promise<Response>) => {
    const fetchFn = vi.fn(async () => respond());
    return { fetchFn, providers: createProviders({ url: "http://admin.test", token: "admin-token" }, fetchFn as unknown as typeof fetch) };
  };

  it("sends the admin token, and the key only in the body", async () => {
    const { fetchFn, providers } = client(() => Response.json({ providers: LIST }));
    await providers.connect("acme", KEY);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://admin.test/providers/acme");
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer admin-token");
    expect(init.body).toBe(JSON.stringify({ apiKey: KEY }));
  });

  it("passes on what went wrong as a code", async () => {
    const { providers } = client(() => Response.json({ error: "key_rejected" }, { status: 422 }));
    await expect(providers.connect("acme", KEY)).rejects.toMatchObject({ code: "key_rejected" });
  });

  it("doesn't trust an unknown error, or carry its words", async () => {
    const { providers } = client(() => Response.json({ error: `gateway said ${KEY}` }, { status: 500 }));
    const err = (await providers.connect("acme", KEY).catch((e: unknown) => e)) as ProviderError;
    expect(err.code).toBe("unavailable");
    expect(err.message).not.toContain(KEY);
  });

  it("names hosted models for connected providers only", async () => {
    const { providers } = client(() => Response.json({ providers: LIST }));
    expect(await providers.hostedByAlias()).toEqual({ draft: ["acme/small"] });
  });

  it("asks less often than a page loads, but at once after a change", async () => {
    const { fetchFn, providers } = client(() => Response.json({ providers: LIST }));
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
    remove: async () => LIST,
    hostedByAlias: async () => ({}),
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

  const appWith = (providers: Providers | null): Hono =>
    createApp({ devNoAuth: true }, {} as unknown as SessionStore, gateway as never, providers) as unknown as Hono;

  const put = (app: Hono, body: unknown, id = "acme") =>
    app.request(`/api/providers/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("lists providers", async () => {
    const res = await appWith(fake()).request("/api/providers");
    expect(await res.json()).toEqual({ providers: LIST });
  });

  it("says when the setting isn't set up", async () => {
    expect((await appWith(null).request("/api/providers")).status).toBe(503);
  });

  it("connects, and doesn't send the key back", async () => {
    const connect = vi.fn(async () => LIST);
    const res = await put(appWith(fake({ connect })), { apiKey: KEY });
    expect(res.status).toBe(200);
    expect(connect).toHaveBeenCalledWith("acme", KEY);
    expect(await res.text()).not.toContain(KEY);
  });

  it("refuses a body with no key", async () => {
    const connect = vi.fn(async () => LIST);
    for (const body of [{}, { apiKey: "" }, { apiKey: 1 }, { apiKey: "x".repeat(600) }]) {
      expect((await put(appWith(fake({ connect })), body)).status).toBe(400);
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([
    ["key_rejected", 422, "refused that key"],
    ["provider_unreachable", 502, "couldn't be reached"],
    ["not_found", 404, "No such provider"],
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

  it("removes", async () => {
    const remove = vi.fn(async () => LIST);
    const res = await appWith(fake({ remove })).request("/api/providers/acme", { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(remove).toHaveBeenCalledWith("acme");
  });

  it("says in the alias list which hosted models back an alias", async () => {
    const res = await appWith(fake({ hostedByAlias: async () => ({ draft: ["acme/small"] }) })).request("/api/aliases");
    const { aliases } = (await res.json()) as { aliases: { alias: string; hosted?: string[] }[] };
    expect(aliases.find((a) => a.alias === "draft")?.hosted).toEqual(["acme/small"]);
    expect(aliases.find((a) => a.alias === "frontier")?.hosted).toBeUndefined();
  });
});
