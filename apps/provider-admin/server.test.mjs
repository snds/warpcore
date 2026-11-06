import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createAdmin } from "./server.mjs";

const KEY = "sk-the-real-provider-key";
const TOKEN = "admin-token";
const PROVIDERS = {
  acme: {
    label: "Acme",
    keysUrl: "https://acme.test/keys",
    verifyUrl: "https://acme.test/verify",
    deployments: [
      { alias: "draft", model: "acme/small", inputCostPerToken: 1e-7, outputCostPerToken: 9e-7 },
      { alias: "code", model: "acme/coder", inputCostPerToken: 2e-7, outputCostPerToken: 8e-7 },
    ],
  },
};

let models;
let calls;
let verifyStatus;
let failNewAfter;
let nextId;

const fakeFetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  if (String(url) === "https://acme.test/verify") {
    if (verifyStatus === "down") throw new TypeError("fetch failed");
    return new Response("{}", { status: verifyStatus });
  }
  const path = new URL(url).pathname;
  if (path === "/model/info") return Response.json({ data: models });
  if (path === "/model/new") {
    if (failNewAfter !== null && failNewAfter-- <= 0) return Response.json({ echoed: KEY }, { status: 500 });
    const body = JSON.parse(init.body);
    const id = `m${nextId++}`;
    models.push({ model_name: body.model_name, model_info: { ...body.model_info, id } });
    return Response.json({ model_id: id });
  }
  if (path === "/model/delete") {
    const { id } = JSON.parse(init.body);
    models = models.filter((m) => m.model_info.id !== id);
    return Response.json({});
  }
  return new Response("{}", { status: 404 });
};

let server;
let base;

before(async () => {
  server = createAdmin({ gatewayUrl: "http://gateway.test", masterKey: "master", adminToken: TOKEN, providers: PROVIDERS, fetchFn: fakeFetch });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

beforeEach(() => {
  // A model the settings screen didn't add. It must never be listed or removed.
  models = [{ model_name: "draft-fallback", model_info: { id: "yaml-1" } }];
  calls = [];
  verifyStatus = 200;
  failNewAfter = null;
  nextId = 1;
});

const call = (method, path, body, token = TOKEN) =>
  fetch(`${base}${path}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const connect = () => call("PUT", "/providers/acme", { apiKey: KEY });
const gatewayCalls = (path) => calls.filter((c) => new URL(c.url).pathname === path);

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
    assert.equal(calls.length, 0);
  });

  it("refuses a provider that isn't listed", async () => {
    for (const id of ["evil", "constructor"]) {
      assert.equal((await call("PUT", `/providers/${id}`, { apiKey: KEY })).status, 404, id);
    }
    assert.equal(calls.length, 0);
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

  it("refuses a key that could carry anything but a key", async () => {
    for (const apiKey of ["short", "os.environ/ANTHROPIC\nX: y", `with space ${KEY}`, 42, null]) {
      assert.equal((await call("PUT", "/providers/acme", { apiKey })).status, 400);
    }
    assert.equal(calls.length, 0);
  });

  it("refuses an oversized body", async () => {
    assert.equal((await call("PUT", "/providers/acme", { apiKey: "x".repeat(9000) })).status, 413);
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

  it("adds a hosted deployment per alias, each with a price, so caps can see it", async () => {
    await connect();
    const added = gatewayCalls("/model/new").map((c) => JSON.parse(c.init.body));
    assert.deepEqual(added.map((m) => m.model_name), ["draft-hosted", "code-hosted"]);
    for (const m of added) {
      assert.ok(m.litellm_params.input_cost_per_token > 0);
      assert.ok(m.litellm_params.output_cost_per_token > 0);
    }
  });

  it("is all or nothing", async () => {
    failNewAfter = 1;
    const res = await connect();
    assert.equal(res.status, 502);
    assert.deepEqual(models.map((m) => m.model_info.id), ["yaml-1"]);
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
    const first = models.filter((m) => m.model_info.warpcore_provider).map((m) => m.model_info.id);
    calls = [];
    await call("PUT", "/providers/acme", { apiKey: `${KEY}-rotated` });
    const paths = calls.map((c) => new URL(c.url).pathname).filter((p) => p === "/model/new" || p === "/model/delete");
    assert.deepEqual(paths, ["/model/new", "/model/new", "/model/delete", "/model/delete"]);
    const after_ = models.filter((m) => m.model_info.warpcore_provider).map((m) => m.model_info.id);
    assert.equal(after_.length, 2);
    assert.ok(after_.every((id) => !first.includes(id)));
  });

  it("keeps the old key if the new one fails partway", async () => {
    await connect();
    failNewAfter = 1;
    assert.equal((await call("PUT", "/providers/acme", { apiKey: `${KEY}-rotated` })).status, 502);
    assert.equal(models.filter((m) => m.model_info.warpcore_provider).length, 2);
  });
});

describe("status", () => {
  it("says what's connected and which aliases it backs, with no key in it", async () => {
    let body = await (await call("GET", "/providers")).json();
    assert.equal(body.providers[0].connected, false);
    assert.deepEqual(body.providers[0].aliases, [{ alias: "draft", model: "acme/small" }, { alias: "code", model: "acme/coder" }]);

    await connect();
    const text = await (await call("GET", "/providers")).text();
    assert.ok(!text.includes(KEY));
    body = JSON.parse(text);
    assert.equal(body.providers[0].connected, true);
  });
});

describe("removing", () => {
  it("removes only that provider's deployments", async () => {
    await connect();
    const res = await call("DELETE", "/providers/acme");
    assert.equal(res.status, 200);
    assert.equal((await res.json()).providers[0].connected, false);
    assert.deepEqual(models.map((m) => m.model_info.id), ["yaml-1"]);
  });
});
