import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createAdmin } from "./server.mjs";

const TOKEN = "admin-token";
const GROQ = "11111111-1111-4111-8111-111111111111";
const OPENROUTER = "22222222-2222-4222-8222-222222222222";
const GONE = "33333333-3333-4333-8333-333333333333";
const ACCOUNT_KEY = "sk-or-v1-the-whole-account";
const PROVIDERS = {
  openrouter: { label: "OpenRouter", signIn: "openrouter", keysUrl: "https://openrouter.ai/keys", verifyUrl: "https://openrouter.ai/api/v1/key", plans: { free: { trains: true, deployments: [{ alias: "general", model: "openrouter/a:free" }] } } },
};

let calls;
let team;
let credentials;
let asked;
let models;
const fakeFetch = async (url, init = {}) => {
  const { pathname: path, hostname } = new URL(url);
  const body = init.body ? JSON.parse(init.body) : undefined;
  calls.push({ path, method: init.method, body });
  if (hostname === "openrouter.ai") {
    asked.push(init.headers.authorization);
    return Response.json({ data: { label: "sk-or-v1-the...unt", limit: 10, limit_remaining: 4, limit_reset: "daily", usage: 6 } });
  }
  if (path === "/team/list") return Response.json([team]);
  if (path === "/team/update") return Object.assign(team, body), Response.json({});
  if (path === "/model/info") return Response.json({ data: models });
  if (path === "/model/new") return models.push({ model_name: body.model_name, model_info: { ...body.model_info, id: OPENROUTER }, litellm_params: body.litellm_params }), Response.json({ model_id: OPENROUTER });
  if (path === "/model/delete") return (models = models.filter((m) => m.model_info.id !== body.id)), Response.json({});
  if (path === "/key/generate") return Response.json({ key: "sk-agent-key" });
  if (path === "/key/delete") return Response.json({}, { status: 404 });
  if (path === "/credentials" && body) {
    // As LiteLLM 1.106.6 does.
    if (Object.keys(body.credential_values).length === 0) return Response.json({}, { status: 422 });
    return credentials.push(body), Response.json({});
  }
  if (path === "/credentials") return Response.json({ credentials });
  if (path.startsWith("/credentials/")) return (credentials = []), Response.json({});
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
  [calls, credentials, asked] = [[], [], []];
  team = { team_alias: "warpcore", team_id: "t1", models: ["general", GONE], metadata: { warpcore_caps: { dailyUsd: 7, taskUsd: 2 } } };
  models = [{ model_name: "general-hosted", litellm_params: { model: "groq/x" }, model_info: { id: GROQ, warpcore_provider: "groq", warpcore_alias: "general" } }];
});
const call = (method, path, body, token = TOKEN) => fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });

describe("a key for one provider", () => {
  it("reaches its models and no others, under the daily cap", async () => {
    const response = await call("POST", "/agent-keys", { provider: "groq" });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { key: "sk-agent-key", deployments: { general: GROQ } });
    const made = calls.find((it) => it.path === "/key/generate").body;
    assert.deepEqual([made.models, made.max_budget, made.budget_duration, made.team_id], [[GROQ], 7, "1d", "t1"]);
    // The team keeps its jobs, and loses models that are gone.
    assert.deepEqual(team.models, ["general", GROQ]);
  });

  it("is refused for one that isn't connected, or without the token", async () => {
    assert.equal((await call("POST", "/agent-keys", { provider: "openrouter" })).status, 404);
    assert.equal((await call("POST", "/agent-keys", {})).status, 400);
    assert.equal((await call("POST", "/agent-keys", { provider: "groq" }, "wrong")).status, 401);
    assert.ok(!calls.some((it) => it.path === "/key/generate"));
  });

  it("never lets a task ask for one provider's model by its id", async () => {
    team.models.push(GROQ);
    assert.equal((await call("POST", "/task-keys", { taskId: GONE, alias: GROQ, capUsd: 1, ttlSeconds: 600 })).status, 400);
  });
});

describe("what's left on OpenRouter", () => {
  it("is asked with a sealed copy of the key, and only the numbers come back", async () => {
    assert.equal((await call("PUT", "/providers/openrouter", { apiKey: ACCOUNT_KEY })).status, 200);
    assert.equal(credentials.length, 1);
    assert.ok(!JSON.stringify(credentials).includes(ACCOUNT_KEY));
    asked = [];
    const response = await call("GET", "/left/openrouter");
    assert.deepEqual(await response.json(), { data: { limit: 10, limit_remaining: 4, limit_reset: "daily", free_model_daily_requests: null } });
    assert.deepEqual(asked, [`Bearer ${ACCOUNT_KEY}`]);
  });

  it("is unknown without a copy, with one that was changed, and after a disconnect", async () => {
    const left = async () => (await (await call("GET", "/left/openrouter")).json()).data;
    assert.equal(await left(), null);
    await call("PUT", "/providers/openrouter", { apiKey: ACCOUNT_KEY });
    const kept = credentials[0].credential_info;
    const whole = kept.sealed;
    kept.sealed = `${whole.slice(0, 20)}${whole[20] === "A" ? "B" : "A"}${whole.slice(21)}`;
    assert.equal(await left(), null);
    kept.sealed = whole;
    assert.equal((await left()).limit, 10);
    await call("DELETE", "/providers/openrouter/key");
    assert.equal(credentials.length, 0);
  });
});
