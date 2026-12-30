import { Hono, type Context } from "hono";
import { z } from "zod";
import { CreateDocRequest, LibraryQuery, NewDocRequest, PagesQuery, UpdateDocRequest, type ApiError } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { DocStore } from "./store";

const Id = z.string().uuid();

const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "That isn't here any more." } }, 404);
const invalid = (c: Context) => c.json<ApiError>({ error: { code: "invalid_request", message: "That needs a title of up to 200 characters." } }, 400);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

/** Everything but the content, which moves over the sync connection. */
export function docRoutes(docs: DocStore, onDeleted: (docId: string) => void = () => {}) {
  const app = new Hono<{ Variables: AccessVariables }>();

  app.get("/docs", async (c) => {
    const query = LibraryQuery.safeParse(c.req.query());
    if (!query.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "A search needs words, up to 200 characters." } }, 400);
    return c.json({ items: await docs.library(c.get("identity").sub, query.data) });
  });

  // New doc: straight into the editor, in a chat when it was opened from one, else on its own.
  app.post("/docs", async (c) => {
    const body = NewDocRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c);
    const { sessionId, title, kind } = body.data;
    const owner = c.get("identity").sub;
    const doc = sessionId ? await docs.create(owner, sessionId, title, kind) : await docs.createLoose(owner, title, kind);
    return doc ? c.json({ doc }, 201) : notFound(c);
  });

  // G6: the pages chats made, for the Library.
  app.get("/pages", async (c) => {
    const query = PagesQuery.safeParse(c.req.query());
    if (!query.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "That isn't a time." } }, 400);
    return c.json(await docs.pages(c.get("identity").sub, query.data));
  });

  // What a project's chats made, for its Threads tab. Another viewer's project answers as an empty one does.
  app.get("/projects/:id/made", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    return c.json({ items: await docs.made(c.get("identity").sub, id.data) });
  });

  // One doc, so a doc has one address that works on its own: shared, bookmarked, on another device (Warpcore 13).
  app.get("/docs/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const doc = await docs.get(c.get("identity").sub, id.data);
    return doc ? c.json({ doc }) : notFound(c);
  });

  // What it said after each sitting, for the doc's Changes tab (SCR-doc, "See what changed").
  app.get("/docs/:id/changes", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const changes = await docs.changes(c.get("identity").sub, id.data);
    return changes ? c.json({ changes }) : notFound(c);
  });

  app.get("/sessions/:sessionId/docs", async (c) => {
    const id = Id.safeParse(c.req.param("sessionId"));
    if (!id.success) return notFound(c);
    const list = await docs.list(c.get("identity").sub, id.data);
    return list ? c.json({ docs: list }) : notFound(c);
  });

  app.post("/sessions/:sessionId/docs", async (c) => {
    const id = Id.safeParse(c.req.param("sessionId"));
    if (!id.success) return notFound(c);
    const body = CreateDocRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c);
    const doc = await docs.create(c.get("identity").sub, id.data, body.data.title, body.data.kind);
    return doc ? c.json({ doc }, 201) : notFound(c);
  });

  app.patch("/docs/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = UpdateDocRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c);
    const doc = await docs.update(c.get("identity").sub, id.data, body.data);
    if (doc === "work_side") return c.json<ApiError>({ error: { code: "conflict", message: "A work doc stays with work chats." } }, 409);
    return doc ? c.json({ doc }) : notFound(c);
  });

  app.delete("/docs/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    // `?if=empty`: leaving a new doc nobody wrote in. One with words in it stays, and that's no failure.
    if (c.req.query("if") === "empty") {
      if (await docs.removeIfEmpty(c.get("identity").sub, id.data)) onDeleted(id.data);
      return c.body(null, 204);
    }
    if (!(await docs.remove(c.get("identity").sub, id.data))) return notFound(c);
    onDeleted(id.data);
    return c.body(null, 204);
  });

  return app;
}
