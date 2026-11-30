import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createAdmin, isPrivateAddress } from "./server.mjs";

const KEY = "sk-the-real-provider-key";
const TOKEN = "admin-token";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const PROVIDERS = {
  $notice: "not a provider",
  acme: {
    label: "Acme",
    keysUrl: "https://acme.test/keys",
    verifyUrl: "https://acme.test/verify",
    plans: {
      paid: {
        trains: false,
        deployments: [
          { alias: "draft", model: "acme/small", inputCostPerToken: 1e-7, outputCostPerToken: 9e-7 },
          { alias: "code", model: "acme/coder", inputCostPerToken: 2e-7, outputCostPerToken: 8e-7 },
        ],
      },
    },
  },
  freeco: {
    label: "FreeCo",
    keysUrl: "https://freeco.test/keys",
    verifyUrl: "https://freeco.test/verify",
    plans: {
      free: { trains: false, limits: { rpm: 30, tpm: 6000 }, deployments: [{ alias: "draft", model: "freeco/small:free" }, { alias: "code", model: "freeco/coder:free" }] },
      paid: { trains: false, deployments: [{ alias: "draft", model: "freeco/small", inputCostPerToken: 1e-7, outputCostPerToken: 2e-7 }, { alias: "code", model: "freeco/coder", inputCostPerToken: 1e-7, outputCostPerToken: 2e-7 }] },
    },
  },
  trainy: {
    label: "Trainy",
    keysUrl: "https://trainy.test/keys",
    verifyUrl: "https://trainy.test/verify",
    plans: { free: { trains: true, limits: { rpm: 10 }, deployments: [{ alias: "draft", model: "trainy/flash" }] } },
  },
  cf: {
    label: "CF",
    keysUrl: "https://cf.test/tokens",
    verifyUrl: "https://cf.test/accounts/{accountId}/models",
    apiBase: "https://cf.test/accounts/{accountId}/v1",
    needsAccountId: true,
    plans: { free: { trains: false, deployments: [{ alias: "draft", model: "openai/@cf/small" }] } },
  },
  anthropic: {
    label: "Claude",
    keysUrl: "https://claude.test/keys",
    verifyUrl: "https://claude.test/v1/models",
    verifyAuth: "anthropic",
    plans: {
      paid: {
        trains: false,
        deployments: [
          { alias: "draft", group: "draft-fallback", model: "anthropic/haiku", priceMap: true },
          { alias: "best", group: "best", model: "anthropic/opus", priceMap: true },
        ],
      },
    },
  },
  openrouter: {
    label: "OpenRouter",
    signIn: "openrouter",
    keysUrl: "https://openrouter.ai/keys",
    verifyUrl: "https://openrouter.ai/api/v1/key",
    plans: { free: { trains: true, deployments: [{ alias: "draft", model: "openrouter/a:free" }] } },
  },
};

let models;
let team;
let aliases;
let calls;
let verifyStatus;
let failNewAfter;
let nextId;
let addresses;
let limitedIds;
let exchange;

const fakeFetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  const parsed = new URL(url);
  if (parsed.hostname.endsWith(".test") && parsed.hostname !== "gateway.test") {
    if (verifyStatus === "down") throw new TypeError("fetch failed");
    return new Response("{}", { status: verifyStatus });
  }
  if (parsed.href === "https://openrouter.ai/api/v1/auth/keys") return exchange(JSON.parse(init.body));
  if (parsed.hostname === "openrouter.ai") return new Response("{}", { status: verifyStatus === "down" ? 500 : verifyStatus });
  const path = parsed.pathname;
  const body = init.body ? JSON.parse(init.body) : undefined;
  if (path === "/model/info") return Response.json({ data: models });
  if (path === "/team/list") return Response.json([team]);
  if (path === "/team/update") {
    if (body.metadata) team.metadata = body.metadata;
    if (body.router_settings) team.router_settings = body.router_settings;
    return Response.json({});
  }
  if (path === "/spend/logs/ui") return Response.json({ data: limitedIds.map((model_id) => ({ model_id })) });
  if (path === "/model/new") {
    if (failNewAfter !== null && failNewAfter-- <= 0) return Response.json({ echoed: KEY }, { status: 500 });
    const id = `m${nextId++}`;
    models.push({ model_name: body.model_name, litellm_params: body.litellm_params, model_info: { ...body.model_info, id } });
    return Response.json({ model_id: id });
  }
  const update = /^\/model\/([^/]+)\/update$/.exec(path);
  if (update && init.method === "PATCH") {
    const m = models.find((x) => x.model_info.id === decodeURIComponent(update[1]));
    m.model_name = body.model_name;
    m.litellm_params = { ...m.litellm_params, ...body.litellm_params };
    m.model_info = { ...m.model_info, ...body.model_info };
    return Response.json({});
  }
  if (path === "/model/delete") {
    models = models.filter((m) => m.model_info.id !== body.id);
    return Response.json({});
  }
  return new Response("{}", { status: 404 });
};

let server;
let base;

before(async () => {
  server = createAdmin({
    gatewayUrl: "http://gateway.test",
    masterKey: "master",
    adminToken: TOKEN,
    providers: PROVIDERS,
    // Read on each call, so a test can change it.
    get aliases() {
      return aliases;
    },
    seedKeys: { anthropic: "sk-ant-from-the-env" },
    fetchFn: fakeFetch,
    lookupFn: async (host) => addresses[host] ?? ["203.0.113.10"],
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

beforeEach(() => {
  // The generated config's own models. They must never be listed, changed or removed.
  // Claude's groups (draft-fallback, best) aren't here any more: they fill when Claude is connected.
  models = ["draft", "code"].map((name, i) => ({ model_name: name, litellm_params: { model: `ollama_chat/${name}` }, model_info: { id: `yaml-${i}` } }));
  aliases = { draft: { model: "ollama_chat/draft", fallback: "anthropic/haiku" }, code: { model: "ollama_chat/code", fallback: "anthropic/sonnet" }, best: { model: "anthropic/opus", fallback: "anthropic/opus" } };
  team = { team_alias: "warpcore", team_id: "t1", models: ["draft", "code", "best"], metadata: { warpcore_caps: { dailyUsd: 10, taskUsd: 2 } } };
  calls = [];
  verifyStatus = 200;
  failNewAfter = null;
  nextId = 1;
  addresses = {};
  limitedIds = [];
  exchange = () => Response.json({ key: "sk-or-from-oauth" });
});

const call = (method, path, body, token = TOKEN) =>
  fetch(`${base}${path}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const connect = (id = "acme", body = { apiKey: KEY }) => call("PUT", `/providers/${id}`, body);
const gatewayCalls = (path) => calls.filter((c) => new URL(c.url).pathname === path);
const ours = () => models.filter((m) => m.model_info.warpcore_provider);
const listed = async () => (await (await call("GET", "/providers")).json());
const providerOf = async (id) => (await listed()).providers.find((p) => p.id === id);

describe("who can call it", () => {
  it("answers health without a token, and nothing else", async () => {
    assert.equal((await call("GET", "/health", undefined, null)).status, 200);
    assert.equal((await call("GET", "/providers", undefined, null)).status, 401);
    assert.equal((await call("GET", "/providers", undefined, "wrong-token")).status, 401);
    assert.equal(calls.length, 0);
  });
});

describe("what it can reach", () => {
  it("has no route to anything else in the gateway", async () => {
    for (const path of ["/model/new", "/key/generate", "/providers/acme/extra", "/providers/../key/list"]) {
      assert.equal((await call("POST", path, {})).status, 404, path);
    }
    assert.equal(gatewayCalls("/model/new").length, 0);
  });

  it("refuses a provider that isn't listed", async () => {
    for (const id of ["evil", "constructor", "$notice"]) {
      assert.ok([404].includes((await call("PUT", `/providers/${encodeURIComponent(id)}`, { apiKey: KEY })).status), id);
    }
    assert.equal(gatewayCalls("/model/new").length, 0);
  });

  it("never lets a caller choose the model, address or anything else", async () => {
    const res = await call("PUT", "/providers/acme", { apiKey: KEY, api_base: "https://evil.test", model: "x", litellm_params: { api_key: "os.environ/ANTHROPIC_API_KEY" } });
    assert.equal(res.status, 200);
    for (const c of gatewayCalls("/model/new")) {
      const { litellm_params: params } = JSON.parse(c.init.body);
      assert.equal(params.api_base, undefined);
      assert.equal(params.api_key, KEY);
      assert.ok(params.model.startsWith("acme/"));
    }
  });

  it("refuses a key that could carry anything but a key, or reach the gateway's own secrets", async () => {
    for (const apiKey of ["short", "os.environ/ANTHROPIC_API_KEY", "OS.ENVIRON/X_KEY_VALUE", "oidc/google/aud-value", "os.environ/ANTHROPIC\nX: y", `with space ${KEY}`, 42, null]) {
      assert.equal((await connect("acme", { apiKey })).status, 400, String(apiKey));
    }
    assert.equal(gatewayCalls("/model/new").length, 0);
  });

  it("refuses an oversized body", async () => {
    assert.equal((await connect("acme", { apiKey: "x".repeat(9000) })).status, 413);
  });
});

describe("the catalog", () => {
  it("lists every provider before anything's connected, wired to its aliases, and calls none of them", async () => {
    const body = await listed();
    assert.deepEqual(body.providers.map((p) => p.id), ["acme", "freeco", "trainy", "cf", "anthropic", "openrouter"]);
    const freeco = body.providers.find((p) => p.id === "freeco");
    assert.equal(freeco.connected, false);
    assert.equal(freeco.plan, "free");
    assert.deepEqual(freeco.plans, ["free", "paid"]);
    assert.deepEqual(freeco.aliases, [{ alias: "draft", model: "freeco/small:free" }, { alias: "code", model: "freeco/coder:free" }]);
    assert.equal(body.providers.find((p) => p.id === "trainy").trains, true);
    assert.equal(body.providers.find((p) => p.id === "openrouter").signIn, "openrouter");
    assert.equal(body.providers.find((p) => p.id === "cf").needsAccountId, true);
    assert.equal(calls.filter((c) => !new URL(c.url).hostname.endsWith("gateway.test")).length, 0);
  });

  it("says when a connected provider was rate-limited in the last few minutes", async () => {
    await connect("freeco");
    limitedIds = [ours()[0].model_info.id];
    assert.equal((await providerOf("freeco")).rateLimited, true);
    limitedIds = [];
    assert.equal((await providerOf("freeco")).rateLimited, false);
  });

  it("still lists providers when the logs can't say", async () => {
    limitedIds = null;
    assert.equal((await call("GET", "/providers")).status, 200);
  });
});

describe("connecting", () => {
  it("checks the key with the provider first, and stores nothing if it's refused", async () => {
    verifyStatus = 401;
    const res = await connect();
    assert.equal(res.status, 422);
    assert.deepEqual(await res.json(), { error: "key_rejected" });
    assert.equal(gatewayCalls("/model/new").length, 0);
  });

  it("says so when the provider can't be reached, rather than blaming the key", async () => {
    verifyStatus = "down";
    const res = await connect();
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: "provider_unreachable" });
  });

  it("adds a paid deployment per alias, each with a price, so caps can see it", async () => {
    await connect();
    const added = gatewayCalls("/model/new").map((c) => JSON.parse(c.init.body));
    assert.deepEqual(added.map((m) => m.model_name), ["draft-hosted", "code-hosted"]);
    for (const m of added) {
      assert.ok(m.litellm_params.input_cost_per_token > 0);
      assert.equal(m.litellm_params.order, 2);
      assert.equal(m.model_info.warpcore_plan, "paid");
    }
  });

  it("adds a free plan at no cost, under its limits, tried before paid ones", async () => {
    await connect("freeco");
    const added = gatewayCalls("/model/new").map((c) => JSON.parse(c.init.body));
    for (const m of added) {
      assert.equal(m.litellm_params.input_cost_per_token, 0);
      assert.equal(m.litellm_params.rpm, 30);
      assert.equal(m.litellm_params.tpm, 6000);
      assert.equal(m.litellm_params.order, 1);
      assert.equal(m.litellm_params.cooldown_time, 60);
    }
  });

  it("puts a plan that may train on prompts in a group of its own", async () => {
    await connect("trainy");
    assert.deepEqual(ours().map((m) => m.model_name), ["draft-hosted-trains"]);
  });

  it("never connects an alias without a fallback after it", async () => {
    aliases.code.fallback = aliases.code.model;
    await connect();
    assert.deepEqual(ours().map((m) => m.model_name), ["draft-hosted"]);
  });

  it("routes chat through every group, and retries a 429 elsewhere in the group", async () => {
    await connect();
    assert.deepEqual(team.router_settings.fallbacks, [
      { draft: ["draft-hosted", "draft-hosted-trains", "draft-fallback"] },
      { code: ["code-hosted", "code-hosted-trains", "code-fallback"] },
    ]);
    assert.deepEqual(team.router_settings.model_group_retry_policy["draft-hosted-trains"], { RateLimitErrorRetries: 2 });
  });

  it("needs the account ID where the address does, and puts it only in that address", async () => {
    assert.equal((await connect("cf", { apiKey: KEY })).status, 400);
    assert.equal((await connect("cf", { apiKey: KEY, accountId: "../../evil" })).status, 400);
    assert.equal((await connect("cf", { apiKey: KEY, accountId: ACCOUNT })).status, 200);
    assert.equal(calls.find((c) => new URL(c.url).hostname === "cf.test").url, `https://cf.test/accounts/${ACCOUNT}/models`);
    assert.equal(ours()[0].litellm_params.api_base, `https://cf.test/accounts/${ACCOUNT}/v1`);
  });

  it("is all or nothing", async () => {
    failNewAfter = 1;
    const res = await connect();
    assert.equal(res.status, 502);
    assert.equal(ours().length, 0);
  });

  it("never returns or echoes the key, even when the gateway does", async () => {
    const ok = await (await connect()).text();
    assert.ok(!ok.includes(KEY));
    failNewAfter = 0;
    const bad = await (await connect()).text();
    assert.ok(!bad.includes(KEY));
  });

  it("swaps a key by adding the new one before removing the old", async () => {
    await connect();
    const first = ours().map((m) => m.model_info.id);
    calls = [];
    await connect("acme", { apiKey: `${KEY}-rotated` });
    const paths = calls.map((c) => new URL(c.url).pathname).filter((p) => p === "/model/new" || p === "/model/delete");
    assert.deepEqual(paths, ["/model/new", "/model/new", "/model/delete", "/model/delete"]);
    assert.equal(ours().length, 2);
    assert.ok(ours().every((m) => !first.includes(m.model_info.id)));
  });

  it("keeps the old key if the new one fails partway", async () => {
    await connect();
    failNewAfter = 1;
    assert.equal((await connect("acme", { apiKey: `${KEY}-rotated` })).status, 502);
    assert.equal(ours().length, 2);
  });

  it("treats a deployment from before plans existed as paid", async () => {
    models.push({ model_name: "draft-hosted", model_info: { id: "old", warpcore_provider: "freeco" } });
    assert.equal((await providerOf("freeco")).plan, "paid");
  });
});

describe("editing", () => {
  it("switches a connected provider to paid in place, keeping its key", async () => {
    await connect("freeco");
    const ids = ours().map((m) => m.model_info.id);
    const res = await call("PATCH", "/providers/freeco", { plan: "paid" });
    assert.equal(res.status, 200);
    assert.deepEqual(ours().map((m) => m.model_info.id), ids);
    assert.deepEqual(ours().map((m) => m.litellm_params.model), ["freeco/small", "freeco/coder"]);
    assert.ok(ours().every((m) => m.litellm_params.api_key === KEY && m.litellm_params.input_cost_per_token > 0 && m.model_info.warpcore_plan === "paid"));
    assert.equal((await providerOf("freeco")).plan, "paid");
  });

  it("renames and re-maps, within the provider's own models", async () => {
    assert.equal((await call("PATCH", "/providers/freeco", { label: "My free one", models: { code: "freeco/bigger:free" } })).status, 200);
    const freeco = await providerOf("freeco");
    assert.equal(freeco.label, "My free one");
    assert.deepEqual(freeco.aliases.find((a) => a.alias === "code"), { alias: "code", model: "freeco/bigger:free" });
    for (const models_ of [{ code: "openai/gpt-x" }, { best: "freeco/x" }, { code: "freeco/../x y" }]) {
      assert.equal((await call("PATCH", "/providers/freeco", { models: models_ })).status, 400, JSON.stringify(models_));
    }
  });

  it("drops an alias from a connected provider, and asks for the key to add one back", async () => {
    await connect("freeco");
    await call("PATCH", "/providers/freeco", { models: { code: null } });
    assert.deepEqual(ours().map((m) => m.model_name), ["draft-hosted"]);
    const res = await call("PATCH", "/providers/freeco", { models: { code: "freeco/coder:free" } });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: "needs_key" });
  });
});

describe("job group order", () => {
  const orderOf = (provider, group) => ours().find((m) => m.model_info.warpcore_provider === provider && m.model_name === group)?.litellm_params.order;

  it("tries the providers in the order the person put them, keeping each key", async () => {
    await connect("acme");
    await connect("freeco");
    assert.equal(orderOf("freeco", "draft-hosted"), 1);
    assert.equal(orderOf("acme", "draft-hosted"), 2);
    const ids = ours().map((m) => m.model_info.id);
    const res = await call("PUT", "/order", { alias: "draft", providers: ["acme", "freeco"] });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).order, { draft: ["acme", "freeco"] });
    assert.equal(orderOf("acme", "draft-hosted"), 1);
    assert.equal(orderOf("freeco", "draft-hosted"), 2);
    // Only that group moves, and nothing is re-created.
    assert.equal(orderOf("freeco", "code-hosted"), 1);
    assert.deepEqual(ours().map((m) => m.model_info.id), ids);
    assert.ok(ours().every((m) => m.litellm_params.api_key === KEY));
  });

  it("keeps the order for a provider connected later, which goes after the placed ones", async () => {
    await call("PUT", "/order", { alias: "draft", providers: ["acme"] });
    await connect("freeco");
    await connect("acme");
    assert.equal(orderOf("acme", "draft-hosted"), 1);
    assert.equal(orderOf("freeco", "draft-hosted"), 2);
  });

  it("never touches Claude's own groups or the generated models", async () => {
    await connect("anthropic");
    const before = JSON.stringify(models);
    await call("PUT", "/order", { alias: "draft", providers: ["anthropic"] });
    assert.equal(JSON.stringify(models), before);
  });

  it("refuses an unknown group or provider, a repeat, and a group with no fallback", async () => {
    for (const body of [{ alias: "nope", providers: [] }, { alias: "draft", providers: ["ghost"] }, { alias: "draft", providers: ["acme", "acme"] }, { alias: "best", providers: [] }, { alias: "draft" }, { alias: "Draft!", providers: [] }]) {
      assert.equal((await call("PUT", "/order", body)).status, 400, JSON.stringify(body));
    }
    assert.equal(team.metadata.warpcore_providers?.order, undefined);
  });
});

describe("Claude", () => {
  it("is checked with its own header, and fills its own groups rather than the hosted ones", async () => {
    assert.equal((await connect("anthropic")).status, 200);
    const check = calls.find((c) => new URL(c.url).hostname === "claude.test");
    assert.equal(check.init.headers["x-api-key"], KEY);
    assert.equal(check.init.headers.authorization, undefined);
    assert.deepEqual(ours().map((m) => m.model_name), ["draft-fallback", "best"]);
    // Priced by LiteLLM's own map, not as $0.
    assert.equal(ours()[0].litellm_params.input_cost_per_token, undefined);
    assert.equal(ours()[0].litellm_params.api_key, KEY);
    const claude = await providerOf("anthropic");
    assert.equal(claude.connected, true);
    assert.equal(claude.trains, false);
  });

  it("disconnects, which empties its groups, and the generated models stay", async () => {
    await connect("anthropic");
    await call("DELETE", "/providers/anthropic/key");
    assert.equal(ours().length, 0);
    assert.deepEqual(models.map((m) => m.model_name), ["draft", "code"]);
  });

  it("re-maps one of its models in place", async () => {
    await connect("anthropic");
    assert.equal((await call("PATCH", "/providers/anthropic", { models: { best: "anthropic/opus-next" } })).status, 200);
    assert.equal(ours().find((m) => m.model_name === "best").litellm_params.model, "anthropic/opus-next");
    assert.equal((await call("PATCH", "/providers/anthropic", { models: { best: "openai/elsewhere" } })).status, 400);
  });

  it("takes the key the .env still holds, once, when Claude isn't connected", async () => {
    await server.seed({ attempts: 1 });
    assert.deepEqual(ours().map((m) => m.litellm_params.api_key), ["sk-ant-from-the-env", "sk-ant-from-the-env"]);
    await server.seed({ attempts: 1 });
    assert.equal(gatewayCalls("/model/new").length, 2);
  });

  it("leaves a connected Claude alone, and a rejected .env key out", async () => {
    await connect("anthropic");
    await server.seed({ attempts: 1 });
    assert.ok(ours().every((m) => m.litellm_params.api_key === KEY));
    await call("DELETE", "/providers/anthropic/key");
    verifyStatus = 401;
    await server.seed({ attempts: 3, delayMs: 0 });
    assert.equal(ours().length, 0);
  });
});

describe("removing and restoring", () => {
  it("takes a provider off the list and out of the gateway, and Restore brings it back", async () => {
    await connect();
    const res = await call("DELETE", "/providers/acme");
    const body = await res.json();
    assert.ok(!body.providers.some((p) => p.id === "acme"));
    assert.deepEqual(body.hidden, [{ id: "acme", label: "Acme" }]);
    assert.equal(ours().length, 0);
    assert.equal(models.length, 2, "the generated config's models stay");

    await call("PATCH", "/providers/freeco", { label: "Renamed" });
    const restored = await (await call("POST", "/providers/restore", {})).json();
    assert.ok(restored.providers.some((p) => p.id === "acme"));
    assert.equal(restored.providers.find((p) => p.id === "freeco").label, "FreeCo");
  });

  it("re-adds one provider from the catalog", async () => {
    await call("DELETE", "/providers/acme");
    const body = await (await call("POST", "/providers/restore", { id: "acme" })).json();
    assert.ok(body.providers.some((p) => p.id === "acme"));
    assert.equal((await call("POST", "/providers/restore", { id: "evil" })).status, 404);
  });

  it("disconnects without removing", async () => {
    await connect();
    const body = await (await call("DELETE", "/providers/acme/key")).json();
    assert.equal(body.providers.find((p) => p.id === "acme").connected, false);
    assert.equal(ours().length, 0);
  });
});

describe("custom endpoints", () => {
  const custom = (over = {}) => ({ label: "My server", baseUrl: "https://llm.example.com/v1", apiKey: KEY, trains: false, allowLocal: false, models: { draft: "llama-4-scout" }, ...over });

  it("adds any OpenAI-compatible endpoint at a public address, without calling it", async () => {
    const res = await call("POST", "/providers", custom());
    assert.equal(res.status, 201);
    const p = (await res.json()).providers.find((x) => x.custom);
    assert.equal(p.label, "My server");
    assert.equal(p.connected, true);
    assert.deepEqual(p.aliases, [{ alias: "draft", model: "openai/llama-4-scout" }]);
    const added = ours()[0];
    assert.equal(added.litellm_params.api_base, "https://llm.example.com/v1");
    assert.equal(added.litellm_params.input_cost_per_token, 0);
    assert.ok(!calls.some((c) => new URL(c.url).hostname === "llm.example.com"));
  });

  for (const [name, over, hosts] of [
    ["plain http", { baseUrl: "http://llm.example.com/v1" }],
    ["credentials in the address", { baseUrl: "https://user:pass@llm.example.com/v1" }],
    ["a query string", { baseUrl: "https://llm.example.com/v1?x=1" }],
    ["localhost", { baseUrl: "https://localhost:8080/v1" }],
    ["a private address", { baseUrl: "https://10.0.0.5/v1" }, { "10.0.0.5": ["10.0.0.5"] }],
    ["a name that resolves to loopback", { baseUrl: "https://sneaky.example.com/v1" }, { "sneaky.example.com": ["203.0.113.1", "127.0.0.1"] }],
    ["link-local metadata", { baseUrl: "https://169.254.169.254/latest" }, { "169.254.169.254": ["169.254.169.254"] }],
    ["a Tailscale address", { baseUrl: "https://100.101.102.103/v1" }, { "100.101.102.103": ["100.101.102.103"] }],
    ["an env reference as the key", { apiKey: "os.environ/ANTHROPIC_API_KEY" }],
    ["an alias with no fallback", { models: { best: "x" } }],
    ["no models", { models: {} }],
  ]) {
    it(`refuses ${name}`, async () => {
      addresses = hosts ?? {};
      assert.equal((await call("POST", "/providers", custom(over))).status, 400);
      assert.equal(gatewayCalls("/model/new").length, 0);
    });
  }

  it("allows the local network, over http too, only when asked", async () => {
    addresses = { "10.0.0.5": ["10.0.0.5"] };
    assert.equal((await call("POST", "/providers", custom({ baseUrl: "http://10.0.0.5:11434/v1", allowLocal: true, apiKey: undefined }))).status, 201);
    assert.equal(ours()[0].litellm_params.api_base, "http://10.0.0.5:11434/v1");
  });

  it("puts one that may train in its own group, and removing it forgets it", async () => {
    const body = await (await call("POST", "/providers", custom({ trains: true }))).json();
    const id = body.providers.find((p) => p.custom).id;
    assert.deepEqual(ours().map((m) => m.model_name), ["draft-hosted-trains"]);
    const after_ = await (await call("DELETE", `/providers/${id}`)).json();
    assert.ok(!after_.providers.some((p) => p.custom));
    assert.deepEqual(after_.hidden, []);
    assert.equal(ours().length, 0);
  });
});

describe("Sign in with OpenRouter", () => {
  const start = (callbackUrl = "https://app.example.com/api/providers/openrouter/callback") => call("POST", "/sign-in/openrouter", { callbackUrl });

  it("sends the person to OpenRouter with a challenge, and keeps the verifier here", async () => {
    const { url } = await (await start()).json();
    const auth = new URL(url);
    assert.equal(auth.origin + auth.pathname, "https://openrouter.ai/auth");
    assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
    assert.match(auth.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
    const callback = new URL(auth.searchParams.get("callback_url"));
    assert.equal(callback.origin, "https://app.example.com");
    assert.match(callback.searchParams.get("state"), /^[0-9a-f]{32}$/);
  });

  it("exchanges the code here, with the verifier, and connects the key it gets", async () => {
    const { url } = await (await start()).json();
    const state = new URL(new URL(url).searchParams.get("callback_url")).searchParams.get("state");
    let sent;
    exchange = (body) => {
      sent = body;
      return Response.json({ key: "sk-or-from-oauth" });
    };
    const res = await call("POST", "/sign-in/openrouter/finish", { state, code: "auth-code-123" });
    assert.equal(res.status, 200);
    assert.equal(sent.code, "auth-code-123");
    assert.equal(sent.code_challenge_method, "S256");
    assert.match(sent.code_verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!(await res.text()).includes("sk-or-from-oauth"));
    assert.equal(ours()[0].litellm_params.api_key, "sk-or-from-oauth");
  });

  it("refuses an unknown or reused state, and an insecure callback", async () => {
    assert.equal((await call("POST", "/sign-in/openrouter/finish", { state: "f".repeat(32), code: "auth-code-123" })).status, 400);
    const { url } = await (await start()).json();
    const state = new URL(new URL(url).searchParams.get("callback_url")).searchParams.get("state");
    assert.equal((await call("POST", "/sign-in/openrouter/finish", { state, code: "auth-code-123" })).status, 200);
    assert.equal((await call("POST", "/sign-in/openrouter/finish", { state, code: "auth-code-123" })).status, 400);
    assert.equal((await start("http://app.example.com/cb")).status, 400);
    assert.equal((await start("http://localhost:5173/cb")).status, 200);
  });

  it("says the code was refused, without connecting anything", async () => {
    const { url } = await (await start()).json();
    const state = new URL(new URL(url).searchParams.get("callback_url")).searchParams.get("state");
    exchange = () => new Response("{}", { status: 403 });
    assert.equal((await call("POST", "/sign-in/openrouter/finish", { state, code: "auth-code-123" })).status, 422);
    assert.equal(ours().length, 0);
  });
});

describe("addresses", () => {
  it("tells local from public", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd7a:115c:a1e0::1", "::ffff:192.168.1.1", "not-an-ip"]) assert.equal(isPrivateAddress(a), true, a);
    for (const a of ["8.8.8.8", "172.32.0.1", "2606:4700::1111", "203.0.113.10"]) assert.equal(isPrivateAddress(a), false, a);
  });
});
