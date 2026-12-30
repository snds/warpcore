// The one thing allowed to hold the gateway's master key on behalf of the settings screen.
//
// Warpcore's API faces the internet, and LiteLLM's model routes accept any api_base and resolve
// os.environ references, so a caller with the master key could send any stored key anywhere. This
// service can do a few fixed things and nothing else: connect, edit or remove a provider from a
// generated catalog, add an OpenAI-compatible endpoint at a public address (or, if the owner allows
// it, a local one), issue or revoke a capped key for one task, issue one that reaches a single
// provider, read what OpenRouter says is left, and read or set the two spend caps.
// No key ever takes an `os.environ/` reference, so none can carry a stored secret anywhere. A
// compromised API can do those, and can't reach anything else. A task's key sits under the team's
// overall daily cap, and never routes to a provider that may train on prompts.
//
// No dependencies, and no logging of bodies. Runs in the gateway stack: deploy/gateway/compose.yaml.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { BlockList, isIP } from "node:net";
import { pathToFileURL } from "node:url";

const MAX_BODY_BYTES = 8192;
const TIMEOUT_MS = 15_000;
/** Printable, with no spaces or line breaks, so a key can't add a header or smuggle anything. */
const KEY_SHAPE = /^[\x21-\x7e]{8,512}$/;
const PROVIDER_FIELD = "warpcore_provider";
const PLAN_FIELD = "warpcore_plan";
/** What's been changed in Settings: hidden, renamed or re-mapped providers, and custom endpoints. */
const PROVIDERS_FIELD = "warpcore_providers";
/** LiteLLM resolves these to its own environment, which holds other providers' keys. */
const SECRET_REFERENCE = /^\s*(os\.environ|oidc)\//i;
const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const LABEL = /^[^\x00-\x1f\x7f]{1,60}$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:\/@+-]{0,199}$/;
const MAX_CUSTOM = 10;
const ALIAS_NAME = /^[a-z][a-z0-9-]{0,39}$/;
const MAX_ORDER = 40;
const RATE_LIMITED_WINDOW_MS = 5 * 60_000;
/** A 429 moves on to another deployment in the group this many times, then to the next group. */
const RATE_LIMIT_RETRIES = 2;
const OPENROUTER_AUTH_URL = "https://openrouter.ai/auth";
const OPENROUTER_KEYS_URL = "https://openrouter.ai/api/v1/auth/keys";
const OPENROUTER_KEY_URL = "https://openrouter.ai/api/v1/key";
const SIGN_IN_MS = 10 * 60_000;
const MAX_PENDING_SIGN_INS = 20;

/** Loopback, private, link-local, carrier-grade NAT (Tailscale), and the like: never, unless the owner allows it. */
const LOCAL = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) LOCAL.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]]) LOCAL.addSubnet(net, prefix, "ipv6");

export function isPrivateAddress(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return LOCAL.check(mapped[1], "ipv4");
  const family = isIP(address);
  if (family === 0) return true;
  return LOCAL.check(address, family === 4 ? "ipv4" : "ipv6");
}

// ── Look for computers (Settings review) ─────────────────────────────────────────────────────
//
// A GET to two fixed paths on two fixed ports, Ollama's and LM Studio's, on private addresses only:
// the /24 around each address this stack already knows on the home network (the desktop's model
// server, the computers added before, this machine's own), plus LAN_SCAN if the owner set one. It
// sends no key and no body, and answers only what it found and the models' names.
const SCAN_PORTS = [
  { port: 11434, kind: "ollama", path: "/api/tags", names: (body) => (Array.isArray(body?.models) ? body.models.map((m) => m?.name) : []) },
  { port: 1234, kind: "lmstudio", path: "/v1/models", names: (body) => (Array.isArray(body?.data) ? body.data.map((m) => m?.id) : []) },
];
const SCAN_TIMEOUT_MS = 700;
const SCAN_CONCURRENCY = 64;
const MAX_SCAN_HOSTS = 1024;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** The hosts to try: each private IPv4 hint's /24 (a hint may be `a.b.c.0/24` or an address), and named private hosts as they are. */
export function scanHosts(hints) {
  const hosts = new Set();
  for (const raw of hints) {
    const hint = String(raw ?? "").trim();
    if (!hint) continue;
    let host = hint.replace(/\/\d+$/, "");
    try {
      if (/^[a-z]+:\/\//i.test(host)) host = new URL(host).hostname;
    } catch {
      continue;
    }
    const ip = IPV4.exec(host);
    if (ip) {
      if (!isPrivateAddress(host) || host.startsWith("127.") || host.startsWith("0.")) continue;
      for (let last = 1; last < 255; last++) hosts.add(`${ip[1]}.${ip[2]}.${ip[3]}.${last}`);
    } else if (host === "host.docker.internal" || host.endsWith(".local")) hosts.add(host);
    if (hosts.size >= MAX_SCAN_HOSTS) break;
  }
  return [...hosts].slice(0, MAX_SCAN_HOSTS);
}

/** This machine's own private IPv4 addresses, as hints. */
const ownAddresses = () =>
  Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => a.address);

/** Every Ollama or LM Studio that answers on the hosts, with its models' names. */
export async function scanNetwork(hosts, fetchFn = fetch) {
  const tries = hosts.flatMap((host) => SCAN_PORTS.map((p) => ({ host, ...p })));
  const found = [];
  let next = 0;
  const worker = async () => {
    while (next < tries.length) {
      const t = tries[next++];
      try {
        const response = await fetchFn(`http://${t.host}:${t.port}${t.path}`, { signal: AbortSignal.timeout(SCAN_TIMEOUT_MS), redirect: "error" });
        if (!response.ok) continue;
        const models = t.names(await response.json()).filter((m) => typeof m === "string" && MODEL.test(m)).slice(0, 50);
        found.push({ host: t.host, kind: t.kind, baseUrl: `http://${t.host}:${t.port}/v1`, models });
      } catch {
        // Nothing there, or not one of these.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, tries.length) }, worker));
  return found.sort((a, b) => a.host.localeCompare(b.host, "en", { numeric: true }) || a.kind.localeCompare(b.kind));
}

const lookupAll = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** The prefix a catalog provider's models share, such as `groq/`, so a re-mapped model can't take its key elsewhere. */
const modelPrefix = (def) => {
  const first = Object.values(def.plans).flatMap((p) => p.deployments)[0]?.model ?? "";
  return first.slice(0, first.indexOf("/") + 1);
};
const TEAM = "warpcore";
/** How the gateway names a deployment. */
const DEPLOYMENT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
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

/** The alias a group serves: `general` for general, general-hosted, general-hosted-trains or general-fallback. */
const aliasOf = (group) => group.replace(/-(hosted(-trains)?|fallback)$/, "");

/**
 * `aliases` is the generated aliases.json. Without it, which aliases can take a hosted model is read
 * from the gateway's own groups, as it was before Claude's models moved out of the generated config.
 * `seedKeys` are keys the server's .env still holds from before they moved into Settings: each is
 * connected once, on start, if its provider isn't connected yet, and is never read again.
 */
export function createAdmin(options) {
  const { gatewayUrl, masterKey, adminToken, providers, seedKeys = {}, fetchFn = fetch, lookupFn = lookupAll, lanHints = [], scanFetch = fetch, ownHints = ownAddresses } = options;
  const gateway = async (path, body, method) => {
    const response = await fetchFn(`${gatewayUrl}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: { authorization: `Bearer ${masterKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Its body can quote what was sent, which here is a key. Only the status goes any further.
    if (!response.ok) throw new Refusal(502, "gateway_error");
    return response.json();
  };

  // ── Providers (inf-14) ──────────────────────────────────────────────────────────────────────
  //
  // The catalog (providers.json) lists trusted providers, each with a free and/or paid plan. What a
  // person changes in Settings — a provider hidden, renamed, re-mapped, switched to paid, or a custom
  // endpoint — lives in the team's metadata. Keys live only in the gateway's own deployments.
  //
  // Each connected alias becomes one deployment in `<alias>-hosted`, or `<alias>-hosted-trains` when
  // the plan may train on prompts. Chat falls back through both; a task's key only through the first,
  // so workspace and private code never reach a provider that may train on it.

  /** Our deployments, with the provider and plan each belongs to. Nothing else in the gateway is touched. */
  const deployments = async () => {
    const { data = [] } = await gateway("/model/info");
    return data
      .filter((m) => m.model_info?.[PROVIDER_FIELD] && m.model_info?.id)
      .map((m) => ({ id: m.model_info.id, provider: m.model_info[PROVIDER_FIELD], plan: m.model_info[PLAN_FIELD] ?? null, group: m.model_name, alias: aliasOf(m.model_name) }));
  };

  /** Aliases a hosted model can stand in for: those whose local model has a cloud fallback after it. */
  const hostableAliases = async () => {
    const aliases = options.aliases;
    if (aliases) return Object.entries(aliases).filter(([, a]) => a && a.fallback !== a.model).map(([name]) => name);
    const { data = [] } = await gateway("/model/info");
    const names = new Set(data.map((m) => m.model_name));
    return [...names].filter((n) => typeof n === "string" && n.endsWith("-fallback")).map((n) => n.slice(0, -"-fallback".length)).filter((a) => names.has(a));
  };

  /** The order a person put each job group's providers in (Settings › Job groups). Junk is dropped, not refused. */
  const readOrder = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    for (const [alias, ids] of Object.entries(raw)) if (Array.isArray(ids)) out[alias] = ids.filter((id) => typeof id === "string");
    return out;
  };

  /**
   * Where a deployment sits in its group: LiteLLM tries `order` 1 first, then 2, and so on. A provider the
   * person placed goes at its place; the rest follow, free before paid, as before anyone reordered.
   */
  const rankOf = (state, providerId, alias, plan) => {
    const placed = state?.order?.[alias] ?? [];
    const at = placed.indexOf(providerId);
    return at >= 0 ? at + 1 : placed.length + (plan === "free" ? 1 : 2);
  };

  const readState = (team) => {
    const raw = team.metadata?.[PROVIDERS_FIELD] ?? {};
    return {
      hidden: Array.isArray(raw.hidden) ? raw.hidden.filter((id) => typeof id === "string") : [],
      overrides: raw.overrides && typeof raw.overrides === "object" ? raw.overrides : {},
      custom: raw.custom && typeof raw.custom === "object" ? raw.custom : {},
      order: readOrder(raw.order),
    };
  };

  const writeState = async (team, state) => {
    await gateway("/team/update", { team_id: team.team_id, metadata: { ...(team.metadata ?? {}), [PROVIDERS_FIELD]: state } });
  };

  /** A catalog entry or a custom endpoint, with what's been changed in Settings applied. */
  const definition = (state, id) => {
    if (Object.hasOwn(state.custom, id)) {
      const c = state.custom[id];
      return {
        id,
        label: c.label,
        custom: true,
        baseUrl: c.baseUrl,
        allowLocal: c.allowLocal === true,
        keysUrl: null,
        plans: { [c.plan ?? "free"]: { trains: c.trains !== false, deployments: Object.entries(c.models ?? {}).map(([alias, model]) => ({ alias, model: `openai/${model}` })) } },
      };
    }
    if (!Object.hasOwn(providers, id) || id.startsWith("$")) return null;
    const p = providers[id];
    const o = state.overrides[id] ?? {};
    const plans = {};
    for (const [name, plan] of Object.entries(p.plans ?? {})) {
      const models = o.models?.[name] ?? {};
      plans[name] = {
        ...plan,
        deployments: plan.deployments
          .map((d) => (Object.hasOwn(models, d.alias) ? (models[d.alias] === null ? null : { ...d, model: models[d.alias] }) : d))
          .filter(Boolean),
      };
    }
    return { id, label: o.label ?? p.label, custom: false, keysUrl: p.keysUrl, verifyUrl: p.verifyUrl, verifyAuth: p.verifyAuth ?? "bearer", apiBase: p.apiBase ?? null, needsAccountId: p.needsAccountId === true, signIn: p.signIn ?? null, plans, preferredPlan: o.plan ?? null };
  };

  /** Free unless chosen otherwise; a deployment from before plans existed was a paid one. */
  const planOf = (def, connected) => {
    const names = Object.keys(def.plans);
    const live = connected.find((d) => d.plan)?.plan ?? (connected.length > 0 && def.plans.paid ? "paid" : null);
    const wanted = def.preferredPlan ?? live;
    return names.includes(wanted) ? wanted : names.includes("free") ? "free" : names[0];
  };

  /** Deployments that failed with a 429 in the last few minutes. Quiet when the logs can't say. */
  const rateLimitedIds = async (team) => {
    const stamp = (t) => new Date(t).toISOString().slice(0, 19).replace("T", " ");
    const now = Date.now();
    try {
      const query = new URLSearchParams({ team_id: team.team_id, status_filter: "failure", error_code: "429", start_date: stamp(now - RATE_LIMITED_WINDOW_MS), end_date: stamp(now + 60_000), page_size: "100" });
      const { data = [] } = await gateway(`/spend/logs/ui?${query}`);
      return new Set(data.map((row) => row.model_id).filter(Boolean));
    } catch {
      return new Set();
    }
  };

  const status = async () => {
    const team = await warpcoreTeam();
    const state = readState(team);
    const live = await deployments();
    const limited = await rateLimitedIds(team);
    const ids = [...Object.keys(providers).filter((id) => !id.startsWith("$") && !state.hidden.includes(id)), ...Object.keys(state.custom)];
    return {
      providers: ids.map((id) => {
        const def = definition(state, id);
        const connected = live.filter((d) => d.provider === id);
        const plan = planOf(def, connected);
        return {
          id,
          label: def.label,
          keysUrl: def.keysUrl ?? "",
          connected: connected.length > 0,
          plan,
          plans: Object.keys(def.plans),
          trains: def.plans[plan].trains === true,
          rateLimited: connected.some((d) => limited.has(d.id)),
          signIn: def.signIn ?? null,
          needsAccountId: def.needsAccountId === true,
          custom: def.custom,
          ...(def.custom ? { baseUrl: def.baseUrl } : {}),
          aliases: def.plans[plan].deployments.map((d) => ({ alias: d.alias, model: d.model })),
        };
      }),
      hidden: state.hidden.filter((id) => Object.hasOwn(providers, id)).map((id) => ({ id, label: definition(state, id).label })),
      order: state.order,
    };
  };

  /** Anthropic takes its key in its own header, with the API version it should answer in. */
  const verifyHeaders = (auth, apiKey) => (auth === "anthropic" ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" } : { authorization: `Bearer ${apiKey}` });

  const verify = async (url, apiKey, auth = "bearer") => {
    let response;
    try {
      response = await fetchFn(url, { headers: verifyHeaders(auth, apiKey), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Refusal(502, "provider_unreachable");
    }
    if (response.status === 401 || response.status === 403) throw new Refusal(422, "key_rejected");
    if (!response.ok) throw new Refusal(502, "provider_unreachable");
  };

  const remove = async (ids) => {
    for (const id of ids) await gateway("/model/delete", { id });
  };

  /**
   * One deployment's settings. Free plans cost nothing and carry the provider's limits. A deployment
   * with a `group` (Claude's) is that group's own model, such as general-fallback or strongest, rather
   * than one of the hosted stand-ins for a local model.
   */
  const paramsFor = (def, plan, d, extra, state) => {
    const p = def.plans[plan];
    // LiteLLM's own price map has these, and is kept current with the provider's prices.
    const priced = d.priceMap === true && plan !== "free";
    return {
      model_name: d.group ?? `${d.alias}-hosted${p.trains ? "-trains" : ""}`,
      litellm_params: {
        model: d.model,
        ...extra,
        // Set here because a model missing from LiteLLM's price map costs $0, which caps can't see.
        ...(priced
          ? {}
          : { input_cost_per_token: plan === "free" ? 0 : d.inputCostPerToken ?? 0, output_cost_per_token: plan === "free" ? 0 : d.outputCostPerToken ?? 0 }),
        ...(p.limits?.rpm ? { rpm: p.limits.rpm } : {}),
        ...(p.limits?.tpm ? { tpm: p.limits.tpm } : {}),
        // The person's order, else free first, then paid; a 429 cools a deployment for a minute rather than being retried at it.
        order: rankOf(state, def.id, d.alias, plan),
        cooldown_time: 60,
      },
      model_info: { [PROVIDER_FIELD]: def.id, [PLAN_FIELD]: plan },
    };
  };

  /** Fallbacks for chat (both groups) and for tasks (never the group that may train), with a 429 retried on another deployment. */
  const routing = (aliases, { trains }) => ({
    fallbacks: aliases.map((a) => ({ [a]: [`${a}-hosted`, ...(trains ? [`${a}-hosted-trains`] : []), `${a}-fallback`] })),
    model_group_retry_policy: Object.fromEntries(aliases.flatMap((a) => [`${a}-hosted`, `${a}-hosted-trains`].map((g) => [g, { RateLimitErrorRetries: RATE_LIMIT_RETRIES }]))),
  });

  const applyRouting = async () => {
    const team = await warpcoreTeam();
    await gateway("/team/update", { team_id: team.team_id, router_settings: routing(await hostableAliases(), { trains: true }) });
  };

  const connect = async (id, { apiKey, accountId }) => {
    if (typeof apiKey !== "string" || !KEY_SHAPE.test(apiKey) || SECRET_REFERENCE.test(apiKey)) throw new Refusal(400, "invalid");
    const team = await warpcoreTeam();
    const state = readState(team);
    const def = definition(state, id);
    if (!def || (!def.custom && state.hidden.includes(id))) throw new Refusal(404, "not_found");
    let apiBase = null;
    if (def.needsAccountId) {
      if (typeof accountId !== "string" || !ACCOUNT_ID.test(accountId)) throw new Refusal(400, "invalid");
      apiBase = def.apiBase.replace("{accountId}", accountId);
    } else if (def.custom) {
      await checkAddress(def.baseUrl, def.allowLocal);
      apiBase = def.baseUrl;
    }
    // A custom endpoint isn't called here: the address check is all it gets before the gateway uses it.
    if (!def.custom) await verify(def.verifyUrl.replace("{accountId}", accountId ?? ""), apiKey, def.verifyAuth);
    const hostable = await hostableAliases();
    const before = (await deployments()).filter((d) => d.provider === id);
    const plan = planOf(def, before);
    const added = [];
    try {
      for (const d of def.plans[plan].deployments) {
        if (!d.group && !hostable.includes(d.alias)) continue;
        const created = await gateway("/model/new", paramsFor(def, plan, d, { api_key: apiKey, ...(apiBase ? { api_base: apiBase } : {}) }, state));
        const createdId = created?.model_id ?? created?.model_info?.id;
        if (createdId) added.push(createdId);
      }
    } catch (err) {
      // All or nothing. A half-connected provider would serve some aliases and not others.
      await remove(added).catch(() => {});
      throw err;
    }
    if (id === "openrouter") await keepKey(apiKey);
    // A replaced key goes only once its replacement is in place.
    await remove(before.map((d) => d.id));
    await applyRouting();
  };

  const disconnect = async (id) => {
    if (id === "openrouter") await forgetKey();
    await remove((await deployments()).filter((d) => d.provider === id).map((d) => d.id));
  };

  // ── What's left on OpenRouter ────────────────────────────────────────────────────────────────
  //
  // Only the key itself can ask, and the gateway never gives a key back. Its own way to ask with one it holds
  // (use_in_pass_through) would let every key it issues, a sandbox's too, use the whole account. So a second copy is
  // kept here, sealed with a key only this service can make, where only the master key reads.
  const LIMITS_CREDENTIAL = "warpcore-openrouter-limits";
  const sealingKey = Buffer.from(hkdfSync("sha256", masterKey, "", "warpcore openrouter limits", 32));

  const forgetKey = async () => {
    // Not there is as good as gone.
    await gateway(`/credentials/${LIMITS_CREDENTIAL}`, undefined, "DELETE").catch(() => {});
  };
  /** Without it OpenRouter still answers, so a copy that can't be kept never stops a connect. */
  const keepKey = async (apiKey) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", sealingKey, iv, { authTagLength: 16 });
    const sealed = Buffer.concat([iv, cipher.update(apiKey, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
    await forgetKey();
    await gateway("/credentials", { credential_name: LIMITS_CREDENTIAL, credential_values: { note: "sealed by provider-admin" }, credential_info: { sealed } }).catch(() => {});
  };
  /** OpenRouter's own answer, numbers only. Null: there's no copy, from a sign-in before this. */
  const openRouterLeft = async () => {
    const { credentials = [] } = await gateway("/credentials");
    const sealed = credentials.find((c) => c.credential_name === LIMITS_CREDENTIAL)?.credential_info?.sealed;
    if (typeof sealed !== "string") return null;
    let key;
    try {
      const raw = Buffer.from(sealed, "base64");
      const open = createDecipheriv("aes-256-gcm", sealingKey, raw.subarray(0, 12), { authTagLength: 16 });
      open.setAuthTag(raw.subarray(-16));
      key = Buffer.concat([open.update(raw.subarray(12, -16)), open.final()]).toString("utf8");
    } catch {
      return null;
    }
    let response;
    try {
      response = await fetchFn(OPENROUTER_KEY_URL, { redirect: "error", headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Refusal(502, "provider_unreachable");
    }
    if (!response.ok) throw new Refusal(502, "provider_unreachable");
    const data = (await response.json().catch(() => null))?.data ?? {};
    const number = (it) => (typeof it === "number" ? it : null);
    const free = data.free_model_daily_requests;
    return {
      limit: number(data.limit),
      limit_remaining: number(data.limit_remaining),
      limit_reset: typeof data.limit_reset === "string" ? data.limit_reset : null,
      free_model_daily_requests: typeof free?.limit === "number" && typeof free?.remaining === "number" ? { limit: free.limit, remaining: free.remaining } : null,
    };
  };

  /**
   * Rename, re-map, or switch plan. A connected provider's deployments are changed in place, which
   * keeps their stored key; an alias with no deployment yet needs the key again.
   */
  const edit = async (id, body) => {
    const team = await warpcoreTeam();
    const state = readState(team);
    const def = definition(state, id);
    if (!def) throw new Refusal(404, "not_found");
    const { label, plan, models } = body ?? {};
    if (label !== undefined && (typeof label !== "string" || !LABEL.test(label.trim()))) throw new Refusal(400, "invalid");
    if (plan !== undefined && !Object.hasOwn(def.plans, plan)) throw new Refusal(400, "invalid");
    const connected = (await deployments()).filter((d) => d.provider === id);
    const targetPlan = plan ?? planOf(def, connected);
    const prefix = def.custom ? "" : modelPrefix(def);
    if (models !== undefined) {
      if (!models || typeof models !== "object" || Array.isArray(models)) throw new Refusal(400, "invalid");
      const hostable = await hostableAliases();
      const own = new Set(Object.values(def.plans).flatMap((p) => p.deployments.filter((d) => d.group).map((d) => d.alias)));
      for (const [alias, model] of Object.entries(models)) {
        if (!hostable.includes(alias) && !own.has(alias)) throw new Refusal(400, "invalid");
        if (model !== null && (typeof model !== "string" || !MODEL.test(model) || (prefix && !model.startsWith(prefix)))) throw new Refusal(400, "invalid");
      }
    }

    if (def.custom) {
      const c = state.custom[id];
      if (label !== undefined) c.label = label.trim();
      if (models !== undefined) for (const [alias, model] of Object.entries(models)) model === null ? delete c.models[alias] : (c.models[alias] = model);
    } else {
      const o = (state.overrides[id] ??= {});
      if (label !== undefined) o.label = label.trim();
      if (plan !== undefined) o.plan = plan;
      if (models !== undefined) o.models = { ...(o.models ?? {}), [targetPlan]: { ...(o.models?.[targetPlan] ?? {}), ...models } };
    }
    const next = definition(state, id);
    if (connected.length > 0) {
      const wanted = next.plans[targetPlan].deployments;
      const byAlias = new Map(connected.map((d) => [d.alias, d]));
      if (wanted.some((d) => !byAlias.has(d.alias))) throw new Refusal(409, "needs_key");
      for (const d of wanted) {
        const live = byAlias.get(d.alias);
        await gateway(`/model/${encodeURIComponent(live.id)}/update`, paramsFor(next, targetPlan, d, {}, state), "PATCH");
        byAlias.delete(d.alias);
      }
      await remove([...byAlias.values()].map((d) => d.id));
      await applyRouting();
    }
    await writeState(team, state);
  };

  /**
   * A job group's providers in the order the person wants them tried. The order is saved, then each
   * connected deployment in that group gets its new place in the gateway, keeping its key.
   */
  const reorder = async (body) => {
    const { alias, providers: ids } = body ?? {};
    if (typeof alias !== "string" || !ALIAS_NAME.test(alias)) throw new Refusal(400, "invalid");
    if (!Array.isArray(ids) || ids.length > MAX_ORDER || new Set(ids).size !== ids.length) throw new Refusal(400, "invalid");
    const team = await warpcoreTeam();
    const state = readState(team);
    if (!(await hostableAliases()).includes(alias)) throw new Refusal(400, "invalid");
    for (const id of ids) if (typeof id !== "string" || !definition(state, id)) throw new Refusal(400, "invalid");
    state.order[alias] = [...ids];
    // Saved first: if the gateway stops halfway, the next connect or edit puts the rest in place.
    await writeState(team, state);
    for (const d of (await deployments()).filter((x) => x.alias === alias && /-hosted(-trains)?$/.test(x.group))) {
      const def = definition(state, d.provider);
      if (!def) continue;
      await gateway(`/model/${encodeURIComponent(d.id)}/update`, { model_name: d.group, litellm_params: { order: rankOf(state, d.provider, alias, d.plan) } }, "PATCH");
    }
  };

  /** Off the list, and disconnected. A catalog provider comes back with Restore; a custom one is gone. */
  const hide = async (id) => {
    const team = await warpcoreTeam();
    const state = readState(team);
    if (!definition(state, id)) throw new Refusal(404, "not_found");
    await disconnect(id);
    if (Object.hasOwn(state.custom, id)) delete state.custom[id];
    else if (!state.hidden.includes(id)) state.hidden.push(id);
    await writeState(team, state);
  };

  /** One catalog provider back on the list, or, without an id, the catalog as shipped. Keys stay. */
  const restore = async (id) => {
    const team = await warpcoreTeam();
    const state = readState(team);
    if (id === undefined) {
      state.hidden = [];
      state.overrides = {};
    } else {
      if (typeof id !== "string" || !Object.hasOwn(providers, id) || id.startsWith("$")) throw new Refusal(404, "not_found");
      state.hidden = state.hidden.filter((h) => h !== id);
    }
    await writeState(team, state);
  };

  /** Any OpenAI-compatible endpoint. Public https only, unless the owner allows the local network. */
  const addCustom = async (body) => {
    const { label, baseUrl, apiKey, trains, allowLocal, models } = body ?? {};
    if (typeof label !== "string" || !LABEL.test(label.trim())) throw new Refusal(400, "invalid");
    if (typeof trains !== "boolean" || typeof allowLocal !== "boolean") throw new Refusal(400, "invalid");
    if (!models || typeof models !== "object" || Array.isArray(models) || Object.keys(models).length === 0) throw new Refusal(400, "invalid");
    const hostable = await hostableAliases();
    for (const [alias, model] of Object.entries(models)) if (!hostable.includes(alias) || typeof model !== "string" || !MODEL.test(model)) throw new Refusal(400, "invalid");
    if (apiKey !== undefined && (typeof apiKey !== "string" || !KEY_SHAPE.test(apiKey) || SECRET_REFERENCE.test(apiKey))) throw new Refusal(400, "invalid");
    const url = await checkAddress(baseUrl, allowLocal);
    const team = await warpcoreTeam();
    const state = readState(team);
    if (Object.keys(state.custom).length >= MAX_CUSTOM) throw new Refusal(400, "invalid");
    const id = `c-${randomBytes(4).toString("hex")}`;
    state.custom[id] = { label: label.trim(), baseUrl: url, trains, allowLocal, models: { ...models } };
    await writeState(team, state);
    // Keyless endpoints (a local server) still need a value, which the gateway sends as-is.
    await connect(id, { apiKey: apiKey ?? "no-key-needed" });
    return id;
  };

  // ── Sign in with OpenRouter: OAuth PKCE, with the code exchanged here so the key never reaches a browser.
  const pending = new Map();

  const startSignIn = (body) => {
    const { callbackUrl } = body ?? {};
    let callback;
    try {
      callback = new URL(callbackUrl);
    } catch {
      throw new Refusal(400, "invalid");
    }
    const local = callback.hostname === "localhost" || callback.hostname === "127.0.0.1";
    if (callback.protocol !== "https:" && !(local && callback.protocol === "http:")) throw new Refusal(400, "invalid");
    const now = Date.now();
    for (const [state, entry] of pending) if (entry.expires < now) pending.delete(state);
    if (pending.size >= MAX_PENDING_SIGN_INS) throw new Refusal(429, "busy");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomBytes(16).toString("hex");
    pending.set(state, { verifier, expires: now + SIGN_IN_MS });
    callback.searchParams.set("state", state);
    const url = new URL(OPENROUTER_AUTH_URL);
    url.searchParams.set("callback_url", callback.href);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("key_label", "Warpcore");
    return { url: url.href };
  };

  const finishSignIn = async (body) => {
    const { state, code } = body ?? {};
    const entry = typeof state === "string" ? pending.get(state) : undefined;
    pending.delete(state);
    if (!entry || entry.expires < Date.now() || typeof code !== "string" || !KEY_SHAPE.test(code)) throw new Refusal(400, "invalid");
    let response;
    try {
      response = await fetchFn(OPENROUTER_KEYS_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: entry.verifier, code_challenge_method: "S256" }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new Refusal(502, "provider_unreachable");
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) throw new Refusal(422, "key_rejected");
    if (!response.ok) throw new Refusal(502, "provider_unreachable");
    const key = (await response.json().catch(() => null))?.key;
    if (typeof key !== "string") throw new Refusal(502, "provider_unreachable");
    await connect("openrouter", { apiKey: key });
  };

  const checkAddress = async (baseUrl, allowLocal) => {
    let url;
    try {
      url = new URL(baseUrl);
    } catch {
      throw new Refusal(400, "invalid");
    }
    if (url.username || url.password || url.search || url.hash) throw new Refusal(400, "invalid");
    if (url.protocol !== "https:" && !(allowLocal && url.protocol === "http:")) throw new Refusal(400, "invalid");
    if (!allowLocal) {
      const host = url.hostname.replace(/^\[|\]$/g, "");
      if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Refusal(400, "local_address");
      let addresses;
      try {
        addresses = await lookupFn(host);
      } catch {
        throw new Refusal(400, "unresolvable");
      }
      if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Refusal(400, "local_address");
    }
    return url.href.replace(/\/$/, "");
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
    // The team also lists single deployments, for issueAgentKey. A task goes by its alias, whose routing leaves out providers that train.
    if (DEPLOYMENT_ID.test(alias) || !team.models?.includes(alias)) throw new Refusal(400, "invalid");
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
      // Never the group that may train on prompts: a task carries workspace and private code.
      router_settings: routing(await hostableAliases(), { trains: false }),
    });
    return { key, capUsd: granted };
  };

  /**
   * A key that reaches one provider's own deployments, for a person's desktop app that puts each provider at its own
   * place in line. It has the daily cap, sits under the team's, and replaces the last one for that provider.
   */
  const issueAgentKey = async ({ provider }) => {
    if (typeof provider !== "string") throw new Refusal(400, "invalid");
    const all = await deployments();
    const mine = all.filter((d) => d.provider === provider);
    if (mine.length === 0) throw new Refusal(404, "not_found");
    const team = await warpcoreTeam();
    // The gateway checks the team's models as well as the key's.
    const live = new Set(all.map((d) => d.id));
    const wanted = [...new Set([...(team.models ?? []).filter((m) => !DEPLOYMENT_ID.test(m) || live.has(m)), ...live])];
    await gateway("/team/update", { team_id: team.team_id, models: wanted });
    const key_alias = `warpcore-agent-${provider}`;
    await gateway("/key/delete", { key_aliases: [key_alias] }).catch(() => {});
    const { key } = await gateway("/key/generate", { team_id: team.team_id, key_alias, models: mine.map((d) => d.id), max_budget: capsOf(team).dailyUsd, budget_duration: "1d" });
    return { key, deployments: Object.fromEntries(mine.map((d) => [d.alias, d.id])) };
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
    if (pathname === "/agent-keys" && req.method === "POST") return { status: 201, body: await issueAgentKey(await readJson(req)) };
    if (pathname === "/left/openrouter" && req.method === "GET") return { status: 200, body: { data: await openRouterLeft() } };
    const revoke = /^\/task-keys\/([0-9a-f-]{36})\/revoke$/.exec(pathname);
    if (revoke?.[1] && req.method === "POST") {
      if (!TASK_ID.test(revoke[1])) throw new Refusal(400, "invalid");
      return { status: 200, body: await revokeTaskKey(revoke[1], (await readJson(req)).key) };
    }

    if (pathname === "/providers" && req.method === "POST") {
      await addCustom(await readJson(req));
      return { status: 201, body: await status() };
    }
    if (pathname === "/providers/scan" && req.method === "POST") {
      // Computers already added aren't offered again.
      const state = readState(await warpcoreTeam());
      const known = Object.values(state.custom).map((c) => c.baseUrl);
      const hosts = scanHosts([...lanHints, ...known, ...ownHints()]);
      const found = (await scanNetwork(hosts, scanFetch)).filter((f) => !known.some((url) => url.replace(/\/+$/, "") === f.baseUrl));
      return { status: 200, body: { found } };
    }
    if (pathname === "/order" && req.method === "PUT") {
      await reorder(await readJson(req));
      return { status: 200, body: await status() };
    }
    if (pathname === "/providers/restore" && req.method === "POST") {
      await restore((await readJson(req)).id);
      return { status: 200, body: await status() };
    }
    if (pathname === "/sign-in/openrouter" && req.method === "POST") return { status: 200, body: startSignIn(await readJson(req)) };
    if (pathname === "/sign-in/openrouter/finish" && req.method === "POST") {
      await finishSignIn(await readJson(req));
      return { status: 200, body: await status() };
    }

    const match = /^\/providers\/([a-z0-9-]{1,40})(\/key)?$/.exec(pathname);
    const id = match?.[1];
    if (!id) throw new Refusal(404, "not_found");
    if (match[2]) {
      if (req.method !== "DELETE") throw new Refusal(405, "method_not_allowed");
      await disconnect(id);
      await applyRouting();
      return { status: 200, body: await status() };
    }
    if (req.method === "DELETE") {
      await hide(id);
      await applyRouting();
      return { status: 200, body: await status() };
    }
    if (req.method === "PUT") {
      await connect(id, await readJson(req));
      return { status: 200, body: await status() };
    }
    if (req.method === "PATCH") {
      await edit(id, await readJson(req));
      return { status: 200, body: await status() };
    }
    throw new Refusal(405, "method_not_allowed");
  };

  /** Each key the .env still holds goes in once, if its provider isn't connected yet. Retried for 3 minutes while the gateway starts, which can take over a minute on the server. */
  const seed = async ({ attempts = 60, delayMs = 3000 } = {}) => {
    for (const [id, apiKey] of Object.entries(seedKeys)) {
      if (!apiKey || !Object.hasOwn(providers, id)) continue;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
          if (!(await deployments()).some((d) => d.provider === id)) await connect(id, { apiKey });
          break;
        } catch (err) {
          // A rejected key stays out, and Settings says it isn't connected. Anything else may be the gateway starting.
          if (err instanceof Refusal && err.code === "key_rejected") break;
          if (attempt === attempts) console.error(`provider-admin: couldn't connect ${id} from the .env`);
          else await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }
  };

  const server = createServer((req, res) => {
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
  server.seed = seed;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const required = (name) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  const admin = createAdmin({
    gatewayUrl: required("GATEWAY_URL"),
    masterKey: required("LITELLM_MASTER_KEY"),
    adminToken: required("PROVIDER_ADMIN_TOKEN"),
    providers: JSON.parse(readFileSync(required("PROVIDERS_FILE"), "utf8")),
    aliases: process.env.ALIASES_FILE ? JSON.parse(readFileSync(process.env.ALIASES_FILE, "utf8")) : null,
    seedKeys: { anthropic: process.env.ANTHROPIC_API_KEY ?? "" },
    // Where to look for computers: the desktop's model server, and any ranges the owner lists.
    lanHints: [process.env.OLLAMA_API_BASE ?? "", ...(process.env.LAN_SCAN ?? "").split(",")],
  });
  admin.listen(Number(process.env.PORT ?? 4100), "0.0.0.0", () => void admin.seed());
}
