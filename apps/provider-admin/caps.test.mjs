import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createAdmin } from "./server.mjs";

const TOKEN = "admin-token";
const TASK = "0f8fad5b-d9cb-469f-a165-70867728950e";

let calls;
let team;
let keys;
const fakeFetch = async (url, init = {}) => {
  const parsed = new URL(url);
  const body = init.body ? JSON.parse(init.body) : undefined;
  calls.push({ path: parsed.pathname, search: parsed.search, body });
  if (parsed.pathname === "/team/list") return Response.json([{ team_alias: "other", team_id: "t0", models: ["strongest"], max_budget: 1 }, team]);
  if (parsed.pathname === "/team/update") return Response.json({ data: {} });
  if (parsed.pathname === "/key/list") return Response.json({ keys });
  if (parsed.pathname === "/key/update") return Response.json({});
  if (parsed.pathname === "/model/info") return Response.json({ data: [] });
  if (parsed.pathname === "/key/generate") return Response.json({ key: "sk-task" });
  return new Response("{}", { status: 404 });
};

describe("spend caps", () => {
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
    team = { team_alias: "warpcore", team_id: "t1", models: ["general", "coding"], max_budget: 10, spend: 0, metadata: { kept: "yes" } };
    keys = [
      { token: "h-general", key_alias: "warpcore-general" },
      { token: "h-coding", key_alias: "warpcore-coding" },
      { token: "h-task", key_alias: `warpcore-task-${TASK}` },
      { token: "h-stray", key_alias: "someone-else" },
    ];
  });

  const call = (path, method, body, token = TOKEN) =>
    fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });

  it("reads the caps, falling back to the team's budget and the $2 task default", async () => {
    team.max_budget = 7;
    assert.deepEqual(await (await call("/caps", "GET")).json(), { dailyUsd: 7, taskUsd: 2 });
    team.metadata.warpcore_caps = { dailyUsd: 25, taskUsd: 4.5 };
    assert.deepEqual(await (await call("/caps", "GET")).json(), { dailyUsd: 25, taskUsd: 4.5 });
  });

  it("sets the daily cap on the team and on every alias key, and not on task keys", async () => {
    const response = await call("/caps", "PUT", { dailyUsd: 20, taskUsd: 3 });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { dailyUsd: 20, taskUsd: 3 });
    const updates = calls.filter((c) => c.path === "/key/update").map((c) => c.body);
    assert.deepEqual(updates, [
      { key: "h-general", max_budget: 20 },
      { key: "h-coding", max_budget: 20 },
    ]);
    const teamUpdate = calls.find((c) => c.path === "/team/update").body;
    assert.equal(teamUpdate.team_id, "t1");
    assert.equal(teamUpdate.max_budget, 20);
    assert.equal(teamUpdate.budget_duration, "1d");
    assert.deepEqual(teamUpdate.metadata, { kept: "yes", warpcore_caps: { dailyUsd: 20, taskUsd: 3 } });
  });

  it("takes $0, which pauses all paid calls", async () => {
    assert.equal((await call("/caps", "PUT", { dailyUsd: 0, taskUsd: 0 })).status, 200);
  });

  for (const [name, body] of [
    ["a daily cap over $50", { dailyUsd: 50.01, taskUsd: 2 }],
    ["a task cap over $10", { dailyUsd: 10, taskUsd: 10.5 }],
    ["a negative cap", { dailyUsd: -1, taskUsd: 2 }],
    ["fractions of a cent", { dailyUsd: 10.001, taskUsd: 2 }],
    ["a cap that isn't a number", { dailyUsd: "10", taskUsd: 2 }],
    ["a missing cap", { dailyUsd: 10 }],
  ]) {
    it(`refuses ${name}, changing nothing`, async () => {
      assert.equal((await call("/caps", "PUT", body)).status, 400);
      assert.equal(calls.some((c) => c.path.endsWith("/update")), false);
    });
  }

  it("refuses without the token", async () => {
    assert.equal((await call("/caps", "GET", undefined, "wrong")).status, 401);
    assert.equal((await call("/caps", "PUT", { dailyUsd: 1, taskUsd: 1 }, "wrong")).status, 401);
    assert.equal(calls.length, 0);
  });

  const issue = (capUsd) => call("/task-keys", "POST", { taskId: TASK, alias: "coding", capUsd, ttlSeconds: 9000 });
  const granted = () => calls.find((c) => c.path === "/key/generate").body.max_budget;

  it("never gives a task more than the task cap", async () => {
    team.metadata.warpcore_caps = { dailyUsd: 10, taskUsd: 1.5 };
    assert.deepEqual(await (await issue(5)).json(), { key: "sk-task", capUsd: 1.5 });
    assert.equal(granted(), 1.5);
  });

  it("never gives a task more than what's left of today", async () => {
    team.spend = 9.25;
    assert.equal((await (await issue(2)).json()).capUsd, 0.75);
    assert.equal(granted(), 0.75);
  });

  it("gives a task $0 once the day is spent, so it can only use free models", async () => {
    team.spend = 12;
    assert.equal((await (await issue(2)).json()).capUsd, 0);
  });
});
