import { Hono } from "hono";
import type { AliasesResponse, ApiError, HealthResponse, MeResponse } from "@warpcore/contracts";
import { requireAccess, devIdentity, type AccessVariables, type AccessVerifier } from "./access";
import type { Gateway } from "./gateway";
import { createReplies } from "./sessions/replies";
import { sessionRoutes } from "./sessions/routes";
import type { SessionStore } from "./sessions/store";

export const VERSION = "0.0.0";

export function createApp(auth: { verify: AccessVerifier } | { devNoAuth: true }, store: SessionStore, gateway: Gateway | null = null) {
  const app = new Hono<{ Variables: AccessVariables }>().basePath("/api");

  // Liveness stays open so the container's health check works without a token.
  // It reports nothing about the caller or the data.
  app.get("/health", (c) => c.json<HealthResponse>({ status: "ok", service: "warpcore-api", version: VERSION }));

  // Everything registered after this line requires a verified viewer.
  app.use("*", "verify" in auth ? requireAccess(auth.verify) : devIdentity());

  app.get("/me", (c) => c.json<MeResponse>({ identity: c.get("identity") }));
  app.route("/sessions", sessionRoutes(store, createReplies(store, gateway)));

  app.get("/aliases", (c) => c.json<AliasesResponse>({ aliases: gateway?.aliases() ?? [] }));

  app.get("/spend", async (c) => {
    const spend = (await gateway?.spend()) ?? null;
    if (spend) return c.json({ spend });
    return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "The model gateway can't say right now." } }, 503);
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
