import type { ApiError, Identity, ThisComputer } from "@warpcore/contracts";
import { Hono } from "hono";
import type { AccessVariables } from "../../access";
import type { LocalModels } from "./models";

/**
 * What can answer chats from this computer, for setup and Settings. Only the desktop app's own server has these, behind
 * its door, so whoever asks is the person at this computer.
 */
export function thisComputerRoutes(models: LocalModels["thisComputer"], isOwner: (identity: Identity) => boolean) {
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => (isOwner(c.get("identity")) ? next() : c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can see this." } }, 403)))
    .get("/", async (c) => c.json<ThisComputer>(await models.status()))
    .post("/look", async (c) => c.json<ThisComputer>(await models.look()))
    .post("/claude-code/sign-in", async (c) => c.json<ThisComputer>(await models.signIn()))
    .post("/claude-code/install", async (c) => c.json<ThisComputer>(await models.install()))
    .post("/chatgpt/sign-in", async (c) => c.json<ThisComputer>(await models.chatGpt()))
    .post("/openrouter/sign-in", async (c) => {
      try {
        return c.json({ url: await models.openRouter() });
      } catch {
        return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "This computer has no key store, so Warpcore can't keep a sign-in." } }, 503);
      }
    });
}
