import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createAdmin } from "./server.mjs";

const TOKEN = "admin-token";
const TASK = "0f8fad5b-d9cb-469f-a165-70867728950e";
const OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const KEY = "sk-task-key-value";

let calls;
let info;
const fakeFetch = async (url, init = {}) => {
  const parsed = new URL(url);
  calls.push({ path: parsed.pathname, search: parsed.search, body: init.body ? JSON.parse(init.body) : undefined });
  if (parsed.pathname === "/team/list") return Response.json([{ team_alias: "other", team_id: "t0", models: ["strongest"] }, { team_alias: "warpcore", team_id: "t1", models: ["general", "coding"] }]);
  if (parsed.pathname === "/model/info") return Response.json({ data: ["general", "general-fallback", "coding", "coding-fallback"].map((model_name) => ({ model_name, model_info: { id: model_name } })) });
  if (parsed.pathname === "/key/generate") return Response.json({ key: KEY });
  if (parsed.pathname === "/key/info") return info ? Response.json({ info }) : Response.json({ echoed: KEY }, { status: 404 });
  if (parsed.pathname === "/key/delete") return Response.json({ deleted_keys: [KEY] });
  return new Response("{}", { status: 404 });
};

describe("task keys", () => {
  let server;
  let base;
  before(async () => {
    server = createAdmin({ gatewayUrl: "http://gateway.test", masterKey: "master", adminToken: TOKEN, providers: {}, fetchFn: fakeFetch });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());
  beforeEach(() => {
    calls = [];
    info = { key_alias: `warpcore-task-${TASK}`, spend: 0.0123 };
  });

  const post = (path, body, token = TOKEN) =>
    fetch(`${base}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const issue = { taskId: TASK, alias: "coding", capUsd: 2, ttlSeconds: 9000 };

  it("issues a key for one alias, under the team's overall cap, that runs out by itself", async () => {
    const response = await post("/task-keys", issue);
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { key: KEY, capUsd: 2 });
    const generated = calls.find((call) => call.path === "/key/generate").body;
    assert.equal(generated.team_id, "t1");
    assert.deepEqual(generated.models, ["coding"]);
    assert.equal(generated.max_budget, 2);
    assert.equal(generated.duration, "9000s");
    assert.equal(generated.key_alias, `warpcore-task-${TASK}`);
    // A task carries workspace and private code: never a group that may train on it.
    assert.deepEqual(generated.router_settings.fallbacks, [{ general: ["general-hosted", "general-fallback"] }, { coding: ["coding-hosted", "coding-fallback"] }]);
    assert.ok(!JSON.stringify(generated.router_settings.fallbacks).includes("trains"));
  });

  it("refuses without the token", async () => {
    assert.equal((await post("/task-keys", issue, "wrong")).status, 401);
    assert.equal((await post(`/task-keys/${TASK}/revoke`, { key: KEY }, "wrong")).status, 401);
    assert.equal(calls.length, 0);
  });

  for (const [name, change] of [
    ["an alias outside the team", { alias: "strongest" }],
    ["a cap above $10", { capUsd: 10.01 }],
    ["a negative cap", { capUsd: -1 }],
    ["a cap that isn't a number", { capUsd: "2" }],
    ["a key that lasts too long", { ttlSeconds: 86_400 * 7 }],
    ["a key too short to use", { ttlSeconds: 1 }],
    ["a task id that isn't one", { taskId: "x/../y" }],
  ]) {
    it(`refuses ${name}`, async () => {
      const response = await post("/task-keys", { ...issue, ...change });
      assert.equal(response.status, 400);
      assert.equal(calls.some((call) => call.path === "/key/generate"), false);
    });
  }

  it("revokes a task's key and reports what it spent", async () => {
    const response = await post(`/task-keys/${TASK}/revoke`, { key: KEY });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { spentUsd: 0.0123 });
    assert.deepEqual(calls.find((call) => call.path === "/key/delete").body, { keys: [KEY] });
  });

  it("won't revoke a key that isn't that task's, so it can't remove the API's own", async () => {
    info = { key_alias: "warpcore-coding", spend: 5 };
    assert.equal((await post(`/task-keys/${TASK}/revoke`, { key: KEY })).status, 404);
    info = { key_alias: `warpcore-task-${OTHER}`, spend: 5 };
    assert.equal((await post(`/task-keys/${TASK}/revoke`, { key: KEY })).status, 404);
    assert.equal(calls.some((call) => call.path === "/key/delete"), false);
  });

  it("doesn't pass on the gateway's words when a key is unknown", async () => {
    info = null;
    const response = await post(`/task-keys/${TASK}/revoke`, { key: KEY });
    assert.equal(response.status, 502);
    assert.equal((await response.text()).includes(KEY), false);
  });

  it("refuses a malformed key", async () => {
    assert.equal((await post(`/task-keys/${TASK}/revoke`, { key: "has spaces in it" })).status, 400);
    assert.equal((await post(`/task-keys/${TASK}/revoke`, {})).status, 400);
  });
});
