// The one thing allowed to hold the gateway's master key on behalf of the settings screen.
//
// Warpcore's API faces the internet, and LiteLLM's model routes accept any api_base and resolve
// os.environ references, so a caller with the master key could send any stored key anywhere. This
// service can do a few fixed things and nothing else: connect or remove a provider listed in a
// generated file, issue or revoke a capped key for one task, and read or set the two spend caps. A
// compromised API can do those, and can't reach anything else. A task's key sits under the team's
// overall daily cap.
//
// No dependencies, and no logging of bodies. Runs in the gateway stack: deploy/gateway/compose.yaml.
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const MAX_BODY_BYTES = 8192;
const TIMEOUT_MS = 15_000;
/** Printable, with no spaces or line breaks, so a key can't add a header or smuggle anything. */
const KEY_SHAPE = /^[\x21-\x7e]{8,512}$/;
const PROVIDER_FIELD = "warpcore_provider";
const TEAM = "warpcore";
const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** dec-02: a daily cap of $0 to $50 (default $10), and a task's cap of $0 to $10 (default $2). */
export const CAP_LIMITS = { dailyUsd: { max: 50, fallback: 10 }, taskUsd: { max: 10, fallback: 2 } };
const MAX_TASK_CAP_USD = CAP_LIMITS.taskUsd.max;
/** Where the caps live: the team's metadata, in the gateway's own database, beside what enforces them. */
const CAPS_FIELD = "warpcore_caps";
const ALIAS_KEY = /^warpcore-(?!task-)[a-z0-9-]+$/;
/** The longest sandbox, 8 hours, with some margin. */
const MAX_TASK_KEY_SECONDS = 9 * 3600;
const MIN_TASK_KEY_SECONDS = 60;

class Refusal extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function sameToken(given, expected) {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (part) => {
      size += part.length;
      if (size > MAX_BODY_BYTES) reject(new Refusal(413, "too_large"));
      else parts.push(part);
    });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
  });
}

export function createAdmin({ gatewayUrl, masterKey, adminToken, providers, fetchFn = fetch }) {
  const gateway = async (path, body) => {
    const response = await fetchFn(`${gatewayUrl}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${masterKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Its body can quote what was sent, which here is a key. Only the status goes any further.
    if (!response.ok) throw new Refusal(502, "gateway_error");
    return response.json();
  };

  /** Our deployments, with the provider each belongs to. Nothing else in the gateway is ever touched. */
  const deployments = async () => {
    const { data = [] } = await gateway("/model/info");
    return data
      .filter((m) => m.model_info?.[PROVIDER_FIELD] && m.model_info?.id)
      .map((m) => ({ id: m.model_info.id, provider: m.model_info[PROVIDER_FIELD] }));
  };

  const status = async () => {
    const live = await deployments();
    return {
      providers: Object.entries(providers).map(([id, p]) => ({
        id,
        label: p.label,
        keysUrl: p.keysUrl,
        connected: live.some((d) => d.provider === id),
        aliases: p.deployments.map((d) => ({ alias: d.alias, model: d.model })),
      })),
    };
  };

  const verify = async (provider, apiKey) => {
    let response;
    try {
      response = await fetchFn(provider.verifyUrl, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new Refusal(502, "provider_unreachable");
    }
    if (response.status === 401 || response.status === 403) throw new Refusal(422, "key_rejected");
    if (!response.ok) throw new Refusal(502, "provider_unreachable");
  };

  const remove = async (ids) => {
    for (const id of ids) await gateway("/model/delete", { id });
  };

  const connect = async (id, provider, apiKey) => {
    await verify(provider, apiKey);
    const before = (await deployments()).filter((d) => d.provider === id).map((d) => d.id);
    const added = [];
    try {
      for (const d of provider.deployments) {
        const created = await gateway("/model/new", {
          model_name: `${d.alias}-hosted`,
          litellm_params: {
            model: d.model,
            api_key: apiKey,
            // Set here because a model missing from LiteLLM's price map costs $0, which caps can't see.
            input_cost_per_token: d.inputCostPerToken,
            output_cost_per_token: d.outputCostPerToken,
          },
          model_info: { [PROVIDER_FIELD]: id },
        });
        const createdId = created?.model_id ?? created?.model_info?.id;
        if (createdId) added.push(createdId);
      }
    } catch (err) {
      // All or nothing. A half-connected provider would serve some aliases and not others.
      await remove(added).catch(() => {});
      throw err;
    }
    // A replaced key goes only once its replacement is in place.
    await remove(before);
  };

  const disconnect = async (id) => {
    await remove((await deployments()).filter((d) => d.provider === id).map((d) => d.id));
  };

  const taskKeyAlias = (taskId) => `warpcore-task-${taskId}`;

  const warpcoreTeam = async () => {
    const team = (await gateway("/team/list")).find((t) => t.team_alias === TEAM);
    if (!team) throw new Refusal(502, "gateway_error");
    return team;
  };

  /** Before any were set, the daily cap is whatever the team was given when the keys were issued. */
  const capsOf = (team) => {
    const stored = team.metadata?.[CAPS_FIELD] ?? {};
    const pick = (name, fallback) => (typeof stored[name] === "number" ? stored[name] : fallback);
    return {
      dailyUsd: pick("dailyUsd", typeof team.max_budget === "number" ? team.max_budget : CAP_LIMITS.dailyUsd.fallback),
      taskUsd: pick("taskUsd", CAP_LIMITS.taskUsd.fallback),
    };
  };

  const cents = (value, max) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max && Math.round(value * 100) === value * 100;

  /**
   * The daily cap goes on the team (everything, tasks included) and on each alias's own key, so one
   * alias can't spend the whole day by itself. The task cap bounds every task key issued after this.
   */
  const setCaps = async (body) => {
    const { dailyUsd, taskUsd } = body ?? {};
    if (!cents(dailyUsd, CAP_LIMITS.dailyUsd.max) || !cents(taskUsd, CAP_LIMITS.taskUsd.max)) throw new Refusal(400, "invalid");
    const team = await warpcoreTeam();
    const { keys = [] } = await gateway(`/key/list?team_id=${encodeURIComponent(team.team_id)}&size=100&return_full_object=true`);
    const aliasKeys = keys.filter((k) => typeof k === "object" && ALIAS_KEY.test(k.key_alias ?? "") && typeof k.token === "string");
    for (const k of aliasKeys) await gateway("/key/update", { key: k.token, max_budget: dailyUsd });
    await gateway("/team/update", {
      team_id: team.team_id,
      max_budget: dailyUsd,
      budget_duration: "1d",
      metadata: { ...(team.metadata ?? {}), [CAPS_FIELD]: { dailyUsd, taskUsd } },
    });
    return { dailyUsd, taskUsd };
  };

  const issueTaskKey = async ({ taskId, alias, capUsd, ttlSeconds }) => {
    const valid =
      typeof taskId === "string" &&
      TASK_ID.test(taskId) &&
      typeof alias === "string" &&
      typeof capUsd === "number" &&
      capUsd >= 0 &&
      capUsd <= MAX_TASK_CAP_USD &&
      Number.isInteger(ttlSeconds) &&
      ttlSeconds >= MIN_TASK_KEY_SECONDS &&
      ttlSeconds <= MAX_TASK_KEY_SECONDS;
    if (!valid) throw new Refusal(400, "invalid");
    const team = await warpcoreTeam();
    if (!team.models?.includes(alias)) throw new Refusal(400, "invalid");
    // Never more than the task cap in Settings, or than what's left of today's. The team only
    // refuses once it's strictly over, so a day spent to the cent would otherwise let a task start.
    const caps = capsOf(team);
    const leftToday = Math.max(0, caps.dailyUsd - (typeof team.spend === "number" ? team.spend : 0));
    const granted = Math.floor(Math.min(capUsd, caps.taskUsd, leftToday) * 10_000) / 10_000;
    const { key } = await gateway("/key/generate", {
      team_id: team.team_id,
      key_alias: taskKeyAlias(taskId),
      models: [alias],
      max_budget: granted,
      duration: `${ttlSeconds}s`,
    });
    return { key, capUsd: granted };
  };

  const revokeTaskKey = async (taskId, key) => {
    if (typeof key !== "string" || !KEY_SHAPE.test(key)) throw new Refusal(400, "invalid");
    const { info } = await gateway(`/key/info?key=${encodeURIComponent(key)}`);
    // Only that task's own key, so this can't take away the API's keys or another task's.
    if (info?.key_alias !== taskKeyAlias(taskId)) throw new Refusal(404, "not_found");
    await gateway("/key/delete", { keys: [key] });
    return { spentUsd: typeof info.spend === "number" ? info.spend : 0 };
  };

  const readJson = async (req) => {
    try {
      return JSON.parse(await readBody(req));
    } catch (err) {
      if (err instanceof Refusal) throw err;
      throw new Refusal(400, "invalid");
    }
  };

  const handle = async (req) => {
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname === "/health") return { status: 200, body: { status: "ok" } };
    if (!sameToken(req.headers.authorization, `Bearer ${adminToken}`)) throw new Refusal(401, "unauthorized");
    if (pathname === "/providers" && req.method === "GET") return { status: 200, body: await status() };
    if (pathname === "/caps" && req.method === "GET") return { status: 200, body: capsOf(await warpcoreTeam()) };
    if (pathname === "/caps" && req.method === "PUT") return { status: 200, body: await setCaps(await readJson(req)) };
    if (pathname === "/task-keys" && req.method === "POST") return { status: 201, body: await issueTaskKey(await readJson(req)) };
    const revoke = /^\/task-keys\/([0-9a-f-]{36})\/revoke$/.exec(pathname);
    if (revoke?.[1] && req.method === "POST") {
      if (!TASK_ID.test(revoke[1])) throw new Refusal(400, "invalid");
      return { status: 200, body: await revokeTaskKey(revoke[1], (await readJson(req)).key) };
    }

    const match = /^\/providers\/([a-z0-9-]+)$/.exec(pathname);
    // Object.hasOwn, so "constructor" and friends aren't providers.
    const id = match?.[1];
    if (!id || !Object.hasOwn(providers, id)) throw new Refusal(404, "not_found");

    if (req.method === "DELETE") {
      await disconnect(id);
      return { status: 200, body: await status() };
    }
    if (req.method === "PUT") {
      let apiKey;
      try {
        apiKey = JSON.parse(await readBody(req)).apiKey;
      } catch (err) {
        if (err instanceof Refusal) throw err;
        throw new Refusal(400, "invalid");
      }
      if (typeof apiKey !== "string" || !KEY_SHAPE.test(apiKey)) throw new Refusal(400, "invalid");
      await connect(id, providers[id], apiKey);
      return { status: 200, body: await status() };
    }
    throw new Refusal(405, "method_not_allowed");
  };

  return createServer((req, res) => {
    handle(req)
      .catch((err) => {
        if (err instanceof Refusal) return { status: err.status, body: { error: err.code } };
        // The name only: a message could quote a key.
        console.error(`provider-admin: ${err?.name ?? "error"}`);
        return { status: 500, body: { error: "internal" } };
      })
      .then(({ status: code, body }) => {
        res.writeHead(code, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const required = (name) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  createAdmin({
    gatewayUrl: required("GATEWAY_URL"),
    masterKey: required("LITELLM_MASTER_KEY"),
    adminToken: required("PROVIDER_ADMIN_TOKEN"),
    providers: JSON.parse(readFileSync(required("PROVIDERS_FILE"), "utf8")),
  }).listen(Number(process.env.PORT ?? 4100), "0.0.0.0");
}
