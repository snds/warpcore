import { Hono, type Context } from "hono";
import { ConnectProviderRequest, SpendCaps, type AliasesResponse, type ApiError, type HealthResponse, type MeResponse, type ProvidersResponse } from "@warpcore/contracts";
import { requireAccess, devIdentity, type AccessVariables, type AccessVerifier } from "./access";
import { docRoutes } from "./docs/routes";
import type { DocStore } from "./docs/store";
import type { Gateway } from "./gateway";
import { ProviderError, type Providers } from "./providers";
import { createReplies } from "./sessions/replies";
import { SpendCapsError, type SpendCapsClient } from "./spend-caps";
import { sessionRoutes } from "./sessions/routes";
import { sourceRoutes } from "./sources/routes";
import type { SourceStore } from "./sources/store";
import type { SessionStore } from "./sessions/store";
import { monitorRoutes } from "./monitor/routes";
import type { Ledger } from "./monitor/ledger";
import type { Pauser } from "./monitor/pause";
import type { Monitor } from "./monitor/service";
import type { WeeklyStore } from "./monitor/weekly";
import { taskRoutes } from "./tasks/routes";
import type { TaskRunner } from "./tasks/runner";
import type { TaskStore } from "./tasks/store";
import type { WorkspaceContext } from "./workspace/context";
import { updateRoutes } from "./updates/routes";
import type { Updates } from "./updates/service";
import type { Identity } from "@warpcore/contracts";

export const VERSION = "0.0.0";

const PROVIDER_FAILURE: Record<ProviderError["code"], { status: 400 | 404 | 422 | 502 | 503; code: ApiError["error"]["code"]; message: string }> = {
  key_rejected: { status: 422, code: "key_rejected", message: "The provider refused that key. Check it and try again." },
  provider_unreachable: { status: 502, code: "provider_unreachable", message: "The provider couldn't be reached, so the key hasn't been checked or saved. Try again." },
  not_found: { status: 404, code: "not_found", message: "No such provider." },
  invalid: { status: 400, code: "invalid_request", message: "That doesn't look like an API key." },
  unavailable: { status: 503, code: "gateway_unavailable", message: "Providers can't be changed right now. Try again in a moment." },
};

export function createApp(
  auth: { verify: AccessVerifier } | { devNoAuth: true },
  store: SessionStore,
  gateway: Gateway | null = null,
  providers: Providers | null = null,
  docs: DocStore | null = null,
  onDocDeleted?: (docId: string) => void,
  sources: SourceStore | null = null,
  tasks: { store: TaskStore; runner: TaskRunner; workspace?: WorkspaceContext | null } | null = null,
  monitor: { service: Monitor; ledger: Ledger; pauser?: Pauser; appUrl?: string; workLedger?: Ledger | null; weekly?: WeeklyStore | null } | null = null,
  caps: SpendCapsClient | null = null,
  /** D12: the server's own updates, for its owners. */
  updates: { service: Updates; isOwner: (identity: Identity) => boolean } | null = null,
) {
  const app = new Hono<{ Variables: AccessVariables }>().basePath("/api");

  // Liveness stays open so the container's health check works without a token.
  // It reports nothing about the caller or the data.
  app.get("/health", (c) => c.json<HealthResponse>({ status: "ok", service: "warpcore-api", version: VERSION }));

  // Everything registered after this line requires a verified viewer.
  app.use("*", "verify" in auth ? requireAccess(auth.verify) : devIdentity());

  app.get("/me", (c) => c.json<MeResponse>({ identity: c.get("identity") }));
  // Before the sessions routes, which would otherwise answer `/sessions/:id/docs` as not found.
  if (docs) app.route("/", docRoutes(docs, onDocDeleted));
  // Before the sessions routes too, for `/sessions/:id/tasks`.
  if (tasks) app.route("/", taskRoutes(tasks.store, tasks.runner, caps ? async () => (await caps.get().catch(() => null))?.taskUsd ?? null : undefined, tasks.workspace ?? null));
  app.route("/sessions", sessionRoutes(store, createReplies(store, gateway)));
  if (sources) app.route("/sources", sourceRoutes(sources));
  if (updates) app.route("/updates", updateRoutes(updates.service, updates.isOwner));
  if (monitor) app.route("/monitor", monitorRoutes(monitor.service, monitor.ledger, monitor.pauser ?? null, monitor.appUrl ?? "", { workLedger: monitor.workLedger ?? null, weekly: monitor.weekly ?? null }));

  app.get("/aliases", async (c) => {
    const hosted = (await providers?.hostedByAlias()) ?? {};
    return c.json<AliasesResponse>({ aliases: (gateway?.aliases() ?? []).map((a) => (hosted[a.alias]?.length ? { ...a, hosted: hosted[a.alias] } : a)) });
  });

  const providerFailure = (c: Context, err: unknown) => {
    if (!(err instanceof ProviderError)) throw err;
    const { status, code, message } = PROVIDER_FAILURE[err.code];
    return c.json<ApiError>({ error: { code, message } }, status);
  };
  const notSetUp = (c: Context) => c.json<ApiError>({ error: { code: "gateway_unavailable", message: PROVIDER_FAILURE.unavailable.message } }, 503);

  app.get("/providers", async (c) => {
    if (!providers) return notSetUp(c);
    try {
      return c.json<ProvidersResponse>({ providers: await providers.list() });
    } catch (err) {
      return providerFailure(c, err);
    }
  });

  app.put("/providers/:id", async (c) => {
    if (!providers) return notSetUp(c);
    const body = ConnectProviderRequest.safeParse(await c.req.json().catch(() => null));
    // Zod's message can quote the value, which here is a key.
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: PROVIDER_FAILURE.invalid.message } }, 400);
    try {
      return c.json<ProvidersResponse>({ providers: await providers.connect(c.req.param("id"), body.data.apiKey) });
    } catch (err) {
      return providerFailure(c, err);
    }
  });

  app.delete("/providers/:id", async (c) => {
    if (!providers) return notSetUp(c);
    try {
      return c.json<ProvidersResponse>({ providers: await providers.remove(c.req.param("id")) });
    } catch (err) {
      return providerFailure(c, err);
    }
  });

  app.get("/spend", async (c) => {
    const spend = (await gateway?.spend()) ?? null;
    if (spend) return c.json({ spend });
    return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "The model gateway can't say right now." } }, 503);
  });

  const capsUnavailable = (c: Context) =>
    c.json<ApiError>({ error: { code: "gateway_unavailable", message: "Caps can't be changed right now. Try again in a moment." } }, 503);

  app.get("/spend/caps", async (c) => {
    if (!caps) return capsUnavailable(c);
    try {
      return c.json({ caps: await caps.get() });
    } catch (err) {
      if (err instanceof SpendCapsError) return capsUnavailable(c);
      throw err;
    }
  });

  app.put("/spend/caps", async (c) => {
    if (!caps) return capsUnavailable(c);
    const body = SpendCaps.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Daily $0–$50, per task $0–$10, in cents." } }, 400);
    try {
      return c.json({ caps: await caps.set(body.data) });
    } catch (err) {
      if (!(err instanceof SpendCapsError)) throw err;
      if (err.code === "invalid") return c.json<ApiError>({ error: { code: "invalid_request", message: "Daily $0–$50, per task $0–$10, in cents." } }, 400);
      return capsUnavailable(c);
    }
  });

  app.notFound((c) => c.json({ error: { code: "not_found", message: "No such route." } }, 404));
  app.onError((err, c) => {
    // Name and code only: a database error's message can quote the query's parameters, which are
    // people's messages.
    console.error(`request failed: ${err.name}${"code" in err ? ` (${String(err.code)})` : ""}`);
    return c.json({ error: { code: "internal", message: "Something went wrong on the server." } }, 500);
  });

  return app;
}
