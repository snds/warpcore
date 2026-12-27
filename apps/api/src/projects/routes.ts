import { Hono } from "hono";
import { z } from "zod";
import { type ApiError, type ContextMoveResponse, CreateProjectRequest, type ProjectContextResponse, type ProjectResponse, type ProjectsResponse, UpdateProjectRequest, WorkspaceFolder, type WorkspaceFoldersResponse } from "@warpcore/contracts";
import { type ContextFolders, createContextFolders } from "./context-folder";
import type { AccessVariables } from "../access";
import { type ProjectRow, type ProjectStore, toProject } from "./store";

const Id = z.string().uuid();

/** A person's projects (T1.3, D17). Every route is the viewer's own: someone else's project is "not found". */
export function projectRoutes(store: ProjectStore, onDocDeleted: (docId: string) => void = () => {}, contexts: ContextFolders = createContextFolders({ root: null, workspaceDir: null })) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = () => ({ error: { code: "not_found", message: "No such project." } }) satisfies ApiError;
  const invalid = (message: string) => ({ error: { code: "invalid_request", message } }) satisfies ApiError;

  // Until the person says where a project stands, its workspace README does.
  const shown = async (row: ProjectRow) => ({ ...toProject(row), ...(row.status === null ? { status: (await contexts.status(row)) ?? ("active" as const) } : {}) });

  app.get("/", async (c) => {
    const archived = c.req.query("archived") === "true";
    const rows = await store.list(c.get("identity").sub, { archived });
    return c.json<ProjectsResponse>({ projects: await Promise.all(rows.map(shown)) });
  });

  app.post("/", async (c) => {
    const body = CreateProjectRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json(invalid("A project needs a name of up to 120 characters."), 400);
    const made = await store.create(c.get("identity").sub, body.data.name, body.data.partition);
    if ("taken" in made) {
      const { taken } = made;
      const message = taken.archivedAt !== null
        ? `You already have an inactive project called ${taken.name}. Make it active from Inactive projects.`
        : `You already have a project called ${taken.name}.`;
      return c.json<ApiError>({ error: { code: "conflict", message } }, 409);
    }
    return c.json<ProjectResponse>({ project: await shown(made) }, 201);
  });

  // Before "/:id", which would read "context" as an id.
  app.get("/context/folders", async (c) => {
    return c.json<WorkspaceFoldersResponse>({ folders: await contexts.workspaceFolders(), workspace: contexts.hasWorkspace });
  });

  // Where its context lives, what's in it, and a workspace folder that looks like its own until it's answered.
  app.get("/:id/context", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const row = id.success ? await store.get(c.get("identity").sub, id.data) : null;
    if (!row) return c.json(notFound(), 404);
    return c.json<ProjectContextResponse>(await contexts.view(row));
  });

  // Into the workspace (decision 19): Warpcore's default folder copied into a workspace project folder, then the
  // project points there. Nothing in the workspace is overwritten; the default folder stays as it was.
  app.post("/:id/context/move", async (c) => {
    const sub = c.get("identity").sub;
    const id = Id.safeParse(c.req.param("id"));
    const row = id.success ? await store.get(sub, id.data) : null;
    if (!row) return c.json(notFound(), 404);
    const body = z.object({ path: WorkspaceFolder }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "A folder inside the workspace, like 07-projects/warpcore." } }, 400);
    if (row.contextKind !== "default") return c.json<ApiError>({ error: { code: "conflict", message: "Only Warpcore's default folder moves into the workspace." } }, 409);
    const moved = await contexts.copyInto(row, body.data.path);
    if (moved === "no_workspace") return c.json<ApiError>({ error: { code: "conflict", message: "Connect Synapse to move it into your workspace." } }, 409);
    await store.update(sub, row.id, { context: { kind: "workspace", path: body.data.path }, contextConfirmed: true });
    const next = await store.get(sub, row.id);
    return c.json<ContextMoveResponse>({ ...(await contexts.view(next!)), moved });
  });

  app.get("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const row = id.success ? await store.get(c.get("identity").sub, id.data) : null;
    return row ? c.json<ProjectResponse>({ project: await shown(row) }) : c.json(notFound(), 404);
  });

  app.patch("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json(notFound(), 404);
    const body = UpdateProjectRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json(invalid("Check the project's name, instructions and repos."), 400);
    const result = await store.update(c.get("identity").sub, id.data, body.data);
    if (result === "taken") return c.json<ApiError>({ error: { code: "conflict", message: "You already have a project with that name." } }, 409);
    if (result === "no_repo") return c.json(invalid("The default repo has to be one of the project's repos."), 400);
    if (result === "unsorted") return c.json<ApiError>({ error: { code: "conflict", message: "Unsorted keeps its name and can't be archived." } }, 409);
    return result ? c.json<ProjectResponse>({ project: await shown(result) }) : c.json(notFound(), 404);
  });

  // Delete removes it and everything specific to it, for good (TH.3). The web asks for its name first.
  app.delete("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const result = id.success ? await store.remove(c.get("identity").sub, id.data) : null;
    if (result === "unsorted") return c.json<ApiError>({ error: { code: "conflict", message: "Unsorted holds tasks from chats in no project, so it stays." } }, 409);
    if (result === "working") return c.json<ApiError>({ error: { code: "conflict", message: "A task in this project is still running. Stop it first." } }, 409);
    if (!result) return c.json(notFound(), 404);
    // An open doc's live room closes, as when one doc is deleted.
    result.deletedDocs.forEach(onDocDeleted);
    return c.body(null, 204);
  });

  return app;
}
