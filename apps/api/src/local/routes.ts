import type { ApiError, Identity } from "@warpcore/contracts";
import { AddWorkspaceProjectsRequest, LinkGitHubRequest, type ThisComputer, type ToolsHere, type WorkspaceProjectsResponse } from "@warpcore/contracts/this-computer";
import { Hono } from "hono";
import type { AccessVariables } from "../access";
import type { Tools } from "./tools/tools";
import type { LocalModels } from "./models/models";
import type { WorkspaceProjects } from "./workspace-projects";

export type ThisComputerParts = { models: LocalModels["thisComputer"]; tools: Tools; projects: WorkspaceProjects };

/**
 * What can answer chats from this computer, and the tools on it, for setup and Settings. Only the desktop app's own server has these, behind
 * its door, so whoever asks is the person at this computer.
 */
export function thisComputerRoutes({ models, tools, projects }: ThisComputerParts, isOwner: (identity: Identity) => boolean) {
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => (isOwner(c.get("identity")) ? next() : c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can see this." } }, 403)))
    .get("/", async (c) => c.json<ThisComputer>(await models.status()))
    .post("/look", async (c) => c.json<ThisComputer>(await models.look()))
    .post("/claude-code/sign-in", async (c) => c.json<ThisComputer>(await models.signIn()))
    .post("/claude-code/install", async (c) => c.json<ThisComputer>(await models.install()))
    .post("/chatgpt/sign-in", async (c) => c.json<ThisComputer>(await models.chatGpt()))
    .post("/helper", async (c) => c.json<ThisComputer>(await models.helper()))
    .get("/tools", async (c) => c.json<ToolsHere>(await tools.status()))
    .post("/tools/look", async (c) => c.json<ToolsHere>(await tools.look()))
    .post("/tools/github/sign-in", async (c) => c.json<ToolsHere>(await tools.signIn()))
    .put("/tools/github", async (c) => {
      const change = LinkGitHubRequest.safeParse(await c.req.json().catch(() => null));
      if (!change.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say which repo or account." } }, 400);
      return c.json<ToolsHere>(await tools.link(change.data));
    })
    .get("/projects", async (c) => c.json<WorkspaceProjectsResponse>({ projects: await projects.list(c.get("identity").sub) }))
    .post("/projects", async (c) => {
      const body = AddWorkspaceProjectsRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say which projects to add." } }, 400);
      return c.json<WorkspaceProjectsResponse>({ projects: await projects.add(c.get("identity").sub, body.data.folders) });
    })
    .post("/openrouter/sign-in", async (c) => {
      try {
        return c.json({ url: await models.openRouter() });
      } catch {
        return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "This computer has no key store, so Warpcore can't keep a sign-in." } }, 503);
      }
    });
}
