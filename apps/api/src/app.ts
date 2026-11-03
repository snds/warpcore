import { Hono } from "hono";
import type { HealthResponse, MeResponse } from "@warpcore/contracts";
import { requireAccess, devIdentity, type AccessVariables, type AccessVerifier } from "./access";

export const VERSION = "0.0.0";

export function createApp(auth: { verify: AccessVerifier } | { devNoAuth: true }) {
  const app = new Hono<{ Variables: AccessVariables }>().basePath("/api");

  // Liveness stays open so the container's health check works without a token.
  // It reports nothing about the caller or the data.
  app.get("/health", (c) => c.json<HealthResponse>({ status: "ok", service: "warpcore-api", version: VERSION }));

  // Everything registered after this line requires a verified viewer.
  app.use("*", "verify" in auth ? requireAccess(auth.verify) : devIdentity());

  app.get("/me", (c) => c.json<MeResponse>({ identity: c.get("identity") }));

  app.notFound((c) => c.json({ error: { code: "not_found", message: "No such route." } }, 404));
  app.onError((_err, c) => c.json({ error: { code: "internal", message: "Something went wrong on the server." } }, 500));

  return app;
}
