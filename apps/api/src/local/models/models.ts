import { createHash, randomBytes } from "node:crypto";
import { tryOrder, type AliasInfo, type ProviderInfo, type ProviderPlan } from "@warpcore/contracts";
import type { ServerAgent } from "@warpcore/contracts/sync";
import type { ThisComputer } from "@warpcore/contracts/this-computer";
import { GatewayError, MAX_REPLY_TOKENS, readStream, wireMessages, type Gateway, type GatewayChunk, type GatewayStream, type StreamOptions } from "../../gateway";
import { ProviderError, type ProviderList, type Providers } from "../../providers";
import type { Sealer } from "../../sources/seal";
import { jobsFor, lookForApps, type ModelApp } from "./apps";
import { CLOUD, JOBS, wireModel, type CloudProvider } from "./catalog";
import { CHATGPT, chatGptModels, type ChatGpt } from "./chatgpt";
import { CLAUDE_CODE, claudeModels, type ClaudeCode } from "./claude-code";
import { withAnyTools, withWrittenTools } from "../../prompt/written-tools";
import { COPILOT, copilotModels, type CopilotPlan } from "./copilot";
import { GROK, grokModels, type GrokPlan } from "./grok";
import { type AgentsThere, askServer } from "./server-agents";
import { fromOpenRouter, type Reading } from "../../usage/limits";
import type { Agent } from "../../usage/service";
import type { KeyRoute } from "../tasks/model-door";
import type { Helper } from "./helper";
import { createOnline, type Online } from "./online";
import { createModelStore, type ModelState } from "./store";

/** Printable, with no spaces or line breaks, so a key can't add a header. */
const KEY_SHAPE = /^[\x21-\x7e]{8,512}$/;
const VERIFY_MS = 15_000;
const APPS_STALE_MS = 30_000;
const MAX_CUSTOM = 10;
const SIGN_IN_MS = 10 * 60_000;
/** What's on this computer goes first: Claude Code, ChatGPT, Copilot and Grok Build plans, then the models that run here. The person can change it in Settings. */
const FIRST = [CLAUDE_CODE, CHATGPT, COPILOT, "ollama", "lmstudio"];

/** One provider, one job: everything it takes to ask it. */
type Route = {
  provider: string;
  alias: string;
  model: string;
  local: boolean;
  /** Asked through the person's own server. */
  onServer?: true;
  /** An OpenAI-compatible address. Null: a program on this computer, Claude Code, Codex, Copilot or Grok Build, or the person's own server. */
  http: { baseUrl: string; key: string | null; wire: string; plan: ProviderPlan; price: { input: number; output: number } | null } | null;
};
type View = { list: ProviderList; routes: Record<string, Route[]> };

export const OPENROUTER = "openrouter";
const HELPER_START_MS = 3_000;
/** Where each plan's own program goes for an answer. */
const PLAN_HOSTS: Record<string, string> = { [CLAUDE_CODE]: "api.anthropic.com", [CHATGPT]: "chatgpt.com", [COPILOT]: "api.githubcopilot.com", [GROK]: "grok.com" };
/** Each vendor's own page with the number. */
const USAGE_PAGES: Record<string, string> = {
  [CLAUDE_CODE]: "https://claude.ai/settings/usage",
  [CHATGPT]: "https://chatgpt.com/codex/settings/usage",
  [COPILOT]: "https://github.com/settings/copilot",
  [GROK]: "https://grok.com/?_s=usage",
  openrouter: "https://openrouter.ai/settings/keys",
};

/**
 * The model gateway of a Warpcore that runs on one computer. A server has LiteLLM and a service that holds its keys;
 * here one person's own programs and keys answer, tried in order, behind the same two interfaces.
 */
export function createLocalModels({
  file,
  sealer,
  claudeCode,
  chatGpt,
  copilot,
  grok,
  helper,
  signedInUrl,
  server = () => null,
  fetchFn = fetch,
  look = lookForApps,
  online = createOnline(),
}: {
  file: string;
  sealer: Sealer | null;
  claudeCode: ClaudeCode;
  chatGpt: ChatGpt;
  copilot: CopilotPlan;
  grok: GrokPlan;
  helper: Helper;
  /** Where a sign-in in the person's own browser comes back to. */
  signedInUrl: string;
  /** The person's own server, once they sign in to it. */
  server?: () => AgentsThere | null;
  fetchFn?: typeof fetch;
  look?: (fetchFn: typeof fetch) => Promise<ModelApp[]>;
  online?: Online;
}) {
  const store = createModelStore(file, sealer);
  /** The plans signed in to from here. Letting go of one ends its sign-in. */
  const plans: { id: string; label: string; plan: ChatGpt | CopilotPlan | GrokPlan; aliases: { alias: string; model: string }[] }[] = [
    { id: CHATGPT, label: "ChatGPT", plan: chatGpt, aliases: chatGptModels },
    { id: COPILOT, label: "GitHub Copilot", plan: copilot, aliases: copilotModels },
    { id: GROK, label: "Grok Build", plan: grok, aliases: grokModels },
  ];
  const planBy = (id: string) => plans.find((it) => it.id === id)?.plan;
  let apps: ModelApp[] = [];
  let appsAt = 0;
  /** The first look, as the app opens. Each program takes a second or more to say if it's signed in. */
  let looking = true;
  let view: View = { list: { providers: [], hidden: [] }, routes: {} };

  const planOf = (it: CloudProvider, state: ModelState): ProviderPlan => {
    const chosen = state.changes[it.id]?.plan;
    return chosen && it.plans[chosen] ? chosen : (Object.keys(it.plans)[0] as ProviderPlan);
  };

  const build = (state: ModelState): View => {
    const providers: ProviderInfo[] = [];
    const routes: Route[] = [];
    const base = { keysUrl: "", plans: [], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false } satisfies Partial<ProviderInfo>;
    const on = (id: string) => !state.off.includes(id);
    /** The person's own choice of model for each job, over what comes with the provider. */
    const chosen = (id: string, jobs: { alias: string; model: string }[]) => {
      const mine = state.changes[id]?.models ?? {};
      const merged = new Map(jobs.map((it) => [it.alias, it.model]));
      for (const [alias, model] of Object.entries(mine)) model === null ? merged.delete(alias) : merged.set(alias, model);
      return [...merged].map(([alias, model]) => ({ alias, model }));
    };

    if (!state.hidden.includes(CLAUDE_CODE) && claudeCode.status().state !== "missing") {
      const connected = claudeCode.ready() && on(CLAUDE_CODE);
      providers.push({ ...base, id: CLAUDE_CODE, label: "Claude Code", connected, plan: "paid", aliases: claudeModels });
      if (connected) for (const it of claudeModels) routes.push({ provider: CLAUDE_CODE, ...it, local: false, http: null });
    }
    // Listed only once it's signed in: a sign-in is the way to add it, not a key.
    for (const { id, label, plan, aliases } of plans) {
      if (!plan.ready() || state.hidden.includes(id)) continue;
      providers.push({ ...base, id, label, connected: on(id), plan: "paid", aliases });
      if (on(id)) for (const it of aliases) routes.push({ provider: id, ...it, local: false, http: null });
    }
    for (const app of apps) {
      if (state.hidden.includes(app.id) || app.state === "missing") continue;
      const aliases = chosen(app.id, jobsFor(app));
      const connected = app.state === "ready" && aliases.length > 0 && on(app.id);
      providers.push({ ...base, id: app.id, label: app.label, connected, plan: "free", aliases, baseUrl: app.baseUrl });
      if (connected) for (const it of aliases) routes.push({ provider: app.id, ...it, local: true, http: { baseUrl: app.baseUrl, key: null, wire: wireModel(it.model), plan: "free", price: null } });
    }
    for (const it of CLOUD) {
      if (state.hidden.includes(it.id)) continue;
      const plan = planOf(it, state);
      const { trains, deployments } = it.plans[plan]!;
      const aliases = chosen(it.id, deployments.map(({ alias, model }) => ({ alias, model })));
      const kept = state.keys[it.id];
      const key = kept ? store.open(it.id, kept.sealed) : null;
      const { id, label, keysUrl, signIn, needsAccountId } = it;
      providers.push({ ...base, id, label: state.changes[id]?.label ?? label, keysUrl, signIn, needsAccountId, connected: key !== null, plan, plans: Object.keys(it.plans) as ProviderPlan[], trains, aliases });
      if (key === null) continue;
      for (const { alias, model } of aliases) {
        const cost = deployments.find((d) => d.model === model);
        const price = cost?.inputCostPerToken ? { input: cost.inputCostPerToken, output: cost.outputCostPerToken ?? 0 } : null;
        routes.push({ provider: id, alias, model, local: false, http: { baseUrl: it.baseUrl.replace("{accountId}", kept!.accountId ?? ""), key, wire: wireModel(model), plan, price } });
      }
    }
    for (const [id, it] of Object.entries(state.custom)) {
      const kept = state.keys[id];
      const key = kept ? store.open(id, kept.sealed) : null;
      const connected = on(id) && (!kept || key !== null);
      const aliases = Object.entries(it.models).map(([alias, model]) => ({ alias, model }));
      providers.push({ ...base, id, label: it.label, custom: true, baseUrl: it.baseUrl, connected, plan: "free", plans: ["free"], trains: it.trains, aliases });
      if (connected) for (const { alias, model } of aliases) routes.push({ provider: id, alias, model, local: false, http: { baseUrl: it.baseUrl, key, wire: model, plan: "free", price: null } });
    }

    // One provider is one row: with a key of its own here, or running here, it's asked from here.
    for (const it of server()?.agents()?.agents ?? []) {
      const at = providers.findIndex((p) => p.id === it.id);
      if (state.hidden.includes(it.id) || providers[at]?.connected) continue;
      const aliases = it.aliases.filter(({ alias }) => JOBS.some((job) => job.alias === alias));
      if (aliases.length === 0) continue;
      const connected = on(it.id);
      const info: ProviderInfo = { ...base, id: it.id, label: it.label, connected, plan: it.plan, trains: it.trains, aliases, onServer: true };
      if (at < 0) providers.push(info);
      else providers[at] = info;
      if (connected) for (const job of aliases) routes.push({ provider: it.id, ...job, local: false, onServer: true, http: null });
    }

    const order = Object.fromEntries(JOBS.map(({ alias }) => [alias, state.order[alias] ?? FIRST.filter((id) => providers.some((p) => p.id === id))]));
    const label = new Map([...(server()?.agents()?.agents ?? []).map((it) => [it.id, it.label] as const), ...CLOUD.map((it) => [it.id, it.label] as const), [CLAUDE_CODE, "Claude Code"] as const, ...plans.map((it) => [it.id, it.label] as const), ...apps.map((it) => [it.id, it.label] as const)]);
    return {
      list: { providers, hidden: state.hidden.map((id) => ({ id, label: label.get(id) ?? id })), order },
      routes: Object.fromEntries(
        JOBS.map(({ alias }) => {
          const tried = tryOrder(providers.filter((p) => p.connected), alias, order[alias] ?? []);
          return [alias, tried.flatMap((p) => routes.filter((r) => r.provider === p.id && r.alias === alias))];
        }),
      ),
    };
  };

  const rebuild = async () => (view = build(await store.read()));

  /** Looks for what's on this computer again, if it has been a while. */
  const refresh = async (now = false) => {
    const stale = now || Date.now() - appsAt > APPS_STALE_MS;
    const parts = [
      now ? claudeCode.look() : claudeCode.refresh(),
      ...plans.map(({ plan }) => (now ? plan.look() : plan.refresh())),
      stale &&
        look(fetchFn).then((found) => {
          apps = found;
          appsAt = Date.now();
        }),
    ];
    // As the app opens, whoever is ready can answer without waiting for the slowest.
    await Promise.all(looking ? parts.map(async (part) => (await part, void (await rebuild()))) : parts);
    await rebuild();
  };

  const change = async (edit: (state: ModelState) => void) => {
    await store.change(edit);
    await rebuild();
    return view.list;
  };

  const askHttp = (http: NonNullable<Route["http"]>, route: Route, messages: Parameters<Gateway["stream"]>[1], signal: AbortSignal, options?: StreamOptions): Promise<GatewayStream> =>
    withAnyTools(messages, options?.tools, (messages, tools) => askOnce(http, route, messages, signal, { ...options, tools }));
  const askOnce = async (http: NonNullable<Route["http"]>, route: Route, messages: Parameters<Gateway["stream"]>[1], signal: AbortSignal, options: Omit<StreamOptions, "tools"> & { tools: StreamOptions["tools"] | undefined }): Promise<GatewayStream> => {
    let response: Response;
    try {
      response = await fetchFn(`${http.baseUrl}/chat/completions`, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json", ...(http.key && { authorization: `Bearer ${http.key}` }) },
        signal,
        body: JSON.stringify({
          model: http.wire,
          messages: wireMessages(messages),
          stream: true,
          stream_options: { include_usage: true },
          // A free plan counts the room asked for against its limit, so only a paid one gets a ceiling on what a reply can cost.
          ...(http.plan === "paid" && { max_tokens: MAX_REPLY_TOKENS }),
          ...(route.provider === "ollama" && options.thinking === false && { reasoning_effort: "none" }),
          ...(options.tools?.length && { tools: options.tools.map((tool) => ({ type: "function", function: tool })) }),
        }),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new GatewayError("unreachable");
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw new GatewayError("gateway_error", response.status);
    }
    const { price } = http;
    // Free, unless it's an address the person added: nobody knows what that costs.
    const free = http.plan === "free" && !view.list.providers.find((it) => it.id === route.provider)?.custom;
    async function* chunks(body: ReadableStream<Uint8Array>): AsyncGenerator<GatewayChunk> {
      for await (const chunk of readStream(body)) {
        if ("usage" in chunk && chunk.usage.costUsd === null && price) {
          yield { usage: { ...chunk.usage, costUsd: (chunk.usage.inputTokens ?? 0) * price.input + (chunk.usage.outputTokens ?? 0) * price.output } };
        } else if ("usage" in chunk && chunk.usage.costUsd === null && free) yield { usage: { ...chunk.usage, estimatedUsd: 0 } };
        else yield chunk;
      }
    }
    return { model: route.model, provider: route.provider, routing: "primary", chunks: chunks(response.body) };
  };

  /** An address the person added, or their server, may be on their own network, so it's worth asking with no internet. */
  const isCustom = (route: Route) => view.list.providers.some((it) => it.id === route.provider && it.custom);
  const needsInternet = (route: Route) => !route.local && !isCustom(route) && !route.onServer;

  /** Who can answer right now. With no internet, that's what runs here: for the job asked for, or failing that, any job. */
  const inReach = async (routes: Route[], leftOut: Set<string>, options?: StreamOptions): Promise<Route[]> => {
    const away = routes.filter(needsInternet);
    if (away.length === 0) return routes;
    const hosts = away.flatMap((it) => (it.http ? new URL(it.http.baseUrl).hostname : (PLAN_HOSTS[it.provider] ?? [])));
    if (await online([...new Set(hosts)])) return routes;
    const near = routes.filter((it) => !needsInternet(it));
    // A model here may never have been offered for "strongest", but it beats no answer. One the budgets left out of this job stays out.
    const here = near.length > 0 || options?.localOnly ? near : (view.routes.general ?? []).filter((it) => it.local && !leftOut.has(it.provider));
    // What's on this computer first: an address on a network that's gone takes its time to fail.
    return here.sort((a, b) => Number(b.local) - Number(a.local));
  };

  const gateway: Gateway = {
    looking: () => looking,
    aliases(): AliasInfo[] {
      // Asked on every page: a model server started since shows within the minute.
      // The first look is already on its way.
      if (!looking) void refresh().catch(() => undefined);
      return JOBS.flatMap(({ alias, description }) => {
        const routes = view.routes[alias] ?? [];
        const [first] = routes;
        const local = routes.find((it) => it.local)?.model;
        return first ? [{ alias, description, model: first.model, fallback: routes.at(-1)!.model, ...(local ? { local } : {}) }] : [];
      });
    },

    async stream(alias, messages, signal, options) {
      const able = (view.routes[alias] ?? []).filter((it) => !options?.localOnly || it.local);
      const asked = options?.agents?.flatMap((id) => able.filter((it) => it.provider === id)) ?? able;
      const routes = await inReach(asked, new Set(able.filter((it) => !asked.includes(it)).map((it) => it.provider)), options);
      let failure = new GatewayError(asked.length > 0 && routes.length === 0 ? "offline" : "gateway_error");
      const helps = helper.ready() ? options?.helper : undefined;
      if (helps === "first") {
        try {
          // With someone else to ask, it doesn't get to use up the job's time starting.
          return await helper.stream(messages, signal, routes.length > 0 ? HELPER_START_MS : undefined);
        } catch (err) {
          if (signal.aborted) throw err;
        }
      }
      for (const route of routes) {
        try {
          const there = route.onServer ? server() : null;
          const opened = there ? await askServer(there, route.provider, alias, messages, signal, options) : route.http ? await askHttp(route.http, route, messages, signal, options) : await withWrittenTools(messages, options?.tools, (words) => (planBy(route.provider) ?? claudeCode).stream(alias, words, signal, { quick: options?.thinking === false, mayPay: options?.pastPlan?.includes(route.provider) ?? false }));
          return route === asked[0] ? opened : { ...opened, routing: "fallback" };
        } catch (err) {
          if (signal.aborted || !(err instanceof GatewayError)) throw err;
          failure = err;
        }
      }
      if (helps === "last") return { ...(await helper.stream(messages, signal)), routing: "fallback" };
      throw failure;
    },

    // Nothing counted here: a plan and a key have their own limits, and what runs here is free.
    spend: async () => null,
    untracked: true,
    reachable: async () => Object.values(view.routes).some((it) => it.length > 0),
  };

  const verify = async (it: CloudProvider, key: string, accountId?: string) => {
    let response: Response;
    try {
      response = await fetchFn(it.verifyUrl.replace("{accountId}", accountId ?? ""), {
        redirect: "error",
        headers: it.verifyAuth === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(VERIFY_MS),
      });
    } catch {
      throw new ProviderError("provider_unreachable");
    }
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401 || response.status === 403) throw new ProviderError("key_rejected");
    if (!response.ok) throw new ProviderError("provider_unreachable");
  };

  const known = (id: string) => {
    if (!view.list.providers.some((p) => p.id === id)) throw new ProviderError("not_found");
  };
  const onServer = (id: string) => view.list.providers.some((it) => it.id === id && it.onServer);
  const keep = (id: string, key: string) => {
    if (!store.canKeepKeys) throw new ProviderError("unavailable");
    if (!KEY_SHAPE.test(key)) throw new ProviderError("invalid");
    return store.seal(id, key);
  };
  const without = (ids: string[], id: string) => ids.filter((it) => it !== id);
  const pending = new Map<string, { verifier: string; expires: number }>();

  const connect: Providers["connect"] = async (id, { apiKey, accountId }) => {
    known(id);
    const cloud = CLOUD.find((it) => it.id === id);
    const custom = view.list.providers.find((p) => p.id === id)?.custom;
    if (!cloud && !custom) throw new ProviderError("invalid");
    if (cloud?.needsAccountId && !accountId) throw new ProviderError("invalid");
    const sealed = keep(id, apiKey);
    if (cloud) await verify(cloud, apiKey, accountId);
    return change((state) => {
      state.keys[id] = { sealed, ...(accountId && { accountId }) };
      state.off = without(state.off, id);
    });
  };

  const providers: Providers = {
    list: async () => {
      await refresh();
      return view.list;
    },
    connect,
    async edit(id, { label, plan, models }) {
      known(id);
      const cloud = CLOUD.find((it) => it.id === id);
      if (id === CLAUDE_CODE || onServer(id) || planBy(id) || (plan && !cloud?.plans[plan])) throw new ProviderError("invalid");
      if (Object.keys(models ?? {}).some((alias) => !JOBS.some((it) => it.alias === alias))) throw new ProviderError("invalid");
      return change((state) => {
        const custom = state.custom[id];
        if (custom) {
          if (label) custom.label = label;
          for (const [alias, model] of Object.entries(models ?? {})) model === null ? delete custom.models[alias] : (custom.models[alias] = model);
          return;
        }
        const mine = (state.changes[id] ??= {});
        if (label) mine.label = label;
        // Another plan runs other models, so choices made for the last one go with it.
        if (plan && plan !== mine.plan) Object.assign(mine, { plan, models: undefined });
        if (models) mine.models = { ...mine.models, ...models };
      });
    },
    async remove(id) {
      known(id);
      await planBy(id)?.signOut();
      return change((state) => {
        delete state.keys[id];
        if (state.custom[id]) delete state.custom[id];
        else state.hidden = [...without(state.hidden, id), id];
      });
    },
    async disconnect(id) {
      known(id);
      const signedIn = planBy(id);
      if (signedIn) {
        await signedIn.signOut();
        await rebuild();
        return view.list;
      }
      const there = onServer(id);
      return change((state) => {
        delete state.keys[id];
        // What's on this computer, or on the server, has no key here to take out, so it's remembered as off.
        if (there || !CLOUD.some((it) => it.id === id)) state.off = [...without(state.off, id), id];
      });
    },
    restore: async (id) =>
      change((state) => {
        state.hidden = id === undefined ? [] : without(state.hidden, id);
        if (id === undefined) state.changes = {};
        else state.off = without(state.off, id);
      }),
    async add({ label, baseUrl, apiKey, trains, allowLocal, models }) {
      const url = new URL(baseUrl);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new ProviderError("invalid");
      // Without the switch for a home network, only an encrypted address.
      if (url.protocol === "http:" && !allowLocal) throw new ProviderError("local_address");
      if (Object.keys(models).some((alias) => !JOBS.some((it) => it.alias === alias))) throw new ProviderError("invalid");
      if (Object.keys((await store.read()).custom).length >= MAX_CUSTOM) throw new ProviderError("invalid");
      const id = `c-${randomBytes(4).toString("hex")}`;
      const sealed = apiKey ? keep(id, apiKey) : null;
      return change((state) => {
        state.custom[id] = { label, baseUrl: url.href.replace(/\/$/, ""), trains, models };
        if (sealed) state.keys[id] = { sealed };
      });
    },
    async reorder(alias, ids) {
      if (!JOBS.some((it) => it.alias === alias) || new Set(ids).size !== ids.length) throw new ProviderError("invalid");
      for (const id of ids) known(id);
      return change((state) => void (state.order[alias] = ids));
    },
    // What runs here is added by itself, so there's nothing left to offer.
    scan: async () => {
      await refresh(true);
      return { found: [] };
    },
    async startSignIn(callbackUrl) {
      if (!store.canKeepKeys) throw new ProviderError("unavailable");
      const now = Date.now();
      for (const [state, it] of pending) if (it.expires < now) pending.delete(state);
      const verifier = randomBytes(32).toString("base64url");
      const state = randomBytes(16).toString("hex");
      pending.set(state, { verifier, expires: now + SIGN_IN_MS });
      const back = new URL(callbackUrl);
      back.searchParams.set("state", state);
      const url = new URL("https://openrouter.ai/auth");
      url.searchParams.set("callback_url", back.href);
      url.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
      url.searchParams.set("code_challenge_method", "S256");
      url.searchParams.set("key_label", "Warpcore");
      return url.href;
    },
    async finishSignIn(state, code) {
      const it = pending.get(state);
      pending.delete(state);
      if (!it || it.expires < Date.now()) throw new ProviderError("invalid");
      let response: Response;
      try {
        response = await fetchFn("https://openrouter.ai/api/v1/auth/keys", {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code, code_verifier: it.verifier, code_challenge_method: "S256" }),
          signal: AbortSignal.timeout(VERIFY_MS),
        });
      } catch {
        throw new ProviderError("provider_unreachable");
      }
      const key = response.ok ? ((await response.json().catch(() => null)) as { key?: unknown } | null)?.key : null;
      if (typeof key !== "string") throw new ProviderError(response.ok ? "provider_unreachable" : "key_rejected");
      return connect("openrouter", { apiKey: key });
    },
    hostedByAlias: async () => Object.fromEntries(Object.entries(view.routes).map(([alias, routes]) => [alias, routes.slice(1).map((it) => it.model)])),
  };

  const openRouterLeft = async (free: boolean): Promise<Reading> => {
    const kept = (await store.read()).keys.openrouter;
    const key = kept ? store.open("openrouter", kept.sealed) : null;
    if (!key) throw new Error("no key");
    const response = await fetchFn("https://openrouter.ai/api/v1/key", { redirect: "error", headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(VERIFY_MS) });
    if (!response.ok) throw new Error("refused");
    return fromOpenRouter(await response.json(), free);
  };

  /** What the server last said is left on one of its own. */
  const leftThere = ({ left, limits, extra, credits }: ServerAgent): Reading => {
    if (left === "known" || left === "stale") return { left: "known", limits, extra, credits };
    return { left: left === "signed-out" ? "unavailable" : left };
  };

  /** Everyone who can answer here, and how to ask what's left. */
  const agents = async (): Promise<Agent[]> => {
    await refresh();
    const signedOut = (id: string, name: string): Agent => ({ id, name, kind: "plan", cost: "estimate", usageUrl: USAGE_PAGES[id] ?? null, connected: false, read: null });
    const listed = view.list.providers.map((it): Agent => {
      const app = apps.some((a) => a.id === it.id);
      const signedIn = planBy(it.id);
      const plan = it.id === CLAUDE_CODE || signedIn !== undefined;
      const there = it.onServer ? server()?.agents()?.agents?.find((a) => a.id === it.id) : undefined;
      if (there) return { id: it.id, name: it.label, kind: "key", cost: it.id === OPENROUTER ? "charged" : "estimate", usageUrl: there.usageUrl, connected: it.connected, read: async () => leftThere(there) };
      const read = it.id === CLAUDE_CODE ? claudeCode.left : signedIn ? signedIn.left : it.id === "openrouter" ? () => openRouterLeft(it.plan === "free") : null;
      return { id: it.id, name: it.label, kind: app ? "local" : plan ? "plan" : "key", cost: it.id === "openrouter" ? "charged" : "estimate", usageUrl: USAGE_PAGES[it.id] ?? (it.keysUrl || null), connected: it.connected, read };
    });
    return [...listed, ...[signedOut(CLAUDE_CODE, "Claude Code"), ...plans.map((it) => signedOut(it.id, it.label))].filter((it) => !listed.some((l) => l.id === it.id))];
  };

  /** Asking to sign in also takes back an earlier "not this one". */
  const wanted = (id: string) =>
    change((state) => {
      state.off = without(state.off, id);
      state.hidden = without(state.hidden, id);
    });

  const status = async (): Promise<ThisComputer> => {
    const state = await store.read();
    const claude = claudeCode.status();
    const off = claude.state === "ready" && (state.off.includes(CLAUDE_CODE) || state.hidden.includes(CLAUDE_CODE));
    const planNow = (id: string, plan: ChatGpt | CopilotPlan | GrokPlan) => {
      const it = plan.status();
      return { ...it, state: it.state === "ready" && (state.off.includes(id) || state.hidden.includes(id)) ? ("off" as const) : it.state };
    };
    return {
      chatGpt: planNow(CHATGPT, chatGpt),
      copilot: planNow(COPILOT, copilot),
      grok: planNow(GROK, grok),
      claudeCode: { ...claude, state: off ? "off" : claude.state },
      apps: apps.map((it) => ({ id: it.id, state: it.state, models: it.models.length })),
      helper: helper.status(),
      answers: Object.values(view.routes).some((it) => it.length > 0),
      canKeepKeys: store.canKeepKeys,
    };
  };

  return {
    gateway,
    providers,
    agents,
    /** Who can be asked now. */
    asked: () => view.list.providers.filter((it) => it.connected).map((it) => ({ id: it.id, name: it.label })),
    /** Whether an agent has a model for a job. */
    can: (id: string, alias: string) => (view.routes[alias] ?? []).some((it) => it.provider === id),
    /** The Claude Code that tasks run on: its file while it's signed in and in use here, or null. */
    claudeProgram: () => (view.list.providers.some((it) => it.id === CLAUDE_CODE && it.connected) ? claudeCode.program() : null),
    /** Codex, for work in a repo, while ChatGPT is signed in and in use here. */
    codexProgram: async () => (view.list.providers.some((it) => it.id === CHATGPT && it.connected) ? chatGpt.forWork() : null),
    /** Grok Build and Copilot, for work in a repo, while they're signed in and in use here. */
    grokProgram: async () => (view.list.providers.some((it) => it.id === GROK && it.connected) ? grok.forWork() : null),
    copilotProgram: async () => (view.list.providers.some((it) => it.id === COPILOT && it.connected) ? copilot.forWork() : null),
    /** The same Codex, for OpenRouter's models. It needs no ChatGPT sign-in. */
    codex: chatGpt.worker,
    /** A provider with a key, as work in a repo asks it. One that may train on what it reads never sees a repo. */
    keyRoute(id: string, alias: string): KeyRoute | null {
      const it = view.routes[alias]?.find((route) => route.provider === id);
      if (!it?.http?.key || view.list.providers.find((p) => p.id === id)?.trains !== false) return null;
      const { baseUrl, key, wire, price } = it.http;
      return { provider: id, baseUrl, key, model: it.model, wire, price };
    },
    trains: (id: string) => view.list.providers.some((it) => it.id === id && it.trains),
    /** Who answers for a job, in the person's order. */
    order: (alias: string) => [...new Set((view.routes[alias] ?? []).map((it) => it.provider))],
    thisComputer: {
      status: async () => {
        await refresh();
        return status();
      },
      look: async () => {
        await refresh(true);
        return status();
      },
      signIn: async () => {
        await wanted(CLAUDE_CODE);
        await claudeCode.signIn();
        return status();
      },
      chatGpt: async () => {
        await wanted(CHATGPT);
        chatGpt.signIn();
        return status();
      },
      copilot: async () => {
        await wanted(COPILOT);
        copilot.signIn();
        return status();
      },
      grok: async () => {
        await wanted(GROK);
        grok.signIn();
        return status();
      },
      install: async () => {
        await claudeCode.install();
        return status();
      },
      /** Tries the helper's download again now, instead of at its next turn. */
      helper: async (on?: boolean) => {
        if (on === undefined) helper.get();
        else await helper.turn(on);
        return status();
      },
      /** OpenRouter's sign-in page, for the person's own browser. */
      openRouter: () => providers.startSignIn(signedInUrl),
    },
    start: async () => {
      void helper.start();
      try {
        await refresh(true);
      } finally {
        looking = false;
      }
    },
    stop: () => {
      claudeCode.stop();
      for (const { plan } of plans) plan.stop();
      helper.stop();
    },
  };
}
export type LocalModels = ReturnType<typeof createLocalModels>;
