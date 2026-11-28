import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { type ApiError, type ImportPreview, ImportPlan, type ImportResponse, type ImportsResponse, type ImportSuggestionsResponse } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { Imports } from "./service";

const Id = z.string().uuid();
/** The biggest export taken: claude.ai's grow with history, and a few GB is a lot of chats. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024;

/** Imports (import canvas): the person's own, every one. Big ones run on the server (decision 14). */
export function importRoutes(imports: Imports) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = () => ({ error: { code: "not_found", message: "No such import." } }) satisfies ApiError;
  const invalid = (message: string) => ({ error: { code: "invalid_request", message } }) satisfies ApiError;

  app.get("/", async (c) => c.json<ImportsResponse>({ imports: await imports.list(c.get("identity").sub) }));

  // The claude.ai export, as the request's body. It's written to the person's imports folder, read, then removed.
  app.post("/claude", async (c) => {
    const sub = c.get("identity").sub;
    const body = c.req.raw.body;
    if (!body) return c.json(invalid("Add the .zip Claude emailed you."), 400);
    const dir = imports.dirFor(sub);
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${randomUUID()}.zip`);
    let seen = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        seen += chunk.length;
        done(seen > MAX_UPLOAD_BYTES ? new Error("too_big") : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as never), limit, createWriteStream(path));
    } catch (err) {
      await rm(path, { force: true });
      if (err instanceof Error && err.message === "too_big") return c.json(invalid("That file is bigger than 4 GB."), 413);
      throw err;
    }
    const preview = await imports.preview(sub, path);
    if (preview === "not_export") return c.json(invalid("That file isn't a Claude export. Pick the .zip Claude emailed you."), 400);
    return c.json<ImportPreview>(preview, 201);
  });

  app.get("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const view = id.success ? await imports.view(c.get("identity").sub, id.data) : null;
    return view ? c.json<ImportResponse>({ import: view }) : c.json(notFound(), 404);
  });

  // The preview again, from the kept upload: the dialog reopened, or Import again.
  app.get("/:id/preview", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const preview = id.success ? await imports.previewAgain(c.get("identity").sub, id.data) : null;
    return preview ? c.json<ImportPreview>(preview) : c.json(notFound(), 404);
  });

  // Suggest projects for its loose chats (decision 9), on the local model. Slow, so asked for on its own.
  app.post("/:id/suggest", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const found = id.success ? await imports.suggest(c.get("identity").sub, id.data) : null;
    return found ? c.json<ImportSuggestionsResponse>({ suggestions: found }) : c.json(notFound(), 404);
  });

  // Remove (decision 13): its chats and the projects it made, with Undo for ten minutes. Files stay unless asked.
  app.post("/:id/remove", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json(notFound(), 404);
    const body = z.object({ files: z.boolean().default(false) }).safeParse((await c.req.json().catch(() => ({}))) ?? {});
    const done = await imports.remove(c.get("identity").sub, id.data, body.success ? body.data.files : false);
    if (done === "not_found") return c.json(notFound(), 404);
    if (done === "busy") return c.json<ApiError>({ error: { code: "conflict", message: "This import is still running." } }, 409);
    return c.json(done);
  });

  app.post("/:id/undo-remove", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const done = id.success && (await imports.undoRemove(c.get("identity").sub, id.data));
    return done ? c.body(null, 204) : c.json<ApiError>({ error: { code: "conflict", message: "It's too late to undo that." } }, 409);
  });

  app.post("/:id/run", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json(notFound(), 404);
    const plan = ImportPlan.safeParse(await c.req.json().catch(() => null));
    if (!plan.success) return c.json(invalid("Pick where each project goes."), 400);
    const started = await imports.start(c.get("identity").sub, id.data, plan.data);
    if (started === "not_found") return c.json(notFound(), 404);
    if (started === "busy") return c.json<ApiError>({ error: { code: "conflict", message: "This import is already running." } }, 409);
    return c.json<ImportResponse>({ import: started }, 202);
  });

  return app;
}
