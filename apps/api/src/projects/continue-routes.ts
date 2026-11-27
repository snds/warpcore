import { Hono } from "hono";
import { z } from "zod";
import { type ApiError, ContinueRequest, type ContinueResponse, type ProjectChatResponse, type SuggestionsResponse } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { Continue } from "./continue";
import { toProject } from "./store";

const Id = z.string().uuid();

/** T1.6 (B.3): suggestions for a conversation, Keep here, Continue in project, and Undo. All the viewer's own. */
export function continueRoutes(service: Continue) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = { error: { code: "not_found", message: "No such conversation." } } satisfies ApiError;

  app.get("/sessions/:id/suggestions", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const rows = id.success ? await service.suggestions(c.get("identity").sub, id.data) : null;
    if (!rows) return c.json(notFound, 404);
    return c.json<SuggestionsResponse>({ suggestions: rows.map((r) => ({ project: toProject(r.project), score: r.score, why: r.why })) });
  });

  app.post("/sessions/:id/suggestions/:projectId/keep", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const projectId = Id.safeParse(c.req.param("projectId"));
    if (!id.success || !projectId.success || !(await service.keep(c.get("identity").sub, id.data, projectId.data))) return c.json(notFound, 404);
    return c.body(null, 204);
  });

  app.post("/sessions/:id/continue", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const body = ContinueRequest.safeParse(await c.req.json().catch(() => null));
    if (!id.success) return c.json(notFound, 404);
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say which project." } }, 400);
    const moved = await service.move(c.get("identity").sub, id.data, body.data.projectId);
    if (!moved) return c.json<ApiError>({ error: { code: "conflict", message: "This conversation can't go to that project." } }, 409);
    return c.json<ContinueResponse>({ chatId: moved.chatId, messageId: moved.messageId, projectId: moved.projectId, undoUntil: moved.undoUntil.toISOString() });
  });

  app.post("/sessions/:id/continue/undo", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const result = id.success ? await service.undo(c.get("identity").sub, id.data) : null;
    if (!result) return c.json(notFound, 404);
    if (result === "too_late") return c.json<ApiError>({ error: { code: "conflict", message: "It's too late to undo. Restore it from the archive instead." } }, 409);
    return c.body(null, 204);
  });

  // A project's own chat, to start talking in it from its page. Made the first time; the same one after.
  app.post("/projects/:id/chat", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const chatId = id.success ? await service.openChat(c.get("identity").sub, id.data) : null;
    if (!chatId) return c.json<ApiError>({ error: { code: "not_found", message: "No such project." } }, 404);
    return c.json<ProjectChatResponse>({ chatId });
  });

  return app;
}
