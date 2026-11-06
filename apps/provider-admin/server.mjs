// The one thing allowed to hold the gateway's master key on behalf of the settings screen.
//
// Warpcore's API faces the internet, and LiteLLM's model routes accept any api_base and resolve
// os.environ references, so a caller with the master key could send any stored key anywhere. This
// service can do three fixed things, for providers listed in a generated file, and nothing else. A
// compromised API can connect or remove a listed provider, and can't reach anything else.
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

  const handle = async (req) => {
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname === "/health") return { status: 200, body: { status: "ok" } };
    if (!sameToken(req.headers.authorization, `Bearer ${adminToken}`)) throw new Refusal(401, "unauthorized");
    if (pathname === "/providers" && req.method === "GET") return { status: 200, body: await status() };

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
